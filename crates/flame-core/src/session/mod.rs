//! Commands indexed by the caller's simulation clock. Playback owns no engine.
mod score;
mod spells;
pub use spells::{SpellAim, SpellBook, SpellId, SpellSpace};

pub use score::Score;

use crate::{grid::Tier, recipe, sim::Core};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Command {
    Brushes {
        brushes: Vec<recipe::Brush>,
    },
    CastSpell {
        id: SpellId,
        aim: SpellAim,
    },
    ShowBrushes {
        brushes: Vec<recipe::Brush>,
    },
    Water {
        point: Option<[f64; 3]>,
    },
    Bellows {
        point: Option<[f64; 3]>,
        forward: [f64; 3],
    },
    Simulation {
        patch: Value,
    },
    Render {
        patch: Value,
    },
    Recipe {
        id: String,
        tier: Tier,
    },
}

#[derive(Debug, Deserialize, Serialize)]
pub struct TimedCommand {
    pub frame: u64,
    pub command: Command,
}

/// Authored commands on the caller's simulated clock. Equal timestamps keep
/// their authored order, so a recipe selection can precede its settings.
pub struct Timeline {
    commands: Vec<TimedCommand>,
}

impl Timeline {
    pub fn new(mut commands: Vec<TimedCommand>) -> Self {
        commands.sort_by_key(|timed| timed.frame);
        Self { commands }
    }

    pub fn at(&self, frame: u64) -> &[TimedCommand] {
        let start = self.commands.partition_point(|timed| timed.frame < frame);
        let end = self.commands.partition_point(|timed| timed.frame <= frame);
        &self.commands[start..end]
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Playback {
    Once,
    Loop,
}

pub struct Session {
    score: Score,
    step: u64,
    playback: Playback,
    paused: bool,
    ended: bool,
}

impl Session {
    pub fn new(score: Score, playback: Playback) -> Self {
        Self {
            score,
            playback,
            step: 0,
            paused: false,
            ended: false,
        }
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.paused = paused;
    }

    pub fn ended(&self) -> bool {
        self.ended
    }

    /// Call once per simulation tick. The stamp identifies the caller's tick.
    pub fn tick(&mut self, frame: u64) -> Option<TimedCommand> {
        if self.paused || self.ended {
            return None;
        }
        if self.step == self.score.total_steps() {
            if self.playback == Playback::Once {
                return self.cancel(frame);
            }
            self.step = 0;
        }
        let brushes = self.score.sample(self.step);
        self.step += 1;
        Some(TimedCommand {
            frame,
            command: Command::ShowBrushes { brushes },
        })
    }

    /// Release the score brushes immediately, even while paused.
    pub fn cancel(&mut self, frame: u64) -> Option<TimedCommand> {
        if self.ended {
            return None;
        }
        self.ended = true;
        Some(TimedCommand {
            frame,
            command: Command::ShowBrushes {
                brushes: Vec::new(),
            },
        })
    }
}

impl Core {
    /// Apply commands in order, returning the first error. Earlier commands
    /// in the batch have already taken effect.
    pub fn apply_commands(&mut self, commands: &[Command]) -> Result<(), String> {
        for command in commands {
            match command {
                Command::Brushes { brushes } => self.set_tool_brushes(brushes)?,
                Command::CastSpell { id, aim } => {
                    self.volumetric_mut()?.cast_spell(*id, *aim)?;
                }
                Command::ShowBrushes { brushes } => self.set_show_brushes(brushes)?,
                Command::Water { point } => self.water_at(*point)?,
                Command::Bellows { point, forward } => self.blow_at(*point, *forward)?,
                Command::Simulation { patch } => self.set_simulation_params(patch)?,
                Command::Render { patch } => self.set_render_params(patch)?,
                Command::Recipe { id, tier } => {
                    recipe::native(id)?;
                    self.reconfigure(id, *tier)?;
                }
            }
        }
        Ok(())
    }
}
