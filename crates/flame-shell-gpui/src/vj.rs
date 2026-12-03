//! C134 command mapping. Source timestamps and the simulation clock are independent.
use crate::input::Tool;
use flame_core::sim::SIMULATION_DT as DT;
use serde::Deserialize;

#[derive(Clone, Copy, Deserialize)]
pub(crate) struct Observation {
    pub at: f64,
    pub bass: f64,
    pub mid: f64,
    pub treble: f64,
}

#[derive(Clone, Default)]
pub(crate) struct Mapping {
    last_at: Option<f64>,
    bands: [f64; 3],
    stale: u64,
    cooldown: u64,
    hold: u64,
    wind: usize,
    tool: Option<Tool>,
}

fn energy([bass, mid, treble]: [f64; 3]) -> f64 {
    0.45 * bass + 0.35 * mid + 0.2 * treble
}

impl Mapping {
    pub(crate) fn sample(&mut self, observation: Option<Observation>) -> (usize, Option<Tool>) {
        self.cooldown = self.cooldown.saturating_sub(1);
        self.hold = self.hold.saturating_sub(1);
        if self.hold == 0 {
            self.tool = None;
        }
        if let Some(frame) = observation
            .filter(|frame| frame.at.is_finite() && self.last_at.is_none_or(|last| frame.at > last))
        {
            let bands = [frame.bass, frame.mid, frame.treble]
                .map(|v| if v.is_finite() { v.clamp(0., 1.) } else { 0. });
            let level = energy(bands);
            self.wind = if level >= 0.62 {
                3
            } else if level >= 0.36 {
                2
            } else if level >= 0.18 {
                1
            } else {
                0
            };
            let reference = if self.stale as f64 * DT >= 0.2 {
                [0.; 3]
            } else {
                self.bands
            };
            let rise = std::array::from_fn(|i| (bands[i] - reference[i]).max(0.));
            if self.cooldown == 0 {
                let attack = energy(rise);
                self.tool = if bands[0] >= 0.55 && bands[2] >= 0.58 && attack >= 0.32 {
                    Some(Tool::Explosion)
                } else if bands[0] >= 0.43 && rise[0] >= 0.16 {
                    Some(Tool::Lance)
                } else if attack >= 0.16 {
                    Some(Tool::Bellows)
                } else {
                    None
                };
                if let Some(tool) = self.tool {
                    self.hold = if tool == Tool::Explosion {
                        1
                    } else {
                        (0.2 / DT).ceil() as u64
                    };
                    self.cooldown = (self.hold + 1).max((0.3 / DT).ceil() as u64);
                }
            }
            self.stale = 0;
            self.last_at = Some(frame.at);
            self.bands = bands;
        } else {
            self.stale += 1;
            if self.stale as f64 * DT >= 0.2 {
                self.wind = 0;
            }
        }
        (self.wind, self.tool)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

    pub(crate) fn fixture() -> (usize, Vec<Observation>, serde_json::Value) {
        let data: serde_json::Value = serde_json::from_str(include_str!(
            "../../../scripts/fixtures/pyro-vj/attacks.json"
        ))
        .unwrap();
        (
            data["steps"].as_u64().unwrap() as usize,
            serde_json::from_value(data["frames"].clone()).unwrap(),
            data["changes"].clone(),
        )
    }

    #[test]
    fn c134_fixture_matches_dated_commands() {
        let (steps, frames, expected) = fixture();
        let mut mapping = Mapping::default();
        let mut changes = vec![];
        let mut previous = None;
        for step in 0..steps {
            let observation = frames
                .iter()
                .rev()
                .find(|frame| frame.at <= step as f64 * DT)
                .copied();
            let command = mapping.sample(observation);
            if previous != Some(command) {
                changes.push(
                    json!({"step": step, "wind": command.0, "tool": command.1.map(Tool::id)}),
                );
                previous = Some(command);
            }
        }
        assert_eq!(json!(changes), expected);
    }

    #[test]
    fn reused_and_invalid_observations_expire_without_retrigger() {
        let mut mapping = Mapping::default();
        let loud = Observation {
            at: 1.,
            bass: 1.,
            mid: 1.,
            treble: 1.,
        };
        assert_eq!(mapping.sample(Some(loud)), (3, Some(Tool::Explosion)));
        for _ in 0..11 {
            assert_eq!(mapping.sample(Some(loud)), (3, None));
        }
        assert_eq!(
            mapping.sample(Some(Observation {
                at: f64::NAN,
                ..loud
            })),
            (0, None)
        );
        assert_eq!(
            mapping.sample(Some(Observation { at: 0., ..loud })),
            (0, None)
        );
        assert_eq!(
            mapping.sample(Some(Observation {
                at: 2.,
                bass: f64::INFINITY,
                mid: -1.,
                treble: 0.
            })),
            (0, None)
        );
    }
}
