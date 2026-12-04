//! Still images and fixed-clock animation, requested explicitly from the shell.
use crate::{input::ManualTools, spectacle, vj::Observation};
use flame_core::{
    document::SceneDocument,
    field::Readback,
    render::capture::SheetCapture,
    session::Session,
    sim::{Core, export_clip_frame, export_copy, export_photo},
};
mod controls;
mod movie;
mod sheet;
pub(crate) use controls::{BUTTONS, Control, Panel};
use movie::Movie;
use sheet::tile;
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tempfile::NamedTempFile;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    Photo,
    Clip,
    Sheet,
}
#[derive(Clone, Copy)]
pub(crate) struct Options {
    pub count: usize,
    pub seconds: usize,
    pub fit: bool,
    pub looping: bool,
}
impl Default for Options {
    fn default() -> Self {
        Self {
            count: 16,
            seconds: 2,
            fit: true,
            looping: true,
        }
    }
}
impl Options {
    fn validate(self) -> Result<(), String> {
        if matches!(self.count, 16 | 36 | 64) && matches!(self.seconds, 1 | 2 | 4) {
            Ok(())
        } else {
            Err("Paramètres de planche invalides".into())
        }
    }
    fn side(self) -> usize {
        if self.count == 16 { 512 } else { 256 }
    }
    fn overlap(self) -> usize {
        if self.looping { self.count / 4 } else { 0 }
    }
    fn steps(self) -> usize {
        ((self.seconds * 60 + self.count / 2) / self.count).max(1)
    }
}

pub(crate) const DEVICE_LOST: &str = "Périphérique graphique perdu.";

#[derive(Default)]
pub(crate) struct Progress {
    lost: Arc<AtomicU32>,
    cancel: AtomicBool,
    pub done: AtomicUsize,
    pub reads: AtomicUsize,
}
impl Progress {
    pub(crate) fn for_device(lost: Arc<AtomicU32>) -> Self {
        Self {
            lost,
            ..Self::default()
        }
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Release);
    }
    pub(crate) fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Acquire)
    }
    pub(crate) fn device_lost(&self) -> bool {
        self.lost.load(Ordering::Acquire) != 0
    }

    fn check(&self) -> Result<(), String> {
        if self.device_lost() {
            Err(DEVICE_LOST.into())
        } else if self.cancelled() {
            Err("Export annulé.".into())
        } else {
            Ok(())
        }
    }
    /// Only the export worker calls this. Poll never waits for a submission.
    fn read(&self, device: &wgpu::Device, rb: Readback) -> Result<Vec<u8>, String> {
        let buffer = &rb.buffer;
        self.check()?;
        self.reads.fetch_add(1, Ordering::Relaxed);
        let (send, recv) = std::sync::mpsc::channel();
        flame_core::context::map_gpu_readback(buffer.slice(..), move |r| {
            let _ = send.send(r);
        });
        loop {
            self.check()?;
            device
                .poll(wgpu::PollType::Poll)
                .map_err(|e| e.to_string())?;
            match recv.recv_timeout(Duration::from_millis(2)) {
                Ok(result) => {
                    result.map_err(|e| e.to_string())?;
                    break;
                }
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    return Err("Lecture GPU interrompue".into());
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            }
        }
        let bytes = rb.unpad(
            &buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|e| e.to_string())?,
        );
        buffer.unmap();
        Ok(bytes)
    }
}
pub(crate) struct Job {
    pub progress: Arc<Progress>,
    pub total: usize,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.progress.cancel();
    }
}

#[derive(Default, Clone)]
pub(crate) struct Playhead {
    pub tools: ManualTools,
    pub festival: Option<Session>,
    pub playback: Option<(spectacle::Playback, ManualTools)>,
    pub observation: Option<Observation>,
}
impl Playhead {
    fn advance(&mut self, core: &mut Core, doc: &SceneDocument) -> Result<(), String> {
        if let Some(command) = self
            .festival
            .as_mut()
            .and_then(|s| s.tick(core.simulation_step()))
        {
            core.apply_commands(&[command.command])?;
        }
        if let Some((play, tools)) = &mut self.playback
            && !play.step(core, tools, self.observation)?
        {
            let (play, mut tools) = self.playback.take().unwrap();
            play.release(core, &mut tools)?;
            self.tools.resume();
        }
        let scripted_tools = self.playback.as_mut().map(|(_, tools)| tools);
        self.tools.step(core, doc, scripted_tools)?;
        core.step();
        Ok(())
    }
}

pub(crate) struct Pending {
    file: NamedTempFile,
    path: PathBuf,
}
impl Pending {
    pub fn publish(self, progress: &Progress) -> Result<PathBuf, String> {
        progress.check()?;
        self.file
            .persist_noclobber(&self.path)
            .map_err(|e| e.to_string())?;
        Ok(self.path)
    }
}

