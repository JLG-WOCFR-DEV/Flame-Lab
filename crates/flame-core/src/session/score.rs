use crate::recipe::{Brush, Kind, Shape};
use serde::Deserialize;
use std::f64::consts::{PI, TAU};

#[derive(Clone, Deserialize)]
struct ScoreData {
    version: u32,
    bpm: f64,
    beats: f64,
    lead: Option<bool>,
    tableaux: Vec<Tableau>,
    cues: Vec<Cue>,
}

#[derive(Clone, Deserialize)]
struct Tableau {
    id: String,
    beat: f64,
}

#[derive(Clone, Deserialize)]
struct Lead {
    rise: Option<f64>,
    fall: Option<f64>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cue {
    voice: String,
    beat: f64,
    beats: f64,
    attack: Option<f64>,
    release: Option<f64>,
    lead: Option<Lead>,
    at: [f64; 3],
    softness: f64,
    radius: Option<f64>,
    fuel_rate: Option<f64>,
    heat: Option<f64>,
    speed: Option<f64>,
    velocity_response: Option<f64>,
    flicker: Option<f64>,
    #[serde(flatten)]
    effect: Effect,
}

#[derive(Clone, Deserialize)]
#[serde(
    tag = "effect",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum Effect {
    Flame,
    Gust {
        direction: [f64; 3],
        strength: f64,
    },
    Cut {
        half_extents: [f64; 3],
        strength: f64,
    },
    Bolas {
        plane: Plane,
        reach: f64,
        turns: f64,
        turns_end: Option<f64>,
        phase: Option<f64>,
        follow: Option<f64>,
        swept: Option<bool>,
    },
    Lance {
        direction: [f64; 3],
        length: f64,
        sweep: Option<f64>,
        sweep_beats: Option<f64>,
        sweep_phase: Option<f64>,
    },
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Plane {
    Xy,
    Xz,
    Yz,
}

#[derive(Clone)]
struct CompiledCue {
    cue: Cue,
    start: u64,
    hold_end: u64,
    stop: u64,
    attack: u64,
}

#[derive(Clone)]
pub struct Score {
    beat: f64,
    tableaux: Vec<Tableau>,
    cues: Vec<CompiledCue>,
    total: u64,
}

const DT: f64 = crate::sim::SIMULATION_DT;

impl Score {
    pub fn festival() -> Result<Self, String> {
        Self::compile(include_str!("../../assets/festival-score.json"))
    }

    // The bundled data is geometrically validated by the TS export.
    fn compile(source: &str) -> Result<Self, String> {
        let data: ScoreData = serde_json::from_str(source).map_err(|error| error.to_string())?;
        if data.version != 1 || !(40. ..=200.).contains(&data.bpm) {
            return Err("Version ou tempo de partition invalide".into());
        }
        let beat = 60. / data.bpm;
        let steps = |seconds: f64| (seconds / DT).round() as i64;
        let total = steps(data.beats * beat);
        let mut cues = Vec::new();
        for cue in data.cues {
            let (mut rise, mut fall) = match cue.effect {
                Effect::Flame => (0.235, 0.175),
                Effect::Gust { .. } => (0., 0.),
                Effect::Cut { .. } => (0.048, 0.),
                Effect::Bolas { .. } => (318. / 1000., 0.249),
                Effect::Lance { .. } => (0.149, 0.119),
            };
            if data.lead == Some(false) {
                (rise, fall) = (0., 0.);
            } else if let Some(lead) = &cue.lead {
                rise = lead.rise.unwrap_or(rise);
                fall = lead.fall.unwrap_or(fall);
            }
            let start = steps(cue.beat * beat) - steps(rise);
            let hold_end = (start + 1).max(steps((cue.beat + cue.beats) * beat) - steps(fall));
            let stop = hold_end + steps(cue.release.unwrap_or(0.16));
            if start < 0 || stop > total {
                return Err(format!("Voix hors partition : {}", cue.voice));
            }
            let attack = steps(cue.attack.unwrap_or(0.08)) as u64;
            cues.push(CompiledCue {
                cue,
                start: start as u64,
                hold_end: hold_end as u64,
                stop: stop as u64,
                attack,
            });
        }
        Ok(Self {
            beat,
            tableaux: data.tableaux,
            cues,
            total: total as u64,
        })
    }

    pub fn total_steps(&self) -> u64 {
        self.total
    }

    pub fn tableau(&self, step: u64) -> Option<&str> {
        let beat = step as f64 / (self.beat / DT);
        self.tableaux
            .iter()
            .rev()
            .find(|tableau| tableau.beat <= beat)
            .map(|tableau| tableau.id.as_str())
    }

    pub fn sample(&self, step: u64) -> Vec<Brush> {
        let mut brushes = Vec::new();
        for cue in &self.cues {
            if (cue.start..cue.stop).contains(&step) {
                cue.sample(step, self.beat, &mut brushes);
            }
        }
        brushes
    }
}

impl CompiledCue {
    fn sample(&self, step: u64, beat: f64, out: &mut Vec<Brush>) {
        let cue = &self.cue;
        let rise = if self.attack == 0 {
            1.
        } else {
            (step + 1 - self.start) as f64 / self.attack as f64
        };
        let fall = if step < self.hold_end {
            1.
        } else {
            (self.stop - step) as f64 / (self.stop - self.hold_end) as f64
        };
        let gain = rise.min(fall);
        let seconds = (step - self.start) as f64 * DT;
        let mut brush = Brush {
            id: cue.voice.clone(),
            enabled: true,
            kind: Kind::Fuel,
            shape: Shape::Sphere,
            a: cue.at,
            b: [0.; 3],
            direction: [0., 1., 0.],
            radius: cue.radius.unwrap_or(0.),
            softness: cue.softness,
            fuel_rate: cue.fuel_rate.unwrap_or(0.) * gain,
            heat: cue.heat.unwrap_or(0.) * gain,
            strength: 0.,
            speed: cue.speed.unwrap_or(0.),
            velocity_response: cue.velocity_response.unwrap_or(0.),
            flicker: cue.flicker.unwrap_or(0.),
        };
        match &cue.effect {
            Effect::Flame => {}
            Effect::Gust {
                direction,
                strength,
            } => {
                brush.kind = Kind::Force;
                brush.direction = *direction;
                brush.strength = strength * gain;
            }
            Effect::Cut {
                half_extents,
                strength,
            } => {
                brush.kind = Kind::Quench;
                brush.shape = Shape::Box;
                brush.b = *half_extents;
                brush.strength = strength * gain;
            }
            Effect::Lance {
                direction: [x, y, z],
                length,
                sweep,
                sweep_beats,
                sweep_phase,
            } => {
                let angle = sweep.unwrap_or(0.) * PI / 180.
                    * (TAU
                        * (sweep_phase.unwrap_or(0.)
                            + seconds / (sweep_beats.unwrap_or(1.) * beat)))
                        .sin();
                let (s, c) = angle.sin_cos();
                let norm = (x * x + y * y + z * z).sqrt();
                brush.direction = [(c * x - s * y) / norm, (s * x + c * y) / norm, z / norm];
                brush.shape = Shape::Capsule;
                brush.b = std::array::from_fn(|axis| cue.at[axis] + length * brush.direction[axis]);
            }
            Effect::Bolas {
                plane,
                reach,
                turns,
                turns_end,
                phase,
                follow,
                swept,
            } => {
                let (u, v) = match plane {
                    Plane::Xy => (0, 1),
                    Plane::Xz => (0, 2),
                    Plane::Yz => (1, 2),
                };
                let hold = (self.hold_end - self.start) as f64 * DT;
                let end = turns_end.unwrap_or(*turns);
                let angle = |t: f64| {
                    TAU * if t <= hold {
                        phase.unwrap_or(0.) + turns * t + (end - turns) * t * t / (2. * hold)
                    } else {
                        phase.unwrap_or(0.) + (turns + end) * hold / 2. + end * (t - hold)
                    }
                };
                let spin = if seconds <= hold {
                    turns + (end - turns) * seconds / hold
                } else {
                    end
                };
                let swept = swept.unwrap_or(true);
                brush.shape = if swept { Shape::Capsule } else { Shape::Sphere };
                for (suffix, sign) in [("a", 1.), ("b", -1.)] {
                    let head = |at: f64| {
                        let (s, c) = angle(at).sin_cos();
                        let mut position = cue.at;
                        position[u] += c * reach * sign;
                        position[v] += s * reach * sign;
                        position
                    };
                    brush.id = format!("{}-{suffix}", cue.voice);
                    brush.a = head(if swept {
                        (seconds - DT).max(0.)
                    } else {
                        seconds
                    });
                    brush.b = head(seconds);
                    let (s, c) = angle(seconds).sin_cos();
                    let way = if spin < 0. { -sign } else { sign };
                    brush.direction = [0.; 3];
                    brush.direction[u] = way * -s;
                    brush.direction[v] = way * c;
                    brush.speed = follow.unwrap_or(0.) * (TAU * spin * reach).abs();
                    out.push(brush.clone());
                }
                return;
            }
        }
        out.push(brush);
    }
}
