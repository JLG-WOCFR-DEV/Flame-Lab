//! CPU envelopes for the fire accompaniment. The device callback owns the synth.
mod analyser;
mod device;
mod realtime;
pub(crate) use device::{Audio, Track, authorize_mic};

const MAX_BOOMS: usize = 4;
const BOOM_SECONDS: f32 = 0.24;

struct FireSynth {
    state: u32,
    rumble: f32,
    air: f32,
    dc: f32,
    fire: f32,
    jet: f32,
    crackle: f32,
    booms: [Option<f32>; MAX_BOOMS],
    dt: f32,
    filters: [f32; 3],
}

impl FireSynth {
    fn new(rate: u32) -> Self {
        let dt = 1. / rate as f32;
        let filters = [45., 550., 1600.].map(|hz| 1. - (-std::f32::consts::TAU * hz * dt).exp());
        Self {
            state: 0x46495245,
            rumble: 0.,
            air: 0.,
            dc: 0.,
            fire: 0.,
            jet: 0.,
            crackle: 0.,
            booms: [None; MAX_BOOMS],
            dt,
            filters,
        }
    }

    fn silence(&mut self) {
        self.booms.fill(None);
        self.crackle = 0.;
        self.fire = 0.;
        self.jet = 0.;
    }

    fn trigger(&mut self, count: usize) {
        for age in self
            .booms
            .iter_mut()
            .filter(|age| age.is_none())
            .take(count)
        {
            *age = Some(0.);
        }
    }

    fn sample(&mut self, fire: f32, jet: f32, volume: f32) -> f32 {
        self.state = self.state.wrapping_mul(1664525).wrapping_add(1013904223);
        let unit = (self.state >> 8) as f32 / 16_777_216.;
        let noise = unit * 2. - 1.;
        self.rumble += (noise - self.rumble) * self.filters[1];
        self.dc += (self.rumble - self.dc) * self.filters[0];
        self.air += (noise - self.air) * self.filters[2];
        self.fire += (fire - self.fire) * (self.dt / 0.08).min(1.);
        self.jet += (jet - self.jet) * (self.dt / 0.05).min(1.);
        if unit < self.fire * 10. * self.dt {
            self.crackle = 1.;
        }
        let mut current = 0.35
            * ((self.rumble - self.dc) * (self.fire * 0.5).sqrt()
                + (noise - self.air) * self.jet
                + self.crackle * (noise - self.air));
        self.crackle = (self.crackle - self.dt / 0.04).max(0.);
        for age in &mut self.booms {
            if let Some(t) = *age {
                let envelope = (t / 0.003).min(1.) * (-t / 0.045).exp() * (1. - t / BOOM_SECONDS);
                let tone = (std::f32::consts::TAU * (95. * t - 90. * t * t)).sin();
                current += (noise * 0.65 + tone * 0.35) * envelope * (0.6 / MAX_BOOMS as f32);
                *age = (t + self.dt < BOOM_SECONDS).then_some(t + self.dt);
            }
        }
        current * volume * 0.5
    }
}
