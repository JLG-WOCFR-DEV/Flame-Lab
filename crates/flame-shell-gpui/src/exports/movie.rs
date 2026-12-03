use super::{Progress, encoder};
use std::{
    io::{self, Write},
    os::{fd::OwnedFd, unix::net::UnixStream},
    process::{Child, Command, Stdio},
    time::Duration,
};
use tempfile::NamedTempFile;

// Use the TSL container/codec when the host supplies FFmpeg. Image-based APNG
// preserves timing and geometry on a bare macOS install with no external codec.
pub(super) enum Movie<'a> {
    Webm(Process),
    Png(png::Writer<&'a mut std::fs::File>),
}
pub(super) struct Process {
    child: Child,
    input: Option<UnixStream>,
}
impl Drop for Process {
    fn drop(&mut self) {
        drop(self.input.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl<'a> Movie<'a> {
    pub(super) fn open(
        file: &'a mut NamedTempFile,
        size: [u32; 2],
        frames: usize,
    ) -> Result<Self, String> {
        for bin in [
            "ffmpeg",
            "/opt/homebrew/bin/ffmpeg",
            "/usr/local/bin/ffmpeg",
        ] {
            // Minimal FFmpeg installations may omit libvpx. Select the codec
            // before starting the capture, while APNG is still available.
            let codecs = match Command::new(bin)
                .args(["-hide_banner", "-encoders"])
                .output()
            {
                Ok(list) => list,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.to_string()),
            };
            if !codecs.status.success()
                || !String::from_utf8_lossy(&codecs.stdout)
                    .lines()
                    .any(|line| line.split_whitespace().nth(1) == Some("libvpx-vp9"))
            {
                continue;
            }
            let (writer, reader) = UnixStream::pair().map_err(|e| e.to_string())?;
            writer
                .set_write_timeout(Some(Duration::from_millis(40)))
                .map_err(|e| e.to_string())?;
            let result = Command::new(bin)
                .args([
                    "-nostdin",
                    "-v",
                    "error",
                    "-f",
                    "rawvideo",
                    "-pixel_format",
                    "rgba",
                    "-video_size",
                    &format!("{}x{}", size[0], size[1]),
                    "-framerate",
                    "30",
                    "-i",
                    "pipe:0",
                    "-an",
                    "-c:v",
                    "libvpx-vp9",
                    "-deadline",
                    "realtime",
                    "-cpu-used",
                    "8",
                    "-pix_fmt",
                    "yuv420p",
                    "-f",
                    "webm",
                    "-y",
                ])
                .arg(file.path())
                .stdin(Stdio::from(OwnedFd::from(reader)))
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn();
            match result {
                Ok(child) => {
                    return Ok(Self::Webm(Process {
                        child,
                        input: Some(writer),
                    }));
                }
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        Self::apng(file, size, frames)
    }
    pub(super) fn apng(
        file: &'a mut NamedTempFile,
        size: [u32; 2],
        frames: usize,
    ) -> Result<Self, String> {
        let mut e = encoder(file.as_file_mut(), size);
        e.set_animated(frames as u32, 1)
            .map_err(|e| e.to_string())?;
        e.set_frame_delay(1, 30).map_err(|e| e.to_string())?;
        Ok(Self::Png(e.write_header().map_err(|e| e.to_string())?))
    }
    pub(super) fn frame(&mut self, mut pixels: &[u8], progress: &Progress) -> Result<(), String> {
        match self {
            Self::Webm(process) => {
                let writer = process.input.as_mut().ok_or("Encodeur fermé")?;
                while !pixels.is_empty() {
                    progress.check()?;
                    match writer.write(pixels) {
                        Ok(0) => return Err("Encodeur vidéo fermé".into()),
                        Ok(n) => pixels = &pixels[n..],
                        Err(e)
                            if matches!(
                                e.kind(),
                                io::ErrorKind::TimedOut
                                    | io::ErrorKind::WouldBlock
                                    | io::ErrorKind::Interrupted
                            ) =>
                        {
                            continue;
                        }
                        Err(e) => return Err(format!("Encodage VP9 impossible · {e}")),
                    }
                }
                Ok(())
            }
            Self::Png(w) => w.write_image_data(pixels).map_err(|e| e.to_string()),
        }
    }
    pub(super) fn finish(self, progress: &Progress) -> Result<&'static str, String> {
        match self {
            Self::Png(w) => {
                w.finish().map_err(|e| e.to_string())?;
                Ok("apng")
            }
            Self::Webm(mut process) => {
                drop(process.input.take());
                loop {
                    progress.check()?;
                    if let Some(status) = process.child.try_wait().map_err(|e| e.to_string())? {
                        return if status.success() {
                            Ok("webm")
                        } else {
                            Err(format!("Encodage VP9 impossible ({status})"))
                        };
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
            }
        }
    }
}
