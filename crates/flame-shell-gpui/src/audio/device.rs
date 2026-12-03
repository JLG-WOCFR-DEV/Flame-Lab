use super::{
    FireSynth, MAX_BOOMS,
    analyser::{Analyser, Latest},
};
use crate::vj::Observation;
use cpal::{
    Stream,
    traits::{DeviceTrait, HostTrait, StreamTrait},
};
use futures_channel::oneshot;
use objc2_audio_toolbox::*;
use objc2_core_audio_types::*;
use objc2_core_foundation::CFURL;
use std::{
    ffi::c_void,
    path::{Path, PathBuf},
    ptr::NonNull,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU8, Ordering::Relaxed},
        mpsc::{self, Receiver, TryRecvError},
    },
    time::{Duration, Instant},
};

const BLOCK: usize = 1024;
const STALE: Duration = Duration::from_millis(250);
const RUNNING: u8 = 0;
const FINISHED: u8 = 1;
const FAILED: u8 = 2;

struct Chunk {
    frames: [[f32; 2]; BLOCK],
    len: usize,
}

struct AudioFile(ExtAudioFileRef);

impl AudioFile {
    fn open(path: &Path, rate: u32) -> Result<Self, String> {
        let url = CFURL::from_file_path(path).ok_or("Chemin de piste invalide")?;
        let mut file = std::mem::MaybeUninit::uninit();
        // SAFETY: the framework writes a new reference at a valid out pointer on success.
        let status = unsafe { ExtAudioFileOpenURL(&url, NonNull::from(&mut file).cast()) };
        check_file(status)?;
        // SAFETY: a successful ExtAudioFileOpenURL initializes the reference.
        let file = Self(unsafe { file.assume_init() });
        let format = AudioStreamBasicDescription {
            mSampleRate: f64::from(rate),
            mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagsNativeFloatPacked,
            mBytesPerPacket: 8,
            mFramesPerPacket: 1,
            mBytesPerFrame: 8,
            mChannelsPerFrame: 2,
            mBitsPerChannel: 32,
            mReserved: 0,
        };
        // SAFETY: format describes a packed stereo f32 buffer at the output rate.
        check_file(unsafe {
            ExtAudioFileSetProperty(
                file.0,
                kExtAudioFileProperty_ClientDataFormat,
                size_of::<AudioStreamBasicDescription>() as u32,
                NonNull::from(&format).cast(),
            )
        })?;
        Ok(file)
    }

    fn next(&mut self) -> Result<Chunk, String> {
        let mut chunk = Chunk {
            frames: [[0.; 2]; BLOCK],
            len: 0,
        };
        let mut count = BLOCK as u32;
        let mut buffer = AudioBufferList {
            mNumberBuffers: 1,
            mBuffers: [AudioBuffer {
                mNumberChannels: 2,
                mDataByteSize: size_of_val(&chunk.frames) as u32,
                mData: chunk.frames.as_mut_ptr().cast::<c_void>(),
            }],
        };
        // SAFETY: the stereo array holds count frames in the configured client format.
        check_file(unsafe {
            ExtAudioFileRead(
                self.0,
                NonNull::from(&mut count),
                NonNull::from(&mut buffer),
            )
        })?;
        chunk.len = count as usize;
        Ok(chunk)
    }
}

impl Drop for AudioFile {
    fn drop(&mut self) {
        // SAFETY: the reference is owned by this decoder and disposed once.
        unsafe { ExtAudioFileDispose(self.0) };
    }
}

fn check_file(status: i32) -> Result<(), String> {
    if status == 0 {
        Ok(())
    } else {
        Err(format!(
            "Impossible de lire la piste (AudioToolbox {status})."
        ))
    }
}

pub(crate) struct Track {
    samples: Receiver<Result<Chunk, String>>,
    pub name: String,
}

