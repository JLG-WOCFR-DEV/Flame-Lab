//! The Web Audio analyser's 2048-sample Blackman window and C134 band scaling.
use crate::vj::Observation;
use std::sync::{Arc, Mutex};

const SIZE: usize = 2048;
const HOP: usize = 512;
pub(super) type Latest = Arc<Mutex<Option<Observation>>>;

pub(super) struct Analyser {
    latest: Latest,
    samples: [f32; SIZE],
    window: [f32; SIZE],
    real: [f32; SIZE],
    imag: [f32; SIZE],
    edges: [usize; 4],
    total: u64,
    rate: f64,
}

impl Analyser {
    pub fn new(rate: u32, latest: Latest) -> Self {
        let rate = f64::from(rate);
        Self {
            latest,
            samples: [0.; SIZE],
            window: std::array::from_fn(|i| {
                let t = std::f32::consts::TAU * i as f32 / SIZE as f32;
                0.42 - 0.5 * t.cos() + 0.08 * (2. * t).cos()
            }),
            real: [0.; SIZE],
            imag: [0.; SIZE],
            edges: [35., 180., 1800., 8000.]
                .map(|hz| ((hz * SIZE as f64 / rate).ceil() as usize).min(SIZE / 2)),
            total: 0,
            rate,
        }
    }

    pub fn push(&mut self, sample: f32) {
        self.samples[self.total as usize % SIZE] = if sample.is_finite() { sample } else { 0. };
        self.total += 1;
        if self.total < SIZE as u64 || !self.total.is_multiple_of(HOP as u64) {
            return;
        }
        let start = self.total as usize % SIZE;
        for i in 0..SIZE {
            let reversed = i.reverse_bits() >> (usize::BITS - SIZE.trailing_zeros());
            self.real[reversed] = self.samples[(start + i) % SIZE] * self.window[i];
            self.imag[reversed] = 0.;
        }
        let mut size = 2;
        while size <= SIZE {
            let half = size / 2;
            let (sin, cos) = (-std::f32::consts::TAU / size as f32).sin_cos();
            let (mut wr, mut wi) = (1., 0.);
            for j in 0..half {
                for i in (j..SIZE).step_by(size) {
                    let k = i + half;
                    let r = wr * self.real[k] - wi * self.imag[k];
                    let im = wr * self.imag[k] + wi * self.real[k];
                    self.real[k] = self.real[i] - r;
                    self.imag[k] = self.imag[i] - im;
                    self.real[i] += r;
                    self.imag[i] += im;
                }
                (wr, wi) = (wr * cos - wi * sin, wr * sin + wi * cos);
            }
            size *= 2;
        }
        let scale = (SIZE as f64).powi(2);
        let band = |i: usize| {
            let power: f64 = (self.edges[i]..self.edges[i + 1])
                .map(|j| f64::from(self.real[j]).powi(2) + f64::from(self.imag[j]).powi(2))
                .sum();
            ((10. * (power / scale).log10() + 52.) / 42.).clamp(0., 1.)
        };
        if let Ok(mut latest) = self.latest.try_lock() {
            *latest = Some(Observation {
                at: self.total as f64 / self.rate,
                bass: band(0),
                mid: band(1),
                treble: band(2),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separates_tones_and_silence_without_a_device() {
        for (hz, band) in [
            (0., None),
            (90., Some(0)),
            (750., Some(1)),
            (4000., Some(2)),
        ] {
            let latest = Latest::default();
            let mut analyser = Analyser::new(48000, latest.clone());
            for i in 0..SIZE {
                analyser.push(0.7 * (std::f32::consts::TAU * hz * i as f32 / 48000.).sin());
            }
            let frame = latest.lock().unwrap().unwrap();
            assert_eq!(frame.at, SIZE as f64 / 48000.);
            for (i, energy) in [frame.bass, frame.mid, frame.treble]
                .into_iter()
                .enumerate()
            {
                if Some(i) == band {
                    assert!(energy > 0.8);
                } else {
                    assert!(energy < 0.05);
                }
            }
        }
    }
}
