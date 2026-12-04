use super::{
    FireSynth, MAX_BOOMS,
    analyser::Analyser,
    realtime::{Consumer, Publish, Subscribe, latest, ring},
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
        atomic::{
            AtomicBool, AtomicU8,
            Ordering::{AcqRel, Acquire, Relaxed, Release},
        },
    },
    time::{Duration, Instant},
};

const BLOCK: usize = 1024;
const BLOCKS: usize = 8;
const STALE: Duration = Duration::from_millis(250);
const RUNNING: u8 = 0;
const FINISHED: u8 = 1;
const FAILED: u8 = 2;

#[derive(Clone, Copy)]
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

#[derive(Clone, Copy)]
enum Packet {
    Samples(Chunk),
    End(u8),
}

pub(crate) struct Track {
    samples: Consumer<Packet, BLOCKS>,
    cancel: Arc<AtomicBool>,
    name: String,
}

impl Track {
    pub async fn open(path: PathBuf, rate: u32) -> Result<Self, String> {
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned();
        let (ready, opened) = oneshot::channel();
        let (mut tx, samples) = ring();
        let cancel = Arc::new(AtomicBool::new(false));
        let cancelled = cancel.clone();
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
                if !tx.push(Packet::Samples(first)) || ready.send(Ok(())).is_err() {
                    return;
                }
                while !tx.closed() && !cancelled.load(Acquire) {
                    let packet = match decoder.next() {
                        Ok(chunk) if chunk.len > 0 => Packet::Samples(chunk),
                        Ok(_) => Packet::End(FINISHED),
                        Err(_) => Packet::End(FAILED),
                    };
                    while !tx.push(packet) {
                        if tx.closed() || cancelled.load(Acquire) {
                            return;
                        }
                        // Back-pressure stays on the decoder; pop never wakes it.
                        std::thread::sleep(Duration::from_millis(2));
                    }
                    if matches!(packet, Packet::End(_)) {
                        break;
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        opened.await.map_err(|error| error.to_string())??;
        Ok(Self {
            samples,
            cancel,
            name,
        })
    }
}

struct TrackReader {
    samples: Consumer<Packet, BLOCKS>,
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
            if self.status.load(Relaxed) != RUNNING {
                return [0.; 2];
            }
            // Read the cursor again after observing closure: the final packet
            // can have arrived between the first empty read and the close.
            let packet = self.samples.pop().or_else(|| {
                self.samples
                    .closed()
                    .then(|| self.samples.pop().unwrap_or(Packet::End(FAILED)))
            });
            self.chunk = match packet {
                Some(Packet::Samples(chunk)) => Some(chunk),
                Some(Packet::End(status)) => {
                    self.status.store(status, Relaxed);
                    None
                }
                None => None,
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
    variable_speed: bool,
    paused: bool,
    export_started: Option<Instant>,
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
            variable_speed: false,
            paused: false,
            export_started: None,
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

struct PlaybackGain {
    frames: u32,
    level: u32,
}

impl PlaybackGain {
    fn new(rate: u32, variable_speed: bool) -> Self {
        // Five milliseconds of ramp, counted once per audio frame.
        let frames = (rate / 200).max(1);
        let level = if variable_speed { 0 } else { frames };
        Self { frames, level }
    }

    fn next(&mut self, variable_speed: bool) -> f32 {
        self.level = if variable_speed {
            self.level.saturating_sub(1)
        } else {
            (self.level + 1).min(self.frames)
        };
        self.level as f32 / self.frames as f32
    }
}

fn mix(
    out: &mut [f32],
    channels: usize,
    signal: &mut Signal,
    track: Option<&mut TrackReader>,
    synth: &mut FireSynth,
    gain: &mut PlaybackGain,
) {
    if std::mem::take(&mut signal.silence) || signal.paused {
        synth.silence();
    }
    if signal.paused {
        gain.level = if signal.variable_speed {
            0
        } else {
            gain.frames
        };
        out.fill(0.);
        return;
    }
    let audible = (!signal.variable_speed || gain.level != 0)
        && !signal.muted
        && signal.volume != 0
        && signal.progress.is_some_and(|last| last.elapsed() <= STALE);
    let booms = std::mem::take(&mut signal.booms);
    if audible && !signal.variable_speed {
        synth.trigger(booms);
    } else if !audible {
        synth.silence();
    }
    let mut track = track;
    for frame in out.chunks_exact_mut(channels) {
        let track = track.as_deref_mut().map_or([0.; 2], TrackReader::frame);
        let level = gain.next(signal.variable_speed);
        if level == 0. {
            frame.fill(0.);
            continue;
        }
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
            *sample = (music + fire).clamp(-1., 1.) * level;
        }
    }
    if audible && signal.variable_speed && gain.level == 0 {
        synth.silence();
    }
}

struct OutputControl {
    signal: Publish<(Signal, usize)>,
    track: Publish<Option<TrackReader>>,
    track_changed: bool,
    booms: Arc<AtomicU8>,
}

struct OutputMixer {
    signal: Subscribe<(Signal, usize)>,
    track: Subscribe<Option<TrackReader>>,
    booms: Arc<AtomicU8>,
    reset: usize,
    synth: FireSynth,
    gain: PlaybackGain,
}

impl OutputMixer {
    fn new(rate: u32, initial: Signal) -> (Self, OutputControl) {
        let (write_signal, signal) = latest(|| (initial, 0));
        let (write_track, track) = latest(|| None);
        let booms = Arc::new(AtomicU8::new(0));
        (
            Self {
                signal,
                track,
                booms: booms.clone(),
                reset: 0,
                synth: FireSynth::new(rate),
                gain: PlaybackGain::new(rate, initial.variable_speed),
            },
            OutputControl {
                signal: write_signal,
                track: write_track,
                track_changed: false,
                booms,
            },
        )
    }

    // CPAL's data callback owns the synth and uses only fixed-size buffers and
    // atomic SPSC handoffs. No mutex, allocator, thread wake-up or blocking OS
    // call is reachable here. Retired track readers are reclaimed by the studio.
    fn render(&mut self, out: &mut [f32], channels: usize) {
        let (mut signal, reset) = *self.signal.read();
        if signal.export_started.is_some() {
            out.fill(0.);
            return;
        }
        signal.silence = self.reset != reset;
        self.reset = reset;
        signal.booms = usize::from(self.booms.swap(0, AcqRel));
        mix(
            out,
            channels,
            &mut signal,
            self.track.read().as_mut(),
            &mut self.synth,
            &mut self.gain,
        );
    }
}

struct DeviceOutput {
    _stream: OutputStream,
    rate: u32,
    failed: Arc<AtomicBool>,
    control: OutputControl,
}

enum OutputStream {
    Device {
        _stream: Stream,
    },
    #[cfg(test)]
    Simulated {
        _stream: tests::SimulatedStream,
    },
}

struct Input {
    latest: Subscribe<Option<Observation>>,
    status: Arc<AtomicU8>,
    name: String,
    source: Source,
}

enum Source {
    Track {
        cancel: Arc<AtomicBool>,
    },
    // CPAL stops the input stream on Drop. The microphone is never routed to mix().
    Microphone {
        _stream: Stream,
    },
    #[cfg(test)]
    SimulatedMic {
        _stream: tests::SimulatedStream,
    },
}

#[derive(Default)]
pub(crate) struct Audio {
    signal: Signal,
    reset: usize,
    output: Option<DeviceOutput>,
    opening_track: bool,
    input: Option<Input>,
}

impl Audio {
    #[cfg(test)]
    pub(crate) fn attach_simulated_mic(
        &mut self,
    ) -> (impl FnMut(Observation) + use<>, Arc<AtomicBool>) {
        let (mut publish, latest) = latest(|| None);
        let dropped = Arc::new(AtomicBool::new(false));
        self.attach_capture(
            latest,
            Arc::new(AtomicU8::new(RUNNING)),
            Source::SimulatedMic {
                _stream: tests::SimulatedStream(dropped.clone()),
            },
        );
        (move |observation| publish.send(Some(observation)), dropped)
    }

    #[cfg(test)]
    pub(crate) fn attach_simulated_track(&mut self) -> Arc<AtomicBool> {
        let (dropped, _, _) = tests::output(self);
        let rate = self.prepare_track().unwrap();
        let (_, samples) = ring();
        self.attach_track(
            Track {
                samples,
                cancel: Arc::new(AtomicBool::new(false)),
                name: "Piste simulée".into(),
            },
            rate,
        )
        .unwrap();
        dropped
    }

    pub fn prepare_track(&mut self) -> Result<u32, String> {
        let rate = self.output_rate()?;
        self.opening_track = true;
        Ok(rate)
    }

    fn output_rate(&mut self) -> Result<u32, String> {
        if let Some(output) = &self.output {
            return if output.failed.load(Relaxed) {
                Err("La sortie audio a été déconnectée.".into())
            } else {
                Ok(output.rate)
            };
        }
        let device = cpal::default_host()
            .default_output_device()
            .ok_or("Aucune sortie audio disponible.")?;
        let config = device.default_output_config().map_err(|e| e.to_string())?;
        let rate = config.sample_rate();
        let channels = usize::from(config.channels());
        let failed = Arc::new(AtomicBool::new(false));
        let report = failed.clone();
        let (mut mixer, control) = OutputMixer::new(rate, self.signal);
        let stream = device
            .build_output_stream(
                config.config(),
                move |out: &mut [f32], _| mixer.render(out, channels),
                move |_| report.store(true, Relaxed),
                None,
            )
            .map_err(|err| err.to_string())?;
        stream.play().map_err(|err| err.to_string())?;
        self.output = Some(DeviceOutput {
            _stream: OutputStream::Device { _stream: stream },
            rate,
            failed,
            control,
        });
        Ok(rate)
    }

    pub fn attach_track(&mut self, track: Track, rate: u32) -> Result<(), String> {
        let opening = std::mem::take(&mut self.opening_track);
        let output = self
            .output
            .as_mut()
            .filter(|output| opening && output.rate == rate && !output.failed.load(Relaxed))
            .ok_or("La sortie audio de la piste n’est plus disponible.")?;
        let (publish, latest) = latest(|| None);
        let status = Arc::new(AtomicU8::new(RUNNING));
        output.control.track.send(Some(TrackReader {
            samples: track.samples,
            analysis: Analyser::new(rate, publish),
            status: status.clone(),
            chunk: None,
            offset: 0,
        }));
        output.control.track_changed = true;
        self.input = Some(Input {
            latest,
            status,
            name: track.name,
            source: Source::Track {
                cancel: track.cancel,
            },
        });
        Ok(())
    }

    pub fn attach_mic(&mut self) -> Result<(), String> {
        let device = cpal::default_host()
            .default_input_device()
            .ok_or("Aucun micro détecté. Vous pouvez choisir une piste locale.")?;
        let config = device.default_input_config().map_err(|e| e.to_string())?;
        let channels = usize::from(config.channels());
        let (publish, latest) = latest(|| None);
        let status = Arc::new(AtomicU8::new(RUNNING));
        let mut analysis = Analyser::new(config.sample_rate(), publish);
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
        self.attach_capture(latest, status, Source::Microphone { _stream: stream });
        Ok(())
    }

    fn attach_capture(
        &mut self,
        latest: Subscribe<Option<Observation>>,
        status: Arc<AtomicU8>,
        source: Source,
    ) {
        self.input = Some(Input {
            latest,
            status,
            name: "Micro".into(),
            source,
        });
    }

    pub fn latest(&mut self) -> Option<Observation> {
        *self.input.as_mut()?.latest.read()
    }

    pub fn input_name(&self) -> Option<&str> {
        self.input.as_ref().map(|input| input.name.as_str())
    }

    fn track_attached(&self) -> bool {
        self.input
            .as_ref()
            .is_some_and(|input| matches!(input.source, Source::Track { .. }))
    }

    fn release_idle_output(&mut self) {
        if !self.fire_wants_output() && !self.opening_track && !self.track_attached() {
            self.output.take();
        }
    }

    pub fn stop_input(&mut self) {
        self.opening_track = false;
        if let Some(Input {
            source: Source::Track { cancel },
            ..
        }) = self.input.take()
        {
            cancel.store(true, Release);
            if let Some(output) = &mut self.output {
                output.control.track.send(None);
                output.control.track_changed = true;
            }
        }
        self.release_idle_output();
    }

    pub fn needs_monitoring(&self) -> bool {
        self.output.is_some() || self.input.is_some()
    }

    pub fn poll_output_failure(&mut self) -> Option<bool> {
        let output = self.output.as_mut()?;
        if !output.failed.load(Relaxed) {
            if output.control.track_changed {
                output.control.track_changed = !output.control.track.reclaim();
            }
            return None;
        }
        let track_interrupted = self.opening_track || self.track_attached();
        self.signal.muted = true;
        if track_interrupted {
            self.stop_input();
        }
        self.output.take();
        Some(track_interrupted)
    }

    pub fn stop(&mut self) {
        self.signal.muted = true;
        self.stop_input();
    }

    pub fn input_ended(&self) -> Option<&'static str> {
        match self.input.as_ref()?.status.load(Relaxed) {
            FINISHED => Some("Piste terminée."),
            FAILED => Some("Source audio interrompue."),
            _ => None,
        }
    }

    pub fn set_variable_speed(&mut self, active: bool) {
        if self.signal.variable_speed != active {
            self.signal.variable_speed = active;
            // Discard pending impulses while the callback fades its current mix.
            if let Some(output) = &mut self.output {
                output.control.booms.store(0, Relaxed);
            }
            self.send_signal();
        }
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.signal.paused = paused;
        self.signal.progress = None;
        self.reset_signal();
        if let Some(input) = &mut self.input {
            input.latest.read().take();
        }
    }

    pub fn pause_for_export(&mut self) -> Option<Observation> {
        self.signal.export_started = Some(Instant::now());
        self.send_signal();
        self.latest()
    }

    pub fn resume_after_export(&mut self) {
        if let Some(started) = self.signal.export_started.take() {
            self.signal.progress = self
                .signal
                .progress
                .and_then(|last| last.checked_add(started.elapsed()));
            self.send_signal();
        }
    }

    fn reset_signal(&mut self) {
        self.reset = self.reset.wrapping_add(1);
        if let Some(output) = &mut self.output {
            output.control.booms.store(0, Relaxed);
        }
        self.send_signal();
    }

    fn send_signal(&mut self) {
        if let Some(output) = &mut self.output {
            output.control.signal.send((self.signal, self.reset));
        }
    }

    pub fn publish(&mut self, fire: Option<f64>, jet: bool, boom: bool) {
        if let Some(fire) = fire {
            self.signal.fire = fire as f32;
        }
        self.signal.jet = f32::from(u8::from(jet));
        self.signal.progress = Some(Instant::now());
        self.send_signal();
        if boom
            && !self.signal.variable_speed
            && self.fire_wants_output()
            && let Some(output) = &mut self.output
        {
            // The producer can race only with a swap to zero on the callback.
            let booms = &output.control.booms;
            let _ = booms.try_update(Release, Relaxed, |count| {
                (usize::from(count) < MAX_BOOMS).then(|| count + 1)
            });
        }
    }

    fn fire_wants_output(&self) -> bool {
        !self.signal.muted && self.signal.volume != 0
    }

    pub fn enabled(&self) -> bool {
        !self.signal.muted
    }

    pub fn volume(&self) -> u8 {
        self.signal.volume
    }

    pub fn volume_by(&mut self, delta: i16) -> Result<(), String> {
        let volume = (i16::from(self.signal.volume) + delta).clamp(0, 100) as u8;
        if volume != 0 && self.enabled() {
            self.output_rate()?;
        }
        self.signal.volume = volume;
        if volume == 0 {
            self.reset_signal();
            self.release_idle_output();
        } else {
            self.send_signal();
        }
        Ok(())
    }

    pub fn toggle(&mut self) -> Result<(), String> {
        let enable = !self.enabled();
        if enable && self.volume() != 0 {
            self.output_rate()?;
        }
        self.signal.muted = !enable;
        self.reset_signal();
        self.release_idle_output();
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
        let mut gain = PlaybackGain::new(48000, false);
        mix(
            &mut buffers[0],
            2,
            &mut signal,
            None,
            &mut FireSynth::new(48000),
            &mut gain,
        );
        assert!(buffers[0].iter().any(|sample| sample.abs() > 0.001));
        signal.volume = 25;
        mix(
            &mut buffers[1],
            2,
            &mut signal,
            None,
            &mut FireSynth::new(48000),
            &mut gain,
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
            mix(&mut buffers[0], 2, &mut signal, None, &mut synth, &mut gain);
            assert!(buffers[0].iter().all(|sample| *sample == 0.));
            assert!(synth.booms.iter().all(Option::is_none));
        }
    }

    #[test]
    fn impulses_are_bounded_and_do_not_replay_after_pause() {
        let mut audio = Audio::default();
        let (_, _, mut mixer) = output(&mut audio);
        audio.toggle().unwrap();
        for _ in 0..500 {
            audio.publish(Some(0.), false, true);
        }
        let mut out = [0.; 1024];
        mixer.render(&mut out, 1);
        assert!(out.iter().any(|sample| sample.abs() > 0.001));
        assert_eq!(mixer.synth.booms.iter().flatten().count(), MAX_BOOMS);
        audio.set_paused(true);
        audio.set_paused(false);
        audio.publish(Some(0.), false, false);
        mixer.render(&mut out, 1);
        assert!(out.iter().all(|sample| *sample == 0.));
    }

    pub(super) struct SimulatedStream(pub(super) Arc<AtomicBool>);

    impl Drop for SimulatedStream {
        fn drop(&mut self) {
            self.0.store(true, Relaxed);
        }
    }

    pub(super) fn output(audio: &mut Audio) -> (Arc<AtomicBool>, Arc<AtomicBool>, OutputMixer) {
        let (mixer, control) = OutputMixer::new(48000, audio.signal);
        let dropped = Arc::new(AtomicBool::new(false));
        let failed = Arc::new(AtomicBool::new(false));
        audio.output = Some(DeviceOutput {
            _stream: OutputStream::Simulated {
                _stream: SimulatedStream(dropped.clone()),
            },
            rate: 48000,
            failed: failed.clone(),
            control,
        });
        (dropped, failed, mixer)
    }

    #[test]
    fn muting_fire_drops_its_only_output() {
        let mut audio = Audio::default();
        audio.signal.muted = false;
        let (dropped, _, _) = output(&mut audio);
        audio.toggle().unwrap();
        assert!(dropped.load(Relaxed), "U laisse la sortie ouverte");
    }

    #[test]
    fn unreadable_track_drops_a_provisional_output() {
        let mut audio = Audio::default();
        let (dropped, _, _) = output(&mut audio);
        assert_eq!(audio.prepare_track().unwrap(), 48000);
        let path = PathBuf::from("/dev/null/flame-unreadable.wav");
        assert!(pollster::block_on(Track::open(path, 48000)).is_err());
        audio.stop_input();
        assert!(
            dropped.load(Relaxed),
            "échec de décodage : sortie encore ouverte"
        );
    }

    #[test]
    fn cancelling_track_before_attach_drops_the_output() {
        let mut audio = Audio::default();
        let (dropped, _, _) = output(&mut audio);
        assert_eq!(audio.prepare_track().unwrap(), 48000);
        audio.stop_input();
        assert!(
            dropped.load(Relaxed),
            "annulation avant attachement : sortie encore ouverte"
        );
    }

    #[test]
    fn detects_disconnected_output_when_only_fire_is_playing() {
        let mut audio = Audio::default();
        audio.signal.muted = false;
        let (dropped, failed, _) = output(&mut audio);
        failed.store(true, Relaxed);
        assert_eq!(audio.poll_output_failure(), Some(false));
        assert!(dropped.load(Relaxed));
        assert!(!audio.enabled());
        assert_eq!(audio.poll_output_failure(), None);
    }

    #[test]
    fn source_du_callback_sans_reception_qui_reveille_un_thread() {
        let source = include_str!("device.rs");
        let decoder = source
            .split_once("impl Track {")
            .unwrap()
            .1
            .split_once("struct TrackReader")
            .unwrap()
            .0;
        assert!(
            !decoder.contains("sync_channel"),
            "file pleine : try_recv réveille le producteur sous un mutex de std"
        );
        for (start, end) in [
            ("impl TrackReader {", "struct Signal"),
            ("fn mix(", "struct OutputControl"),
            ("fn render(&mut self, out:", "struct DeviceOutput"),
        ] {
            let callback = source
                .split_once(start)
                .unwrap()
                .1
                .split_once(end)
                .unwrap()
                .0;
            assert!(!callback.contains(".lock(") && !callback.contains(".try_lock("));
            assert!(!callback.contains(".try_recv("));
        }
        let analyser = include_str!("analyser.rs")
            .split_once("#[cfg(test)]")
            .unwrap()
            .0;
        assert!(!analyser.contains("Mutex"));
    }

    #[test]
    fn saturated_track_drains_in_order_while_fire_is_muted() {
        let mut audio = Audio::default();
        audio.signal.muted = false;
        let (dropped, _, mut mixer) = output(&mut audio);
        assert_eq!(audio.prepare_track().unwrap(), 48000);
        let (mut decoder, samples) = ring();
        let cancel = Arc::new(AtomicBool::new(false));
        audio
            .attach_track(
                Track {
                    samples,
                    cancel: cancel.clone(),
                    name: "Piste simulée".into(),
                },
                48000,
            )
            .unwrap();

        for block in 1..=BLOCKS {
            assert!(decoder.push(Packet::Samples(Chunk {
                frames: [[block as f32 * 0.1, -0.5]; BLOCK],
                len: BLOCK,
            })));
        }
        assert!(!decoder.push(Packet::End(FAILED)));
        audio.toggle().unwrap();
        assert!(!dropped.load(Relaxed), "la piste garde la sortie malgré U");
        let mut out = [0.; BLOCK * 2];
        for block in 1..=BLOCKS {
            mixer.render(&mut out, 2);
            assert!(
                out.chunks_exact(2)
                    .all(|frame| frame == [block as f32 * 0.1, -0.5])
            );
            if block == 1 {
                assert!(decoder.push(Packet::End(FAILED)));
            }
        }
        mixer.render(&mut out, 2);
        assert!(out.iter().all(|sample| *sample == 0.));
        assert_eq!(audio.input_ended(), Some("Source audio interrompue."));
        audio.stop_input();
        assert!(cancel.load(Relaxed));
        assert!(dropped.load(Relaxed));
    }

    #[test]
    fn export_silences_track_and_fire_without_consuming_the_playhead() {
        let mut audio = Audio::default();
        audio.signal.muted = false;
        let (dropped, failed, mut mixer) = output(&mut audio);
        audio.prepare_track().unwrap();
        let (mut decoder, samples) = ring();
        audio
            .attach_track(
                Track {
                    samples,
                    cancel: Arc::new(AtomicBool::new(false)),
                    name: "Piste simulée".into(),
                },
                48000,
            )
            .unwrap();
        for _ in 0..4 {
            assert!(decoder.push(Packet::Samples(Chunk {
                frames: [[0.2, -0.5]; BLOCK],
                len: BLOCK,
            })));
        }
        let mut out = [0.; BLOCK];
        for _ in 0..7 {
            mixer.render(&mut out, 2);
        }
        let before = audio.latest().expect("la piste a publié une observation");
        let position = mixer.track.read().as_ref().unwrap().offset;
        audio.publish(Some(1.), true, true);
        assert_eq!(audio.pause_for_export().unwrap().at, before.at);
        for _ in 0..4 {
            mixer.render(&mut out, 2);
            assert!(out.iter().all(|sample| *sample == 0.));
        }
        assert_eq!(mixer.track.read().as_ref().unwrap().offset, position);
        assert_eq!(audio.latest().unwrap().at, before.at);
        assert_eq!(mixer.booms.load(Relaxed), 1);
        assert!(!dropped.load(Relaxed));

        audio.resume_after_export();
        mixer.render(&mut out, 2);
        assert!(out.iter().any(|sample| *sample != 0.));
        assert_eq!(
            mixer.track.read().as_ref().unwrap().offset,
            position + BLOCK / 2
        );
        assert_eq!(mixer.booms.load(Relaxed), 0);

        audio.set_paused(true);
        audio.pause_for_export();
        audio.resume_after_export();
        mixer.render(&mut out, 2);
        assert!(out.iter().all(|sample| *sample == 0.));
        assert_eq!(
            mixer.track.read().as_ref().unwrap().offset,
            position + BLOCK / 2
        );

        audio.pause_for_export();
        failed.store(true, Relaxed);
        assert_eq!(audio.poll_output_failure(), Some(true));
        assert!(dropped.load(Relaxed));
        audio.resume_after_export();
        assert!(audio.input_name().is_none());
        assert!(!audio.needs_monitoring());
    }

    #[test]
    fn zero_volume_releases_the_output_but_preserves_the_fire_toggle() {
        let mut audio = Audio::default();
        let (dropped, _, _) = output(&mut audio);
        audio.toggle().unwrap();
        audio.volume_by(-100).unwrap();
        assert!(dropped.load(Relaxed));
        assert!(audio.enabled());
        audio.toggle().unwrap();
        assert!(!audio.enabled());
    }

    #[test]
    fn losing_the_output_while_opening_a_track_clears_the_reservation() {
        let mut audio = Audio::default();
        let (dropped, failed, _) = output(&mut audio);
        assert_eq!(audio.prepare_track().unwrap(), 48000);
        failed.store(true, Relaxed);
        assert_eq!(audio.poll_output_failure(), Some(true));
        assert!(dropped.load(Relaxed));
        assert!(!audio.opening_track);
    }

    #[test]
    fn simulated_microphone_feeds_mapping_and_stops_once() {
        let mut audio = Audio::default();
        let (mut publish, stopped) = audio.attach_simulated_mic();
        publish(Observation {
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
        publish(Observation {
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
    fn c158a2_variable_speed_ramps_final_mix_down_and_up_while_analysing() {
        let mut audio = Audio::default();
        let (_, _, mut mixer) = output(&mut audio);
        let rate = audio.prepare_track().unwrap();
        let (mut decoder, samples) = ring();
        for _ in 0..4 {
            assert!(decoder.push(Packet::Samples(Chunk {
                frames: [[0.5; 2]; BLOCK],
                len: BLOCK,
            })));
        }
        audio
            .attach_track(
                Track {
                    samples,
                    cancel: Arc::new(AtomicBool::new(false)),
                    name: "Signal constant".into(),
                },
                rate,
            )
            .unwrap();
        let mut initial = [0.];
        mixer.render(&mut initial, 1);
        assert_eq!(initial, [0.5]);

        let max_jump = |initial, samples: &[f32]| {
            std::iter::once(initial)
                .chain(samples.iter().copied())
                .zip(samples.iter().copied())
                .map(|(a, b)| (b - a).abs())
                .fold(0., f32::max)
        };
        audio.set_variable_speed(true);
        let mut down = [0.; 256];
        for block in down.chunks_mut(128) {
            mixer.render(block, 1);
        }
        assert_eq!(down[255], 0.);
        let mut silent = [1.; 2048];
        mixer.render(&mut silent, 1);
        assert!(silent.iter().all(|&sample| sample == 0.));
        assert!(audio.latest().unwrap().at >= 2048. / f64::from(rate));

        audio.set_variable_speed(false);
        let mut up = [0.; 256];
        for block in up.chunks_mut(128) {
            mixer.render(block, 1);
        }
        assert_eq!(up[255], 0.5);
        let down_jump = max_jump(initial[0], &down);
        let up_jump = max_jump(0., &up);
        println!("Écart maximal à 48 kHz : descente {down_jump}, montée {up_jump}");
        assert!(down_jump <= 0.003 && up_jump <= 0.003);
    }

    #[test]
    fn c158a2_playback_gain_applies_after_the_fire_mix() {
        let mut audio = [Audio::default(), Audio::default()];
        let mut mixers = audio.each_mut().map(|audio| {
            let (_, _, mut mixer) = output(audio);
            audio.toggle().unwrap();
            audio.publish(Some(1.), true, true);
            mixer.render(&mut [0.; 256], 1);
            mixer
        });
        audio[0].set_variable_speed(true);
        let mut down = [[0.; 240]; 2];
        for (mixer, samples) in mixers.iter_mut().zip(&mut down) {
            mixer.render(samples, 1);
        }
        assert!(down[1].iter().any(|sample| sample.abs() > 0.001));
        for (i, (&faded, dry)) in down[0].iter().zip(down[1]).enumerate() {
            assert_eq!(faded, dry * ((239 - i) as f32 / 240.));
        }
        assert!(mixers[0].synth.booms.iter().all(Option::is_none));
    }

    #[test]
    fn local_wave_pauses_at_the_same_position_and_finishes() {
        const RATE: u32 = 48000;
        const LEN: u32 = 1024;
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
            wav.extend((((i % 480) as i16) * 32).to_le_bytes());
        }
        std::fs::write(&path, wav).unwrap();
        let track = pollster::block_on(Track::open(path.clone(), RATE)).unwrap();
        let mut audio = Audio::default();
        let (dropped, _, mut mixer) = output(&mut audio);
        audio.prepare_track().unwrap();
        audio.attach_track(track, RATE).unwrap();
        let mut out = [0.; 128];
        mixer.render(&mut out, 2);
        assert!(out.iter().any(|sample| *sample > 0.));
        let position = mixer.track.read().as_ref().unwrap().offset;
        audio.set_paused(true);
        mixer.render(&mut out, 2);
        assert!(out.iter().all(|sample| *sample == 0.));
        assert_eq!(mixer.track.read().as_ref().unwrap().offset, position);
        audio.set_paused(false);
        mixer.render(&mut out, 2);
        assert_eq!(
            mixer.track.read().as_ref().unwrap().offset,
            position + out.len() / 2
        );
        audio.set_variable_speed(true);
        audio.toggle().unwrap();
        audio.publish(Some(1.), true, true);
        let before = mixer.track.read().as_ref().unwrap().offset;
        for _ in 0..4 {
            mixer.render(&mut out, 2);
        }
        mixer.render(&mut out, 2);
        assert!(out.iter().all(|sample| *sample == 0.));
        assert_eq!(
            mixer.track.read().as_ref().unwrap().offset,
            before + 5 * out.len() / 2
        );
        audio.set_variable_speed(false);
        mixer.render(&mut out, 2);
        assert!(out.iter().any(|sample| *sample > 0.));
        assert!(mixer.synth.booms.iter().all(Option::is_none));
        let deadline = Instant::now() + Duration::from_secs(2);
        while audio.input_ended().is_none() {
            assert!(Instant::now() < deadline, "fin du fichier");
            mixer.render(&mut out, 2);
            std::thread::yield_now();
        }
        assert_eq!(audio.input_ended(), Some("Piste terminée."));
        audio.toggle().unwrap();
        audio.stop_input();
        assert!(dropped.load(Relaxed));
        std::fs::remove_file(path).unwrap();
    }
}
