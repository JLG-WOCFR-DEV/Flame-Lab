use super::{Progress, encoder};
use std::{
    ffi::OsStr,
    io::{self, Read, Seek, Write},
    os::{fd::OwnedFd, unix::net::UnixStream},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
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
fn probe_vp9(bin: &OsStr, deadline: Instant, progress: &Progress) -> Result<bool, String> {
    // Capture to a file so neither a full pipe nor a stalled child can block
    // the cancellation loop. Read only as much as an encoder listing needs.
    let mut listing = tempfile::tempfile().map_err(|e| e.to_string())?;
    let output = listing.try_clone().map_err(|e| e.to_string())?;
    let Ok(child) = Command::new(bin)
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .stdout(Stdio::from(output))
        .stderr(Stdio::null())
        .spawn()
    else {
        return Ok(false);
    };
    let mut probe = Process { child, input: None };
    loop {
        progress.check()?;
        if Instant::now() >= deadline {
            return Ok(false);
        }
        match probe.child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            _ => return Ok(false),
        }
    }
    listing.rewind().map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    listing
        .take(256 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes)
        .lines()
        .any(|line| line.split_whitespace().nth(1) == Some("libvpx-vp9")))
}

impl<'a> Movie<'a> {
    pub(super) fn open(
        file: &'a mut NamedTempFile,
        size: [u32; 2],
        frames: usize,
        progress: &Progress,
    ) -> Result<Self, String> {
        Self::open_with(
            file,
            size,
            frames,
            &[
                "ffmpeg",
                "/opt/homebrew/bin/ffmpeg",
                "/usr/local/bin/ffmpeg",
            ],
            progress,
            Duration::from_secs(2),
        )
    }

    fn open_with(
        file: &'a mut NamedTempFile,
        size: [u32; 2],
        frames: usize,
        binaries: &[impl AsRef<OsStr>],
        progress: &Progress,
        probe_timeout: Duration,
    ) -> Result<Self, String> {
        let deadline = Instant::now() + probe_timeout;
        for bin in binaries {
            progress.check()?;
            if Instant::now() >= deadline {
                break;
            }
            if !probe_vp9(bin.as_ref(), deadline, progress)? {
                continue;
            }
            progress.check()?;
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
        progress.check()?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf, sync::Arc, thread, time::Instant};

    fn fake_ffmpeg(folder: &std::path::Path, command: &str) -> PathBuf {
        let path = folder.join("ffmpeg");
        fs::write(
            &path,
            format!("#!/bin/sh\nif [ \"$2\" = -encoders ]; then\n{command}\nfi\n"),
        )
        .unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        path
    }

    #[test]
    fn stalled_ffmpeg_probe_is_cancelled_and_reaped() {
        let dir = tempfile::tempdir().unwrap();
        let pid_file = dir.path().join("pid");
        let binary = fake_ffmpeg(
            dir.path(),
            &format!(
                "printf '%s\\n' \"$$\" > '{}'; exec /bin/sleep 2",
                pid_file.display()
            ),
        );
        let progress = Arc::new(Progress::default());
        let worker_progress = progress.clone();
        let worker = thread::spawn(move || {
            let mut file = NamedTempFile::new().unwrap();
            Movie::open_with(
                &mut file,
                [2, 2],
                1,
                &[binary],
                &worker_progress,
                Duration::from_secs(5),
            )
            .map(|_| ())
        });
        let start = Instant::now();
        let pid = loop {
            if let Ok(pid) = fs::read_to_string(&pid_file)
                && !pid.trim().is_empty()
            {
                break pid.trim().to_owned();
            }
            assert!(
                start.elapsed() < Duration::from_secs(3),
                "sonde jamais démarrée"
            );
            thread::sleep(Duration::from_millis(5));
        };
        let start = Instant::now();
        progress.cancel();
        let result = worker.join().unwrap();
        assert_eq!(
            result,
            Err("Export annulé.".into()),
            "la sonde a ignoré l'annulation"
        );
        assert!(
            start.elapsed() < Duration::from_secs(1),
            "la sonde n'a pas été interrompue"
        );
        let status = Command::new("/bin/kill")
            .args(["-0", &pid])
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(!status.success(), "la sonde {pid} tourne toujours");
    }

    #[test]
    fn timed_out_ffmpeg_probe_falls_back_to_apng() {
        let dir = tempfile::tempdir().unwrap();
        let binary = fake_ffmpeg(dir.path(), "/bin/sleep 1\nprintf ' V..... libvpx-vp9\\n'");
        let mut file = NamedTempFile::new().unwrap();
        for candidate in [dir.path().join("missing"), binary] {
            let mut movie = Movie::open_with(
                &mut file,
                [2, 2],
                1,
                &[candidate],
                &Progress::default(),
                Duration::from_millis(100),
            )
            .unwrap();
            assert!(
                matches!(movie, Movie::Png(_)),
                "sonde lente ou absente : APNG attendu"
            );
            movie.frame(&[0; 16], &Progress::default()).unwrap();
            assert_eq!(movie.finish(&Progress::default()).unwrap(), "apng");
            file.as_file_mut().set_len(0).unwrap();
            std::io::Seek::rewind(file.as_file_mut()).unwrap();
        }
    }
}