fn encoder(file: &mut std::fs::File, size: [u32; 2]) -> png::Encoder<'_, &mut std::fs::File> {
    let mut png = png::Encoder::new(file, size[0], size[1]);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
    png
}
fn png(file: &mut std::fs::File, size: [u32; 2], rgba: &[u8]) -> Result<(), String> {
    let mut w = encoder(file, size)
        .write_header()
        .map_err(|e| e.to_string())?;
    w.write_image_data(rgba).map_err(|e| e.to_string())?;
    w.finish().map_err(|e| e.to_string())
}
fn rgba(mut bgra: Vec<u8>) -> Vec<u8> {
    for p in bgra.chunks_exact_mut(4) {
        p.swap(0, 2);
    }
    bgra
}

pub(crate) struct Request {
    pub kind: Kind,
    pub options: Options,
    pub size: [u32; 2],
    pub profile: &'static str,
    pub document: SceneDocument,
    pub playhead: Playhead,
    pub paused: bool,
}
impl Request {
    pub fn total(&self) -> usize {
        match self.kind {
            Kind::Photo => 1,
            Kind::Clip => self.options.seconds * 30,
            Kind::Sheet => self.options.count + self.options.overlap(),
        }
    }
    pub fn run(
        mut self,
        source: &Core,
        folder: &Path,
        progress: &Progress,
    ) -> Result<Pending, String> {
        self.options.validate()?;
        progress.check()?;
        let mut file = NamedTempFile::new_in(folder).map_err(|e| e.to_string())?;
        let options = self.options;
        let (label, extension) = match self.kind {
            Kind::Photo => {
                let (size, copy) = export_photo(source)?;
                png(
                    file.as_file_mut(),
                    size,
                    &rgba(progress.read(&source.device, copy)?),
                )?;
                progress.done.store(1, Ordering::Release);
                (format!("photo-{}", self.document.preset()), "png")
            }
            Kind::Sheet => {
                if source.is_basic() {
                    return Err("La planche HDR requiert un profil volumique.".into());
                }
                let side = options.side();
                let mut core = export_copy(source, self.profile, [side as u32; 2])?;
                let capture = SheetCapture::new(
                    core.volumetric_mut()?,
                    source.render.camera(),
                    side as u32,
                    options.fit,
                )?;
                let columns = options.count.isqrt();
                let width = columns * side;
                let mut sheet = vec![0; 4 * width * width];
                let mut start = Vec::with_capacity(options.overlap());
                for index in 0..self.total() {
                    for _ in 0..options.steps() {
                        progress.check()?;
                        self.playhead.advance(&mut core, &self.document)?;
                    }
                    progress.check()?;
                    let copy = capture.read(core.volumetric_mut()?)?;
                    let frame = progress.read(&core.device, copy)?;
                    if index < options.overlap() {
                        start.push(frame);
                    } else if index < options.count {
                        tile(&mut sheet, columns, side, index, &frame, None)?;
                    } else {
                        let j = index - options.count;
                        let weight = (j + 1) as f64 / (options.overlap() + 1) as f64;
                        tile(
                            &mut sheet,
                            columns,
                            side,
                            j,
                            &frame,
                            Some((&start[j], weight)),
                        )?;
                    }
                    progress.done.store(index + 1, Ordering::Release);
                }
                progress.check()?;
                png(file.as_file_mut(), [width as u32; 2], &sheet)?;
                (
                    format!("planche-{}-{columns}x{columns}", self.document.preset()),
                    "png",
                )
            }
            Kind::Clip => {
                let total = self.total();
                let mut movie = Movie::open(&mut file, self.size, total, progress)?;
                let (size, first) = export_photo(source)?;
                if size != self.size {
                    return Err("Dimensions du clip incohérentes".into());
                }
                let mut pixels = rgba(progress.read(&source.device, first)?);
                let mut animation = if self.paused {
                    None
                } else {
                    Some(export_copy(source, self.profile, self.size)?)
                };
                for index in 0..total {
                    progress.check()?;
                    if index > 0
                        && let Some(core) = &mut animation
                    {
                        for _ in 0..2 {
                            self.playhead.advance(core, &self.document)?;
                        }
                        let frame = export_clip_frame(core)?;
                        pixels = rgba(progress.read(&core.device, frame)?);
                    }
                    movie.frame(&pixels, progress)?;
                    progress.done.store(index + 1, Ordering::Release);
                }
                (
                    format!("clip-{}", self.document.preset()),
                    movie.finish(progress)?,
                )
            }
        };
        progress.check()?;
        file.as_file().sync_all().map_err(|e| e.to_string())?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_millis();
        let path = folder.join(format!("flame-lab-{label}-{stamp}.{extension}"));
        Ok(Pending { file, path })
    }
}

#[cfg(test)]
pub(crate) mod tests;