impl Track {
    pub async fn open(path: PathBuf, rate: u32) -> Result<Self, String> {
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned();
        let (ready, opened) = oneshot::channel();
        let (tx, samples) = mpsc::sync_channel(8);
        std::thread::Builder::new()
            .name("flame-audio-file".into())
            .spawn(move || {
                let (mut decoder, first) =
                    match AudioFile::open(&path, rate).and_then(|mut decoder| {
                        let first = decoder.next()?;
                        if first.len == 0 {
                            return Err("La piste est vide.".into());
                        }
                        Ok((decoder, first))
                    }) {
                        Ok(opened) => opened,
                        Err(error) => {
                            let _ = ready.send(Err(error));
                            return;
                        }
                    };
                if ready.send(Ok(())).is_err() || tx.send(Ok(first)).is_err() {
                    return;
                }
                loop {
                    let next = decoder.next();
                    let ended = next.as_ref().map_or(true, |chunk| chunk.len == 0);
                    if tx.send(next).is_err() || ended {
                        break;
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        opened.await.map_err(|error| error.to_string())??;
        Ok(Self { samples, name })
    }
}

struct TrackReader {
    samples: Receiver<Result<Chunk, String>>,
    analysis: Analyser,
    status: Arc<AtomicU8>,
    chunk: Option<Chunk>,
    offset: usize,
}

impl TrackReader {
    fn frame(&mut self) -> [f32; 2] {
        if self
            .chunk
            .as_ref()
            .is_none_or(|chunk| self.offset == chunk.len)
        {
            self.chunk = match self.samples.try_recv() {
                Ok(Ok(chunk)) if chunk.len > 0 => Some(chunk),
                Ok(Err(_)) => {
                    self.status.store(FAILED, Relaxed);
                    None
                }
                Ok(Ok(_)) | Err(TryRecvError::Disconnected) => {
                    if self.status.load(Relaxed) == RUNNING {
                        self.status.store(FINISHED, Relaxed);
                    }
                    None
                }
                Err(TryRecvError::Empty) => None,
            };
            self.offset = 0;
        }
        let Some(chunk) = &self.chunk else {
            return [0.; 2];
        };
        let frame = chunk.frames[self.offset].map(|x| if x.is_finite() { x } else { 0. });
        self.offset += 1;
        self.analysis.push((frame[0] + frame[1]) * 0.5);
        frame
    }
}

#[derive(Clone, Copy)]
struct Signal {
    paused: bool,
    muted: bool,
    volume: u8,
    fire: f32,
    jet: f32,
    booms: usize,
    progress: Option<Instant>,
    silence: bool,
}

impl Default for Signal {
    fn default() -> Self {
        Self {
            paused: false,
            muted: true,
            volume: 30,
            fire: 0.,
            jet: 0.,
            booms: 0,
            progress: None,
            silence: true,
        }
    }
}

impl Signal {
    fn for_buffer(&mut self) -> Self {
        let current = *self;
        self.booms = 0;
        self.silence = false;
        current
    }
}

fn mix(
    out: &mut [f32],
    channels: usize,
    signal: &mut Signal,
    track: Option<&mut TrackReader>,
    synth: &mut FireSynth,
) {
    if std::mem::take(&mut signal.silence) || signal.paused {
        synth.silence();
    }
    if signal.paused {
        out.fill(0.);
        return;
    }
    let audible = !signal.muted
        && signal.volume != 0
        && signal.progress.is_some_and(|last| last.elapsed() <= STALE);
    let booms = std::mem::take(&mut signal.booms);
    if audible {
        synth.trigger(booms);
    } else {
        synth.silence();
    }
    let mut track = track;
    for frame in out.chunks_exact_mut(channels) {
        let track = track.as_deref_mut().map_or([0.; 2], TrackReader::frame);
        let fire = if audible {
            synth.sample(signal.fire, signal.jet, f32::from(signal.volume) / 100.)
        } else {
            0.
        };
        for (i, sample) in frame.iter_mut().enumerate() {
            let music = if channels == 1 {
                (track[0] + track[1]) * 0.5
            } else {
                track.get(i).copied().unwrap_or(0.)
            };
            *sample = (music + fire).clamp(-1., 1.);
        }
    }
}

struct DeviceOutput {
    _stream: Stream,
    rate: u32,
    failed: Arc<AtomicBool>,
}

struct Input {
    latest: Latest,
    status: Arc<AtomicU8>,
    name: String,
    // CPAL stops the input stream on Drop. The microphone is never routed to mix().
    capture: Option<Capture>,
}

enum Capture {
    Device {
        _stream: Stream,
    },
    #[cfg(test)]
    Simulated {
        _stream: tests::SimulatedMic,
    },
}

#[derive(Default)]
pub(crate) struct Audio {
    signal: Arc<Mutex<Signal>>,
    track: Arc<Mutex<Option<TrackReader>>>,
    output: Option<DeviceOutput>,
    input: Option<Input>,
}

impl Audio {
    pub fn output_rate(&mut self) -> Result<u32, String> {
        if let Some(output) = &self.output
            && !output.failed.load(Relaxed)
        {
            return Ok(output.rate);
        }
        let device = cpal::default_host()
            .default_output_device()
            .ok_or("Aucune sortie audio disponible.")?;
        let config = device.default_output_config().map_err(|e| e.to_string())?;
        let rate = config.sample_rate();
        let channels = usize::from(config.channels());
        let signal = self.signal.clone();
        let track = self.track.clone();
        let failed = Arc::new(AtomicBool::new(false));
        let report = failed.clone();
        let mut synth = FireSynth::new(rate);
        let stream = device
            .build_output_stream(
                config.config(),
                move |out: &mut [f32], _| {
                    let mut signal = {
                        let Ok(mut controls) = signal.try_lock() else {
                            out.fill(0.);
                            return;
                        };
                        controls.for_buffer()
                    };
                    let mut track = track.try_lock().ok();
                    mix(
                        out,
                        channels,
                        &mut signal,
                        track.as_mut().and_then(|slot| slot.as_mut()),
                        &mut synth,
                    );
                },
                move |_| report.store(true, Relaxed),
                None,
            )
            .map_err(|err| err.to_string())?;
        stream.play().map_err(|err| err.to_string())?;
        self.output = Some(DeviceOutput {
            _stream: stream,
            rate,
            failed,
        });
        Ok(rate)
    }

    pub fn attach_track(&mut self, track: Track, rate: u32) {
        let input = Input {
            latest: Latest::default(),
            status: Arc::new(AtomicU8::new(RUNNING)),
            name: track.name,
            capture: None,
        };
        *self.track.lock().unwrap() = Some(TrackReader {
            samples: track.samples,
            analysis: Analyser::new(rate, input.latest.clone()),
            status: input.status.clone(),
            chunk: None,
            offset: 0,
        });
        self.input = Some(input);
    }

    pub fn attach_mic(&mut self) -> Result<(), String> {
        let device = cpal::default_host()
            .default_input_device()
            .ok_or("Aucun micro détecté. Vous pouvez choisir une piste locale.")?;
        let config = device.default_input_config().map_err(|e| e.to_string())?;
        let channels = usize::from(config.channels());
        let latest = Latest::default();
        let status = Arc::new(AtomicU8::new(RUNNING));
        let mut analysis = Analyser::new(config.sample_rate(), latest.clone());
        let report = status.clone();
        let stream = device
            .build_input_stream(
                config.config(),
                move |samples: &[f32], _| {
                    for frame in samples.chunks_exact(channels) {
                        analysis.push(frame.iter().copied().sum::<f32>() / channels as f32);
                    }
                },
                move |_| report.store(FAILED, Relaxed),
                None,
            )
            .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        self.attach_capture(latest, status, Capture::Device { _stream: stream });
        Ok(())
    }

    fn attach_capture(&mut self, latest: Latest, status: Arc<AtomicU8>, capture: Capture) {
        self.input = Some(Input {
            latest,
            status,
            name: "Micro".into(),
            capture: Some(capture),
        });
    }

    pub fn latest(&self) -> Option<Observation> {
        *self.input.as_ref()?.latest.try_lock().ok()?
    }

    pub fn input_name(&self) -> Option<&str> {
        self.input.as_ref().map(|input| input.name.as_str())
    }

    pub fn stop_input(&mut self) {
        if self.input.is_none() {
            return;
        }
        self.track.lock().unwrap().take();
        self.input.take();
        if self.signal.lock().unwrap().muted {
            self.output.take();
        }
    }

    pub fn input_ended(&self) -> Option<&'static str> {
        let input = self.input.as_ref()?;
        if input.capture.is_none()
            && self
                .output
                .as_ref()
                .is_some_and(|output| output.failed.load(Relaxed))
        {
            return Some("La sortie audio a été déconnectée.");
        }
        match input.status.load(Relaxed) {
            FINISHED => Some("Piste terminée."),
            FAILED => Some("Source audio interrompue."),
            _ => None,
        }
    }

    pub fn set_paused(&mut self, paused: bool) {
        let mut signal = self.signal.lock().unwrap();
        signal.paused = paused;
        signal.progress = None;
        signal.booms = 0;
        signal.silence = true;
        if let Some(input) = &self.input {
            input.latest.lock().unwrap().take();
        }
    }

    pub fn publish(&self, fire: Option<f64>, jet: bool, boom: bool) {
        let mut signal = self.signal.lock().unwrap();
        if let Some(fire) = fire {
            signal.fire = fire as f32;
        }
        signal.jet = f32::from(u8::from(jet));
        signal.progress = Some(Instant::now());
        if boom && !signal.muted {
            signal.booms = (signal.booms + 1).min(MAX_BOOMS);
        }
    }

    pub fn enabled(&self) -> bool {
        self.output
            .as_ref()
            .is_some_and(|output| !output.failed.load(Relaxed))
            && !self.signal.lock().unwrap().muted
    }

    pub fn volume(&self) -> u8 {
        self.signal.lock().unwrap().volume
    }

    pub fn volume_by(&self, delta: i16) {
        let mut signal = self.signal.lock().unwrap();
        signal.volume = (i16::from(signal.volume) + delta).clamp(0, 100) as u8;
        if signal.volume == 0 {
            signal.booms = 0;
            signal.silence = true;
        }
    }

    pub fn toggle(&mut self) -> Result<(), String> {
        let enable = !self.enabled();
        if enable {
            self.output_rate()?;
        }
        let mut signal = self.signal.lock().unwrap();
        signal.muted = !enable;
        signal.booms = 0;
        signal.silence = true;
        Ok(())
    }
}

#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {
    static AVMediaTypeAudio: &'static objc2_foundation::NSString;
}

pub(crate) async fn authorize_mic() -> Result<(), String> {
    use objc2::{class, msg_send, runtime::Bool};
    use objc2_foundation::{NSBundle, ns_string};
    if NSBundle::mainBundle()
        .objectForInfoDictionaryKey(ns_string!("NSMicrophoneUsageDescription"))
        .is_none()
    {
        return Err(
            "Ce binaire ne déclare pas l’accès au micro. Choisissez une piste locale.".into(),
        );
    }
    // SAFETY: AVMediaTypeAudio and the AVCaptureDevice class methods are exported by AVFoundation.
    let media = unsafe { AVMediaTypeAudio };
    let class = class!(AVCaptureDevice);
    let authorization: isize = unsafe { msg_send![class, authorizationStatusForMediaType: media] };
    let allowed = match authorization {
        3 => true,
        0 => {
            let (result, permission) = oneshot::channel();
            let sender = Mutex::new(Some(result));
            let complete = block2::RcBlock::new(move |granted: Bool| {
                if let Some(sender) = sender.lock().unwrap().take() {
                    let _ = sender.send(granted.as_bool());
                }
            });
            let _: () = unsafe {
                msg_send![class, requestAccessForMediaType: media, completionHandler: &*complete]
            };
            permission.await.unwrap_or(false)
        }
        _ => false,
    };
    allowed.then_some(()).ok_or_else(|| "Accès au micro refusé. Autorisez-le dans Réglages Système ou choisissez une piste locale.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{input::Tool, vj::Mapping};

    #[test]
    fn procedural_buffers_respect_gain_mute_pause_and_staleness() {
        let mut signal = Signal {
            muted: false,
            fire: 1.5,
            jet: 1.,
            progress: Some(Instant::now()),
            volume: 100,
            ..Default::default()
        };
        let mut buffers = [[0.; 512]; 2];
        mix(
            &mut buffers[0],
            2,
            &mut signal,
            None,
            &mut FireSynth::new(48000),
        );
        assert!(buffers[0].iter().any(|sample| sample.abs() > 0.001));
        signal.volume = 25;
        mix(
            &mut buffers[1],
            2,
            &mut signal,
            None,
            &mut FireSynth::new(48000),
        );
        for (high, low) in buffers[0].iter().zip(buffers[1]) {
            assert_eq!(low, high * 0.25);
        }
        let mut synth = FireSynth::new(48000);
        for (paused, muted, volume, stale) in [
            (true, false, 100, false),
            (false, true, 100, false),
            (false, false, 0, false),
            (false, false, 100, true),
        ] {
            signal.paused = paused;
            signal.muted = muted;
            signal.volume = volume;
            signal.progress = Some(Instant::now() - if stale { STALE * 2 } else { Duration::ZERO });
            synth.trigger(5);
            buffers[0].fill(1.);
            mix(&mut buffers[0], 2, &mut signal, None, &mut synth);
            assert!(buffers[0].iter().all(|sample| *sample == 0.));
            assert!(synth.booms.iter().all(Option::is_none));
        }
    }

    #[test]
    fn impulses_are_bounded_and_do_not_replay_after_pause() {
        let mut audio = Audio::default();
        audio.signal.lock().unwrap().muted = false;
        for _ in 0..500 {
            audio.publish(Some(0.), false, true);
        }
        assert_eq!(audio.signal.lock().unwrap().booms, MAX_BOOMS);
        let mut out = [0.; 1024];
        let mut synth = FireSynth::new(48000);
        mix(
            &mut out,
            1,
            &mut audio.signal.lock().unwrap(),
            None,
            &mut synth,
        );
        assert!(out.iter().any(|sample| sample.abs() > 0.001));
        assert_eq!(synth.booms.iter().flatten().count(), MAX_BOOMS);
        audio.set_paused(true);
        audio.set_paused(false);
        audio.publish(Some(0.), false, false);
        mix(
            &mut out,
            1,
            &mut audio.signal.lock().unwrap(),
            None,
            &mut synth,
        );
        assert!(out.iter().all(|sample| *sample == 0.));
    }

    pub(super) struct SimulatedMic(Arc<AtomicBool>);

    impl Drop for SimulatedMic {
        fn drop(&mut self) {
            self.0.store(true, Relaxed);
        }
    }

    #[test]
    fn simulated_microphone_feeds_mapping_and_stops_once() {
        let mut audio = Audio::default();
        let latest = Latest::default();
        let stopped = Arc::new(AtomicBool::new(false));
        audio.attach_capture(
            latest.clone(),
            Arc::new(AtomicU8::new(RUNNING)),
            Capture::Simulated {
                _stream: SimulatedMic(stopped.clone()),
            },
        );
        *latest.lock().unwrap() = Some(Observation {
            at: 1.,
            bass: 0.9,
            mid: 0.1,
            treble: 0.1,
        });
        assert_eq!(
            Mapping::default().sample(audio.latest()),
            (2, Some(Tool::Lance))
        );
        assert_eq!(audio.input_name(), Some("Micro"));
        audio.set_paused(true);
        assert!(audio.latest().is_none());
        assert!(!stopped.load(Relaxed));
        audio.stop_input();
        assert!(stopped.load(Relaxed));
        *latest.lock().unwrap() = Some(Observation {
            at: 2.,
            bass: 1.,
            mid: 1.,
            treble: 1.,
        });
        audio.stop_input();
        assert!(audio.latest().is_none());
        assert!(audio.input_name().is_none());
    }

    #[test]
    fn local_wave_pauses_at_the_same_position_and_finishes() {
        const RATE: u32 = 48000;
        const LEN: u32 = 480;
        let path =
            std::env::temp_dir().join(format!("flame-c145c-track-{}.wav", std::process::id()));
        let mut wav = b"RIFF".to_vec();
        wav.extend((36 + LEN * 2).to_le_bytes());
        wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        wav.extend(RATE.to_le_bytes());
        wav.extend((RATE * 2).to_le_bytes());
        wav.extend(b"\x02\0\x10\0data");
        wav.extend((LEN * 2).to_le_bytes());
        for i in 0..LEN {
            wav.extend(((i as i16) * 32).to_le_bytes());
        }
        std::fs::write(&path, wav).unwrap();
        let track = pollster::block_on(Track::open(path.clone(), RATE)).unwrap();
        let mut audio = Audio::default();
        audio.attach_track(track, RATE);
        let mut out = [0.; 128];
        let mut synth = FireSynth::new(RATE);
        let render = |audio: &Audio, out: &mut [f32], synth: &mut FireSynth| {
            let mut slot = audio.track.lock().unwrap();
            mix(
                out,
                2,
                &mut audio.signal.lock().unwrap(),
                slot.as_mut(),
                synth,
            );
        };
        let deadline = Instant::now() + Duration::from_secs(2);
        while audio.track.lock().unwrap().as_ref().unwrap().offset == 0 {
            assert!(Instant::now() < deadline, "premier bloc du fichier");
            render(&audio, &mut out, &mut synth);
            std::thread::yield_now();
        }
        assert!(out.iter().any(|sample| *sample > 0.));
        let position = audio.track.lock().unwrap().as_ref().unwrap().offset;
        audio.set_paused(true);
        render(&audio, &mut out, &mut synth);
        assert!(out.iter().all(|sample| *sample == 0.));
        assert_eq!(
            audio.track.lock().unwrap().as_ref().unwrap().offset,
            position
        );
        audio.set_paused(false);
        render(&audio, &mut out, &mut synth);
        assert_eq!(
            audio.track.lock().unwrap().as_ref().unwrap().offset,
            position + out.len() / 2
        );
        while audio.input_ended().is_none() {
            assert!(Instant::now() < deadline, "fin du fichier");
            render(&audio, &mut out, &mut synth);
        }
        assert_eq!(audio.input_ended(), Some("Piste terminée."));
        audio.stop_input();
        assert!(audio.track.lock().unwrap().is_none());
        std::fs::remove_file(path).unwrap();
    }
}
