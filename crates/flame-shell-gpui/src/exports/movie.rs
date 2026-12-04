use super::{Progress, encoder};
use std::{
    ffi::OsStr,
    io::{self, Read, Seek, Write},
    os::{
        fd::OwnedFd,
        unix::{net::UnixStream, process::CommandExt},
    },
    process::{Child, Command, ExitStatus, Stdio},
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
    reaped: bool,
}
impl Process {
    fn spawn(command: &mut Command, input: Option<UnixStream>) -> io::Result<Self> {
        Ok(Self {
            child: command.process_group(0).spawn()?,
            input,
            reaped: false,
        })
    }

    fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        let status = self.child.try_wait()?;
        self.reaped = status.is_some();
        Ok(status)
    }
}
impl Drop for Process {
    fn drop(&mut self) {
        drop(self.input.take());
        if !self.reaped {
            // SAFETY: the unreaped child still owns its PID, which was also
            // assigned as the ID of its dedicated process group at spawn.
            unsafe { libc::killpg(self.child.id() as libc::pid_t, libc::SIGKILL) };
            let _ = self.child.wait();
        }
    }
}
fn probe_vp9(bin: &OsStr, deadline: Instant, progress: &Progress) -> Result<bool, String> {
    // Capture to a file so neither a full pipe nor a stalled child can block
    // the cancellation loop. Read only as much as an encoder listing needs.
    let mut listing = tempfile::tempfile().map_err(|e| e.to_string())?;
    let output = listing.try_clone().map_err(|e| e.to_string())?;
    let mut command = Command::new(bin);
    command
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .stdout(Stdio::from(output))
        .stderr(Stdio::null());
    let Ok(mut probe) = Process::spawn(&mut command, None) else {
        return Ok(false);
    };
    loop {
        progress.check()?;
        if Instant::now() >= deadline {
            return Ok(false);
        }
        match probe.try_wait() {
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
            let mut command = Command::new(bin);
            command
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
                .stderr(Stdio::null());
            match Process::spawn(&mut command, Some(writer)) {
                Ok(process) => return Ok(Self::Webm(process)),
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
                    if let Some(status) = process.try_wait().map_err(|e| e.to_string())? {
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

    fn fake_ffmpeg(folder: &std::path::Path, probe: &str, encoder: &str) -> PathBuf {
        let path = folder.join("ffmpeg");
        fs::write(
            &path,
            format!("#!/bin/sh\nif [ \"$2\" = -encoders ]; then\n{probe}\nelse\n{encoder}\nfi\n"),
        )
        .unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        path
    }

    fn stalled_command(pid_file: &std::path::Path) -> String {
        format!(
            "/bin/sleep 10 &\nsleep_pid=$!\nprintf '%s %s\\n' \"$$\" \"$sleep_pid\" > '{}'\nwait \"$sleep_pid\"",
            pid_file.display()
        )
    }

    fn recorded_pids(pid_file: &std::path::Path) -> [libc::pid_t; 2] {
        let start = Instant::now();
        loop {
            if let Ok(pids) = fs::read_to_string(pid_file)
                && let [parent, child] = pids.split_whitespace().collect::<Vec<_>>().as_slice()
            {
                return [parent.parse().unwrap(), child.parse().unwrap()];
            }
            assert!(
                start.elapsed() < Duration::from_secs(3),
                "FFmpeg jamais démarré"
            );
            thread::sleep(Duration::from_millis(5));
        }
    }

    fn assert_group_gone(pids: [libc::pid_t; 2]) {
        let exists = |pid| {
            // SAFETY: signal 0 checks the existence of the recorded process.
            unsafe { libc::kill(pid, 0) == 0 }
        };
        let start = Instant::now();
        // The orphaned grandchild is reaped by the OS, independently of wait().
        while pids.into_iter().any(exists) && start.elapsed() < Duration::from_millis(500) {
            thread::sleep(Duration::from_millis(5));
        }
        let remaining: Vec<_> = pids.into_iter().filter(|&pid| exists(pid)).collect();
        for &pid in &remaining {
            // SAFETY: clean up any surviving process of the test fixture.
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
        assert!(
            remaining.is_empty(),
            "processus FFmpeg encore présents : {remaining:?} parmi {pids:?}"
        );
    }

    fn cancel_stalled_ffmpeg(probe: bool) {
        let dir = tempfile::tempdir().unwrap();
        let pid_file = dir.path().join("pids");
        let stall = stalled_command(&pid_file);
        let binary = if probe {
            fake_ffmpeg(dir.path(), &stall, ":")
        } else {
            fake_ffmpeg(dir.path(), "printf ' V..... libvpx-vp9\\n'", &stall)
        };
        let progress = Arc::new(Progress::default());
        let worker_progress = progress.clone();
        let worker = thread::spawn(move || {
            let mut file = NamedTempFile::new().unwrap();
            let movie = Movie::open_with(
                &mut file,
                [2, 2],
                1,
                &[binary],
                &worker_progress,
                Duration::from_secs(5),
            )?;
            movie.finish(&worker_progress).map(|_| ())
        });
        let pids = recorded_pids(&pid_file);
        let start = Instant::now();
        progress.cancel();
        let result = worker.join().unwrap();
        assert_eq!(
            result,
            Err("Export annulé.".into()),
            "FFmpeg a ignoré l'annulation"
        );
        assert!(
            start.elapsed() < Duration::from_secs(1),
            "FFmpeg n'a pas été interrompu"
        );
        assert_group_gone(pids);
    }

    #[test]
    fn stalled_ffmpeg_probe_is_cancelled_and_reaped() {
        cancel_stalled_ffmpeg(true);
    }

    #[test]
    fn stalled_ffmpeg_encoder_is_cancelled_and_reaped() {
        cancel_stalled_ffmpeg(false);
    }

    #[test]
    fn timed_out_ffmpeg_probe_falls_back_to_apng() {
        let dir = tempfile::tempdir().unwrap();
        let pid_file = dir.path().join("pids");
        let probe = format!(
            "{}\nprintf ' V..... libvpx-vp9\\n'",
            stalled_command(&pid_file)
        );
        let binary = fake_ffmpeg(dir.path(), &probe, ":");
        let mut file = NamedTempFile::new().unwrap();
        for candidate in [dir.path().join("missing"), binary] {
            let mut movie = Movie::open_with(
                &mut file,
                [2, 2],
                1,
                &[candidate],
                &Progress::default(),
                Duration::from_millis(500),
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
        assert_group_gone(recorded_pids(&pid_file));
    }
}
