//! Synthétiseur audio du feu natif (CPAL) sans allocation ni verrou dans le callback.
//! Piloté par `core.studio_fire_activity()`, avec rampe douce 5 ms sur pause/muet/hors-1×.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{
    Arc,
    atomic::{AtomicBool, AtomicU32, Ordering},
};

struct SharedAudio {
    enabled: AtomicBool,
    audible: AtomicBool,
    volume_bits: AtomicU32,
    activity_bits: AtomicU32,
}

impl SharedAudio {
    fn new() -> Self {
        Self {
            enabled: AtomicBool::new(false),
            audible: AtomicBool::new(true),
            volume_bits: AtomicU32::new(0.45f32.to_bits()),
            activity_bits: AtomicU32::new(0.0f32.to_bits()),
        }
    }
}

/// Synthèse procédurale pure (zéro allocation) : grondement grave + souffle médium + crépitements.
pub struct FireSynth {
    rng: u64,
    low: f32,
    mid: f32,
    crackle_env: f32,
    gain: f32,
    ramp_step: f32,
}

impl FireSynth {
    pub fn new(sample_rate: f32) -> Self {
        let ramp_frames = (sample_rate * 0.005).max(1.0);
        Self {
            rng: 0x9e37_79b9_7f4a_7c15,
            low: 0.0,
            mid: 0.0,
            crackle_env: 0.0,
            gain: 0.0,
            ramp_step: 1.0 / ramp_frames,
        }
    }

    #[inline]
    fn next_white(&mut self) -> f32 {
        let mut x = self.rng;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng = x;
        let bits = ((x.wrapping_mul(0x2545_f491_4f6c_dd1d)) >> 40) as u32;
        (bits as f32 / ((1u32 << 24) as f32)) * 2.0 - 1.0
    }

    #[inline]
    pub fn next_sample(&mut self, active: bool, volume: f32, activity: f32) -> f32 {
        let target = if active {
            (volume.clamp(0.0, 1.0) * (0.18 + 0.82 * activity.clamp(0.0, 1.5))).min(1.0)
        } else {
            0.0
        };
        if self.gain < target {
            self.gain = (self.gain + self.ramp_step).min(target);
        } else if self.gain > target {
            self.gain = (self.gain - self.ramp_step).max(target);
        }
        if self.gain <= 1e-6 {
            return 0.0;
        }
        let w = self.next_white();
        // Grondement grave (~90 Hz) + souffle médium (~450 Hz)
        self.low += 0.014 * (w - self.low);
        self.mid += 0.075 * (w - self.mid);
        let roar = self.low * 1.45 + (self.mid - self.low) * 0.48;

        // Crépitements brefs proportionnels à l'activité
        let pop_chance = 0.00025 + 0.0009 * activity.clamp(0.0, 1.0);
        if self.next_white().abs() > 1.0 - pop_chance {
            self.crackle_env = (self.crackle_env + 0.55).min(1.0);
        }
        self.crackle_env *= 0.965;
        let crackle = w * self.crackle_env * 0.42;

        ((roar + crackle) * self.gain * 0.42).clamp(-0.95, 0.95)
    }
}

pub struct FireAudio {
    shared: Arc<SharedAudio>,
    _stream: Option<cpal::Stream>,
}

impl FireAudio {
    pub fn new() -> Self {
        let shared = Arc::new(SharedAudio::new());
        let stream = Self::open_stream(shared.clone());
        Self {
            shared,
            _stream: stream,
        }
    }

    fn open_stream(shared: Arc<SharedAudio>) -> Option<cpal::Stream> {
        let host = cpal::default_host();
        let device = host.default_output_device()?;
        let config = device.default_output_config().ok()?;
        let channels = config.channels() as usize;
        let sample_rate = config.sample_rate() as f32;
        let mut synth = FireSynth::new(sample_rate);
        let stream = device
            .build_output_stream(
                config.into(),
                move |data: &mut [f32], _| {
                    let active = shared.enabled.load(Ordering::Relaxed)
                        && shared.audible.load(Ordering::Relaxed);
                    let volume = f32::from_bits(shared.volume_bits.load(Ordering::Relaxed));
                    let activity = f32::from_bits(shared.activity_bits.load(Ordering::Relaxed));
                    for frame in data.chunks_exact_mut(channels.max(1)) {
                        let s = synth.next_sample(active, volume, activity);
                        frame.fill(s);
                    }
                },
                |_| {},
                None,
            )
            .ok()?;
        stream.play().ok()?;
        Some(stream)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.shared.enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn set_volume(&self, volume: f32) {
        self.shared
            .volume_bits
            .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    pub fn update(&self, playing: bool, speed: f64, activity: f64) {
        let normal_speed = (speed - 1.0).abs() < 1e-3;
        self.shared
            .audible
            .store(playing && normal_speed, Ordering::Relaxed);
        self.shared
            .activity_bits
            .store((activity as f32).clamp(0.0, 2.0).to_bits(), Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::FireSynth;

    #[test]
    fn fire_synth_ramps_smoothly_and_silences_when_inactive() {
        let mut synth = FireSynth::new(48_000.0);
        let mut max_abs = 0.0f32;
        for _ in 0..4800 {
            max_abs = max_abs.max(synth.next_sample(true, 0.7, 0.8).abs());
        }
        assert!(max_abs > 0.02, "synth should emit audible signal ({max_abs})");
        let mut last = 1.0f32;
        for _ in 0..400 {
            last = synth.next_sample(false, 0.7, 0.8).abs();
        }
        assert_eq!(last, 0.0, "synth must reach exact silence after 5ms ramp");
    }
}
