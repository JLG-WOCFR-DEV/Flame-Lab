//! Presentation time determines the number of fixed solver ticks. The solver
//! owns the step number used by Timeline, Spectacle and Pyro-VJ.
use flame_core::{
    grid::Tier,
    quality::{Bounds, Governor, Policy, Settings},
    sim::{MAX_SUBSTEPS, SIMULATION_DT},
};

pub(crate) const MIN_SPEED: f64 = 0.02;
pub(crate) const MAX_SPEED: f64 = 4.;
// Keep C131's two-frame catch-up margin at the fastest requested rate.
const FAST_BUDGET: u32 = MAX_SUBSTEPS * MAX_SPEED as u32;
const MAX_FRAME_INTERVAL: f64 = 0.1;

pub(crate) struct Clock {
    speed: f64,
    accumulator: f64,
    frame_elapsed: f64,
    frame_simulated: f64,
    dropped: f64,
    governor: Option<Governor>,
    measured_seconds: f64,
    measured_steps: u32,
    pub achieved: Option<f64>,
}

impl Default for Clock {
    fn default() -> Self {
        Self {
            speed: 1.,
            accumulator: 0.,
            frame_elapsed: 0.,
            frame_simulated: 0.,
            dropped: 0.,
            governor: None,
            measured_seconds: 0.,
            measured_steps: 0,
            achieved: None,
        }
    }
}

impl Clock {
    pub fn speed(&self) -> f64 {
        self.speed
    }

    pub fn set_speed(&mut self, value: f64, tier: Tier) {
        self.set_speed_at(value, tier, 0.);
    }

    pub fn set_speed_at(&mut self, value: f64, tier: Tier, since_frame: f64) {
        if !value.is_finite() {
            return;
        }
        let value = value.clamp(MIN_SPEED, MAX_SPEED);
        if self.speed == value {
            return;
        }
        // Fold the previous rate up to the input timestamp, relative to the
        // last render. Applying the frame cap here bounds the pending integral.
        let until = since_frame.min(MAX_FRAME_INTERVAL).max(self.frame_elapsed);
        self.frame_simulated += (until - self.frame_elapsed) * self.speed;
        self.frame_elapsed = until;
        if value > 1. && self.governor.is_none() {
            // Fixed image profile. Only the substep setting has room to vary.
            self.governor = Some(Governor::new(
                tier,
                Settings {
                    ray_steps: 32,
                    render_scale: 1.,
                    pressure_cycles: 1,
                    max_substeps: FAST_BUDGET,
                    detail_octaves: 1,
                },
                Bounds {
                    min_ray_steps: 32,
                    min_render_scale: 1.,
                },
            ));
        } else if value <= 1. {
            self.governor = None;
        }
        self.speed = value;
        self.reset_meter();
    }

    pub fn restart(&mut self, tier: Tier) {
        let speed = self.speed;
        *self = Self::default();
        self.set_speed(speed, tier);
    }

    pub fn suspend(&mut self) {
        self.frame_elapsed = 0.;
        self.frame_simulated = 0.;
        if let Some(governor) = &mut self.governor {
            governor.reset_timing();
        }
        self.reset_meter();
    }

    fn reset_meter(&mut self) {
        self.measured_seconds = 0.;
        self.measured_steps = 0;
        self.achieved = None;
    }

    pub fn budget(&self) -> u32 {
        self.governor.as_ref().map_or(MAX_SUBSTEPS, |g| {
            let catch_up = (self.speed * f64::from(MAX_SUBSTEPS)).ceil() as u32;
            g.settings.max_substeps.min(catch_up)
        })
    }

    pub fn advance(&mut self, seconds: f64) -> u32 {
        if !seconds.is_finite() || seconds < 0. {
            return 0;
        }
        if let Some(governor) = &mut self.governor {
            governor.advance(seconds * 1000., Policy::DEFAULT);
        }
        let steps = self.take_steps(seconds);
        self.measured_steps += steps;
        self.measured_seconds += seconds;
        if self.measured_seconds >= 1. {
            self.achieved =
                Some(f64::from(self.measured_steps) * SIMULATION_DT / self.measured_seconds);
            self.measured_steps = 0;
            self.measured_seconds = 0.;
        }
        steps
    }

    fn take_steps(&mut self, seconds: f64) -> u32 {
        let accounted = std::mem::take(&mut self.frame_elapsed);
        let integrated = std::mem::take(&mut self.frame_simulated);
        if seconds > 0.25 {
            self.dropped += seconds + self.accumulator / self.speed;
            self.accumulator = 0.;
            return 0;
        }
        let used = seconds.min(MAX_FRAME_INTERVAL);
        self.dropped += seconds - used;
        self.accumulator += integrated + (used - accounted).max(0.) * self.speed;
        let budget = self.budget();
        let mut steps = 0;
        // Preserve the comparison and subtraction order of C131 at unity.
        let tolerance = if self.speed == 1. {
            0.
        } else {
            SIMULATION_DT * 1e-12
        };
        while self.accumulator + tolerance >= SIMULATION_DT && steps < budget {
            self.accumulator = (self.accumulator - SIMULATION_DT).max(0.);
            steps += 1;
        }
        if self.accumulator >= SIMULATION_DT {
            let kept = self.accumulator % SIMULATION_DT;
            self.dropped += (self.accumulator - kept) / self.speed;
            self.accumulator = kept;
        }
        steps
    }

