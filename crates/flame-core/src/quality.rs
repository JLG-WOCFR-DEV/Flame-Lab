//! Frame-interval governor mirrored from src/core/quality.ts.
use crate::grid::Tier;
use serde::Deserialize;
use std::collections::VecDeque;

const WINDOW_MS: f64 = 500.;
const SLOW_MS: f64 = 1000. / 55.;
const FAST_MS: f64 = 1000. / 59.;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub ray_steps: u32,
    pub render_scale: f64,
    pub pressure_cycles: u32,
    pub max_substeps: u32,
    pub detail_octaves: u8,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounds {
    pub min_ray_steps: u32,
    pub min_render_scale: f64,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Policy {
    slow_ms: f64,
    drop_ms: f64,
    recover_ms: f64,
    min_detail_octaves: u8,
}

impl Policy {
    pub const DEFAULT: Self = Self {
        slow_ms: SLOW_MS,
        drop_ms: 2000.,
        recover_ms: 2000.,
        min_detail_octaves: 1,
    };
    pub const BRASIER: Self = Self {
        slow_ms: 1000. / 58.5,
        drop_ms: 500.,
        recover_ms: 10000.,
        min_detail_octaves: 0,
    };
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Lower,
    Raise,
    Probe,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Decision {
    pub direction: Direction,
    pub settings: Settings,
    pub suggested_tier: Option<Tier>,
    /// Native profile applied through the C142a table, when it changed.
    pub profile: Option<&'static str>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Governor {
    #[serde(flatten)]
    pub settings: Settings,
    ceiling: Settings,
    bounds: Bounds,
    tier: Tier,
    suggested_tier: Option<Tier>,
    elapsed_ms: f64,
    last_change_ms: Option<f64>,
    trend: i8,
    trend_ms: f64,
    samples: VecDeque<f64>,
    last_direction: i8,
    stable: Option<Settings>,
    failed: Option<Settings>,
    retry_at_ms: Option<f64>,
    retry_hold_ms: f64,
    octave_failures: u32,
    last_drop_ms: f64,
}

impl Governor {
    pub fn new(tier: Tier, settings: Settings, bounds: Bounds) -> Self {
        Self {
            settings,
            ceiling: settings,
            bounds,
            tier,
            suggested_tier: None,
            elapsed_ms: 0.,
            last_change_ms: None,
            trend: 0,
            trend_ms: 0.,
            samples: VecDeque::new(),
            last_direction: 0,
            stable: None,
            failed: None,
            retry_at_ms: None,
            retry_hold_ms: 0.,
            octave_failures: 0,
            last_drop_ms: 0.,
        }
    }

    pub fn reset_timing(&mut self) {
        self.samples.clear();
        self.trend = 0;
        self.trend_ms = 0.;
    }

    pub fn rearm_retries(&mut self) {
        self.octave_failures = 0;
    }

    pub fn set_octave_ceiling(&mut self, octaves: u8) {
        let octaves = octaves.min(2);
        self.settings.detail_octaves = octaves;
        self.ceiling.detail_octaves = octaves;
        self.clear_retry();
        self.rearm_retries();
    }

    fn clear_retry(&mut self) {
        self.stable = None;
        self.failed = None;
        self.retry_at_ms = None;
        self.retry_hold_ms = 0.;
    }

    fn adjusted(&self, trend: i8, policy: Policy) -> Settings {
        let mut q = self.settings;
        let ceiling = self.ceiling;
        let bounds = self.bounds;
        if trend < 0 {
            if q.max_substeps > 1 {
                q.max_substeps = 1;
            } else if q.pressure_cycles > 1 {
                q.pressure_cycles = 1;
            } else if q.detail_octaves > 1 {
                q.detail_octaves = 1;
            } else if q.render_scale > bounds.min_render_scale {
                let mean = self.samples.iter().sum::<f64>() / self.samples.len() as f64;
                let drop = if mean > SLOW_MS {
                    let proportional = q.render_scale * (1. - ((1000. / 60.) / mean).sqrt());
                    ((proportional * 20.).round() / 20.).clamp(0.1, 0.3)
                } else {
                    0.1
                };
                q.render_scale =
                    (((q.render_scale - drop) * 100.).round() / 100.).max(bounds.min_render_scale);
            } else if q.ray_steps > bounds.min_ray_steps {
                q.ray_steps = (q.ray_steps - 16).max(bounds.min_ray_steps);
            } else if policy.min_detail_octaves == 0 && q.detail_octaves == 1 {
                q.detail_octaves = 0;
            }
        } else if q.detail_octaves == 0 && ceiling.detail_octaves > 0 {
            q.detail_octaves = 1;
        } else if q.ray_steps < ceiling.ray_steps {
            q.ray_steps = (q.ray_steps + 16).min(ceiling.ray_steps);
        } else if q.render_scale < ceiling.render_scale {
            q.render_scale =
                (((q.render_scale + 0.1) * 100.).round() / 100.).min(ceiling.render_scale);
        } else if q.detail_octaves < ceiling.detail_octaves && self.octave_retry_allowed() {
            q.detail_octaves = ceiling.detail_octaves;
        } else if q.pressure_cycles < ceiling.pressure_cycles {
            q.pressure_cycles = ceiling.pressure_cycles;
        } else {
            q.max_substeps = ceiling.max_substeps;
        }
        q
    }

    fn octave_retry_allowed(&self) -> bool {
        self.octave_failures < 3
            || self.elapsed_ms - self.last_drop_ms
                >= 60000. * f64::from(1 << (self.octave_failures - 3).min(4))
    }

    /// Consume one presentation or CPU frame interval, in milliseconds.
    /// No decision means hold the current settings.
    pub fn advance(&mut self, interval: f64, policy: Policy) -> Option<Decision> {
        if !interval.is_finite() || interval <= 0. || interval > 250. {
            self.reset_timing();
            return None;
        }
        if self.samples.len() == 512 {
            self.samples.pop_front();
        }
        self.samples.push_back(interval);
        let mut span = self.samples.iter().sum::<f64>();
        while self.samples.len() > 1 && span - self.samples[0] >= WINDOW_MS {
            span -= self.samples.pop_front().unwrap();
        }
        let mean = span / self.samples.len() as f64;
        let trend = if span < WINDOW_MS {
            0
        } else if mean > policy.slow_ms {
            -1
        } else if mean < FAST_MS {
            1
        } else {
            0
        };
        self.trend_ms = match trend {
            0 => 0.,
            _ if trend == self.trend => self.trend_ms + interval,
            _ => interval,
        };
        self.trend = trend;
        self.elapsed_ms += interval;
        let since_change = self.elapsed_ms - self.last_change_ms.unwrap_or(f64::NEG_INFINITY);
        let hold = if trend < 0 {
            policy.drop_ms
        } else {
            policy.recover_ms
        };
        if trend == 0 || self.trend_ms < hold || since_change < 1000. {
            return None;
        }

        let revert = trend < 0 && self.last_direction == 1 && since_change <= 4000.;
        let stable = self.stable.filter(|_| revert);
        let q = stable.unwrap_or_else(|| self.adjusted(trend, policy));
        if trend > 0
            && self.failed == Some(q)
            && self.retry_at_ms.is_some_and(|at| self.elapsed_ms < at)
        {
            return None;
        }
        let floor = |q: Settings| {
            q.ray_steps == self.bounds.min_ray_steps
                && q.render_scale == self.bounds.min_render_scale
                && q.pressure_cycles == 1
                && q.max_substeps == 1
                && q.detail_octaves <= policy.min_detail_octaves
        };
        let suggested_tier = if trend < 0 && floor(q) && floor(self.settings) {
            match self.tier {
                Tier::S => None,
                Tier::M => Some(Tier::S),
                Tier::L => Some(Tier::M),
                Tier::XL => Some(Tier::L),
            }
        } else {
            None
        };
        if q == self.settings && suggested_tier == self.suggested_tier {
            return None;
        }
        let probe = trend > 0
            && (self.failed == Some(q)
                || (self.octave_failures >= 3 && q.detail_octaves > self.settings.detail_octaves));
        if self.last_direction == 1
            && self.settings.detail_octaves == 2
            && self.stable.is_some_and(|q| q.detail_octaves == 1)
        {
            self.octave_failures = if stable.is_some() {
                self.octave_failures + 1
            } else {
                0
            };
        }
        if trend > 0 {
            self.stable = Some(self.settings);
        } else if stable.is_some() {
            self.retry_hold_ms = (self.retry_hold_ms * 2.).clamp(4000., 16000.);
            self.retry_at_ms = Some(self.elapsed_ms + self.retry_hold_ms);
            self.stable = None;
            self.failed = Some(self.settings);
        } else {
            self.clear_retry();
        }
        if trend < 0 {
            self.last_drop_ms = self.elapsed_ms;
        }
        self.settings = q;
        self.suggested_tier = suggested_tier;
        self.last_change_ms = Some(self.elapsed_ms);
        self.last_direction = trend;
        self.reset_timing();
        Some(Decision {
            direction: if trend < 0 {
                Direction::Lower
            } else if probe {
                Direction::Probe
            } else {
                Direction::Raise
            },
            settings: q,
            suggested_tier,
            profile: None,
        })
    }
}