    pub fn dropped(&self) -> f64 {
        self.dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn c158a2_speed_changes_integrate_only_their_own_interval() {
        let mut clock = Clock::default();
        clock.set_speed(0.02, Tier::S);
        clock.set_speed_at(4., Tier::S, 0.016);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        let expected = 0.016 * 0.02 + (SIMULATION_DT - 0.016) * 4.;
        assert!((clock.accumulator - expected).abs() < 1e-12);

        clock.restart(Tier::S);
        clock.set_speed(0.02, Tier::S);
        clock.set_speed_at(4., Tier::S, 0.005);
        clock.set_speed_at(0.5, Tier::S, 0.010);
        clock.set_speed_at(2., Tier::S, 0.015);
        assert_eq!(clock.advance(0.020), 1);
        assert!((clock.accumulator - (0.0326 - SIMULATION_DT)).abs() < 1e-12);
    }

    #[test]
    fn c158a2_frame_budget_and_wall_time_cap_apply_once() {
        let mut clock = Clock::default();
        clock.set_speed(0.02, Tier::S);
        clock.set_speed_at(4., Tier::S, 0.005);
        clock.set_speed_at(2., Tier::S, 0.050);
        clock.set_speed_at(0.5, Tier::S, 0.150);
        assert_eq!(clock.advance(0.200), 2);
        let integrated = 0.005 * 0.02 + 0.045 * 4. + 0.050 * 2.;
        assert!((clock.accumulator - integrated % SIMULATION_DT).abs() < 1e-12);

        clock.set_speed_at(4., Tier::S, 0.060);
        assert_eq!(clock.advance(0.260), 0);
        assert_eq!(clock.accumulator, 0.);
    }

    #[test]
    fn ten_wall_seconds_at_each_rate() {
        for hz in [60, 120] {
            for (speed, expected) in [(0.02, 12), (0.73, 438), (1., 600), (2.11, 1266), (4., 2400)]
            {
                let mut clock = Clock::default();
                clock.set_speed(speed, Tier::M);
                let actual = (0..hz * 10)
                    .map(|_| clock.advance(1. / f64::from(hz)))
                    .sum::<u32>();
                assert_eq!(actual, expected, "{hz} Hz, {speed}×");
                assert!(clock.dropped() < 1e-10);
            }
        }
        eprintln!(
            "Clock {} bytes on CPU, GPU resources 0",
            std::mem::size_of::<Clock>()
        );
    }

    #[test]
    fn fast_clock_absorbs_presentation_jitter_and_keeps_fraction_on_speed_change() {
        let mut clock = Clock::default();
        clock.set_speed(4., Tier::M);
        // 60 Hz mean, but the longer drawable needs five or six ticks.
        let ticks: u32 = (0..300)
            .map(|_| clock.advance(0.01) + clock.advance(2. * SIMULATION_DT - 0.01))
            .sum();
        assert_eq!(ticks, 2400);
        assert!(clock.dropped() < 1e-10);
        clock.restart(Tier::M);
        clock.set_speed(0.5, Tier::M);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        clock.set_speed(2., Tier::M);
        assert_eq!(clock.advance(SIMULATION_DT / 4.), 1);
    }

    #[test]
    fn unity_matches_c131_after_jitter_stalls_and_excess_debt() {
        let mut clock = Clock::default();
        let mut accumulator = 0.;
        let mut dropped = 0.;
        for seconds in [
            0.,
            0.006,
            0.012,
            0.05,
            0.099,
            0.25,
            0.003,
            0.251,
            SIMULATION_DT,
        ]
        .repeat(70)
        {
            let mut steps = 0;
            if seconds > 0.25 {
                dropped += seconds + accumulator;
                accumulator = 0.;
            } else {
                let used = seconds.min(0.1);
                dropped += seconds - used;
                accumulator += used;
                while accumulator >= SIMULATION_DT && steps < MAX_SUBSTEPS {
                    accumulator -= SIMULATION_DT;
                    steps += 1;
                }
                if accumulator >= SIMULATION_DT {
                    let kept = accumulator % SIMULATION_DT;
                    dropped += accumulator - kept;
                    accumulator = kept;
                }
            }
            assert_eq!(clock.advance(seconds), steps);
            assert_eq!(clock.dropped(), dropped);
        }
    }

    #[test]
    fn governor_limits_work_and_recovers_without_repaying_a_stall() {
        let mut clock = Clock::default();
        clock.set_speed(MAX_SPEED, Tier::XL);
        for _ in 0..180 {
            assert!(clock.advance(1. / 30.) <= FAST_BUDGET);
        }
        assert_eq!(clock.budget(), 1);
        assert!(clock.achieved.unwrap() < 0.51);
        assert_eq!(clock.advance(10.), 0);
        assert_eq!(clock.advance(SIMULATION_DT), 1);
        for _ in 0..300 {
            clock.advance(SIMULATION_DT);
        }
        assert_eq!(clock.budget(), FAST_BUDGET);
        assert_eq!(clock.advance(SIMULATION_DT), 4);
        assert!((clock.achieved.unwrap() - 4.).abs() < 1e-8);
    }

    #[test]
    fn pause_preserves_fraction_scene_restart_discards_it() {
        let mut clock = Clock::default();
        clock.set_speed(0.5, Tier::S);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        clock.suspend();
        assert_eq!(clock.advance(0.), 0);
        assert_eq!(clock.advance(SIMULATION_DT), 1);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        clock.restart(Tier::XL);
        assert_eq!(clock.speed(), 0.5);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        clock.set_speed(f64::NAN, Tier::XL);
        assert_eq!(clock.speed(), 0.5);
        clock.set_speed(0., Tier::XL);
        assert_eq!(clock.speed(), MIN_SPEED);
        clock.set_speed(8., Tier::XL);
        assert_eq!(clock.speed(), MAX_SPEED);
        assert_eq!(clock.advance(f64::INFINITY), 0);
    }
}

#[cfg(test)]
mod metal;
