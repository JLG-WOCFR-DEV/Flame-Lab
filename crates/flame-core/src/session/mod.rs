//! Commands indexed by the caller's simulation clock. Playback owns no engine.
// CPU mirror of the subjective camera and carried emission in tools.ts.
mod corridor {
    use super::Command;
    use crate::{
        cpu::brushes::distance,
        grid::Grid,
        recipe::{Brush, Kind, Shape, Solid},
        render::camera::{CameraPose, V3, cross, dot, normalize, sub},
    };
    use serde::Deserialize;

    #[derive(Clone, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub(crate) struct Settings {
        first_person: Walking,
        carried: Carried,
    }

    #[derive(Clone, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Walking {
        radius: f64,
        walk_speed: f64,
        turn_rate: f64,
        look_yaw: f64,
        look_pitch: f64,
    }

    #[derive(Clone, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Carried {
        nozzle: V3,
        convergence: f64,
        jet_length: f64,
        jet_radius: f64,
        jet_softness: f64,
        speed: f64,
        velocity_response: f64,
        fuel_rate: f64,
        flicker: f64,
        ramp: f64,
        release: f64,
        tank_seconds: f64,
        refill_seconds: f64,
        resume: f64,
        pilot_radius: f64,
        pilot_softness: f64,
        pilot_heat: f64,
        max_sweep: f64,
        light_reach: f64,
        light_margin: f64,
        clearance: f64,
    }

    #[derive(Clone)]
    pub struct CorridorSession {
        settings: Settings,
        solids: Vec<Solid>,
        grid: Grid,
        eye: V3,
        fov: f64,
        tank: f64,
        level: f64,
        dry: bool,
        previous: Option<V3>,
        studio_angles: Option<[f64; 2]>,
        pub light_position: V3,
    }

    fn offset(point: V3, direction: V3, length: f64) -> V3 {
        std::array::from_fn(|i| point[i] + direction[i] * length)
    }

    impl Settings {
        pub(super) fn nozzle_pose(&self, eye: V3, [forward, right, up]: [V3; 3]) -> (V3, V3) {
            let [r, u, f] = self.carried.nozzle;
            let nozzle =
                std::array::from_fn(|i| eye[i] + r * right[i] + u * up[i] + f * forward[i]);
            (
                nozzle,
                normalize(sub(offset(eye, forward, self.carried.convergence), nozzle)),
            )
        }
    }

    pub fn corridor_nozzle_matrix(camera: &crate::render::Camera) -> crate::scene::Mat4 {
        let (position, aim) = crate::scene::catalogue::catalogue()
            .corridor
            .session
            .nozzle_pose(camera.pose.position, camera.basis());
        let right = normalize(cross([0., 1., 0.], aim));
        let up = cross(aim, right);
        let mut world =
            [right, up, aim, position].map(|v| [v[0] as f32, v[1] as f32, v[2] as f32, 0.]);
        world[3][3] = 1.;
        world
    }

    impl CorridorSession {
        pub fn new(grid: Grid) -> Result<Self, String> {
            let recipe = crate::recipe::native("couloir")?;
            Self::with_recipe(grid, &recipe)
        }

        pub(crate) fn with_recipe(
            grid: Grid,
            recipe: &crate::recipe::Recipe,
        ) -> Result<Self, String> {
            if recipe.id != "couloir" {
                return Err("Recette Couloir requise".into());
            }
            let camera: CameraPose =
                serde_json::from_value(recipe.camera.clone()).map_err(|error| error.to_string())?;
            let settings = crate::scene::catalogue::catalogue()
                .corridor
                .session
                .clone();
            Ok(Self {
                settings,
                solids: recipe.solids.clone(),
                grid,
                eye: camera.position,
                fov: camera.fov,
                tank: 1.,
                level: 0.,
                dry: false,
                previous: None,
                studio_angles: None,
                light_position: camera.position,
            })
        }

        fn clearance(&self, point: V3) -> f64 {
            let low = self.grid.origin();
            let bounds = (0..3)
                .map(|i| {
                    let from_low = point[i] - low[i];
                    from_low.min(self.grid.world_size[i] - from_low)
                })
                .fold(f64::INFINITY, f64::min);
            self.solids.iter().fold(bounds, |clearance, solid| {
                clearance.min(distance(solid.shape, solid.a, solid.b, solid.radius, point))
            })
        }

        fn eye_clearance(&self, eye: V3) -> f64 {
            [0., 0.55, 1.1]
                .into_iter()
                .map(|drop| {
                    self.clearance([
                        eye[0],
                        (eye[1] - drop).max(self.settings.first_person.radius),
                        eye[2],
                    ])
                })
                .fold(f64::INFINITY, f64::min)
        }

        fn try_move(&mut self, dx: f64, dz: f64) -> bool {
            let next = [self.eye[0] + dx, self.eye[1], self.eye[2] + dz];
            let clearance = self.eye_clearance(next);
            if clearance < self.settings.first_person.radius
                && clearance <= self.eye_clearance(self.eye)
            {
                return false;
            }
            self.eye = next;
            true
        }

        fn walk(&mut self, dt: f64, direction: [f64; 2]) {
            let [dx, dz] =
                direction.map(|axis| axis * (dt * self.settings.first_person.walk_speed));
            let steps = (dx.hypot(dz) / (self.settings.first_person.radius / 4.))
                .ceil()
                .min(64.) as u32;
            for _ in 0..steps {
                let (dx, dz) = (dx / f64::from(steps), dz / f64::from(steps));
                if !self.try_move(dx, dz) && !self.try_move(dx, 0.) {
                    self.try_move(0., dz);
                }
            }
        }

        pub fn reset_studio_view(&mut self) {
            self.studio_angles = None;
        }

        /// Apply the studio's wall-time walk and pointer offset before sampling the tool.
        pub fn steer_studio(
            &mut self,
            pose: &CameraPose,
            look: [f64; 2],
            [advance, turn, tilt]: V3,
            dt: f64,
        ) -> Result<CameraPose, String> {
            pose.validate()?;
            if dt < 0.
                || [dt, advance, turn, tilt, look[0], look[1]]
                    .iter()
                    .any(|value| !value.is_finite())
            {
                return Err("Entrée de vue subjective invalide".into());
            }
            let [x, y, z] = sub(pose.target, pose.position);
            let [heading, inclination] = self
                .studio_angles
                .get_or_insert_with(|| [z.atan2(x), y.atan2(x.hypot(z))]);
            let settings = &self.settings.first_person;
            let clamp_pitch = |pitch: f64| pitch.clamp(-settings.look_pitch, settings.look_pitch);
            *heading += turn * settings.turn_rate * dt;
            *inclination = clamp_pitch(*inclination + tilt * settings.turn_rate * 0.5 * dt);
            let yaw = *heading + look[0].clamp(-1., 1.) * settings.look_yaw;
            let pitch = clamp_pitch(*inclination + look[1].clamp(-1., 1.) * settings.look_pitch);
            let (sy, cy) = yaw.sin_cos();
            let (sp, cp) = pitch.sin_cos();
            self.eye = pose.position;
            self.walk(dt, [advance * cy, advance * sy]);
            Ok(CameraPose {
                position: self.eye,
                target: offset(self.eye, [cp * cy, sp, cp * sy], 1.),
                fov: pose.fov,
            })
        }

        /// Sample the carried tool at the studio camera without changing its pose.
        pub fn sample_tool(
            &mut self,
            pose: &CameraPose,
            dt: f64,
            trigger: bool,
            pilot: bool,
        ) -> Result<Vec<Brush>, String> {
            pose.validate()?;
            self.eye = pose.position;
            let [x, y, z] = sub(pose.target, pose.position);
            let [_, Command::Brushes { brushes }] =
                self.tick(dt, z.atan2(x), y.atan2(x.hypot(z)), [0.; 2], trigger, pilot)?
            else {
                unreachable!("commandes Couloir")
            };
            Ok(brushes)
        }
        /// The caller supplies absolute view angles and a world-space walking direction.
        pub fn tick(
            &mut self,
            dt: f64,
            yaw: f64,
            pitch: f64,
            walk: [f64; 2],
            trigger: bool,
            pilot_on: bool,
        ) -> Result<[Command; 2], String> {
            if dt <= 0.
                || [dt, yaw, pitch, walk[0], walk[1]]
                    .iter()
                    .any(|v| !v.is_finite())
            {
                return Err("Entrée de vue subjective invalide".into());
            }
            self.walk(dt, walk);

            let (sy, cy) = yaw.sin_cos();
            let (sp, cp) = pitch.sin_cos();
            let forward = [cp * cy, sp, cp * sy];
            let right = [-sy, 0., cy];
            let up = cross(right, forward);
            let p = &self.settings.carried;
            let (nozzle, aim) = self.settings.nozzle_pose(self.eye, [forward, right, up]);
            let blocked = self.clearance(nozzle) < p.clearance;
            let target = f64::from(trigger && !self.dry && !blocked);
            let rising = target > self.level;
            let duration = if rising { p.ramp } else { p.release };
            let moving_time = dt.min((target - self.level).abs() * duration);
            let end = if rising {
                (self.level + dt / duration).min(1.)
            } else {
                (self.level - dt / duration).max(target)
            };
            let gain = if blocked {
                0.
            } else {
                ((self.level + end) * 0.5 * moving_time + target * (dt - moving_time)) / dt
            };
            self.level = if blocked { 0. } else { end };
            if gain > 0. {
                self.tank = (self.tank - gain * dt / p.tank_seconds).max(0.);
                self.dry |= self.tank == 0.;
            } else if !trigger {
                self.tank = (self.tank + dt / p.refill_seconds).min(1.);
                self.dry &= self.tank < p.resume;
            }

            let mut brushes = Vec::new();
            if pilot_on && !blocked {
                brushes.push(Brush {
                    id: "porte-veilleuse".into(),
                    kind: Kind::Heat,
                    shape: Shape::Sphere,
                    enabled: true,
                    a: nozzle,
                    b: [0.; 3],
                    radius: p.pilot_radius,
                    softness: p.pilot_softness,
                    direction: [0., 1., 0.],
                    speed: 0.,
                    velocity_response: 0.,
                    fuel_rate: 0.,
                    heat: p.pilot_heat,
                    strength: 0.,
                    flicker: 0.,
                });
            }
            if gain > 0. {
                let previous = self.previous.filter(|&point| {
                    let delta = sub(point, nozzle);
                    dot(delta, delta).sqrt() <= p.max_sweep
                });
                brushes.push(Brush {
                    id: "porte-jet".into(),
                    kind: Kind::Fuel,
                    shape: Shape::Capsule,
                    enabled: true,
                    a: previous.unwrap_or(nozzle),
                    b: offset(nozzle, aim, p.jet_length),
                    radius: p.jet_radius,
                    softness: p.jet_softness,
                    direction: aim,
                    speed: p.speed,
                    velocity_response: p.velocity_response * gain,
                    fuel_rate: p.fuel_rate * gain,
                    heat: 0.,
                    strength: 0.,
                    flicker: p.flicker,
                });
            }
            let mut reach = p.light_reach;
            let mut sample = 0.1;
            while sample <= p.light_reach + 1e-9 {
                if self.clearance(offset(nozzle, aim, sample)) < p.light_margin {
                    reach = (sample - p.light_margin).max(0.);
                    break;
                }
                sample += 0.1;
            }
            self.light_position = offset(nozzle, aim, reach);
            self.previous = Some(nozzle);

            Ok([
                Command::Camera {
                    pose: CameraPose {
                        position: self.eye,
                        target: offset(self.eye, forward, 1.),
                        fov: self.fov,
                    },
                },
                Command::Brushes { brushes },
            ])
        }
    }
}
pub(crate) use corridor::Settings as CorridorSettings;
mod score;
mod spells;
pub use corridor::{CorridorSession, corridor_nozzle_matrix};
pub use spells::{SpellAim, SpellBook, SpellId, SpellSpace};

pub use score::Score;

use crate::{grid::Tier, recipe, sim::Core};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// CPU data for studio controls and scene picking, available on both native profiles.
pub trait StudioView {
    fn studio_camera(&self) -> Option<&crate::render::Camera>;
    fn studio_bed(&self) -> Option<&recipe::Brush>;
    fn studio_brush_room(&self) -> usize;
    fn studio_paddle_hit(&self, ray: [f64; 3], include_handle: bool) -> Option<[f64; 3]>;
    fn studio_paddle_pose(&self) -> Option<([f64; 3], f64)>;
    fn bound_studio_paddle(&self, center: [f64; 3], angle: f64) -> Option<([f64; 3], f64)>;
    fn studio_paddle_at(&self, center: [f64; 3], angle: f64) -> bool;
    fn effective_studio_wind(&self) -> Option<[f64; 3]>;
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Command {
    Brushes {
        brushes: Vec<recipe::Brush>,
    },
    SourcePalette {
        id: String,
        palette: crate::species::Palette,
    },
    CastSpell {
        id: SpellId,
        aim: SpellAim,
    },
    ShowBrushes {
        brushes: Vec<recipe::Brush>,
    },
    Camera {
        pose: crate::render::CameraPose,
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
    #[cfg(not(target_arch = "wasm32"))]
    StudioBrushes {
        brushes: Vec<recipe::Brush>,
    },
    #[cfg(not(target_arch = "wasm32"))]
    Wind {
        document: Value,
    },
    /// Effective wind for the current simulated step. None releases the override.
    #[cfg(not(target_arch = "wasm32"))]
    PlaybackWind {
        wind: Option<[f64; 3]>,
    },
    #[cfg(not(target_arch = "wasm32"))]
    PlacePaddle {
        bar: bool,
        center: [f64; 3],
        angle: f64,
    },
    #[cfg(not(target_arch = "wasm32"))]
    MovePaddle {
        center: [f64; 3],
        angle: f64,
    },
    #[cfg(not(target_arch = "wasm32"))]
    RemovePaddle,
    /// A recipe slot may carry the full authored scene rather than defaults.
    #[cfg(not(target_arch = "wasm32"))]
    RecipeDocument {
        document: Value,
        profile: String,
    },
    #[cfg(not(target_arch = "wasm32"))]
    Profile {
        id: String,
    },
    #[cfg(not(target_arch = "wasm32"))]
    Grid {
        document: Value,
        profile: String,
    },
    #[cfg(not(target_arch = "wasm32"))]
    Decor {
        id: String,
        document: Value,
        profile: String,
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

#[derive(Clone)]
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

fn studio_decor(id: &str) -> Result<&'static crate::scene::StudioDecor, String> {
    crate::scene::studio_decors()
        .iter()
        .find(|decor| decor.id == id)
        .ok_or_else(|| format!("Décor inconnu : {id}"))
}

impl Core {
    /// Apply commands in order, returning the first error. Earlier commands
    /// in the batch have already taken effect.
    pub fn apply_commands(&mut self, commands: &[Command]) -> Result<(), String> {
        for command in commands {
            match command {
                Command::SourcePalette { id, palette } => {
                    self.volumetric_mut()?.set_source_palette(id, *palette)?
                }
                Command::Brushes { brushes } => self.set_tool_brushes(brushes)?,
                Command::CastSpell { id, aim } => {
                    self.volumetric_mut()?.cast_spell(*id, *aim)?;
                }
                Command::ShowBrushes { brushes } => self.set_show_brushes(brushes)?,
                Command::Camera { pose } => self.set_camera_pose(pose.clone())?,
                Command::Water { point } => self.water_at(*point)?,
                Command::Bellows { point, forward } => self.blow_at(*point, *forward)?,
                Command::Simulation { patch } => self.set_simulation_params(patch)?,
                Command::Render { patch } => self.set_render_params(patch)?,
                Command::Recipe { id, tier } => {
                    recipe::native(id)?;
                    self.reconfigure(id, *tier)?;
                }
                Command::StudioBrushes { brushes } => self.set_studio_brushes(brushes)?,
                Command::Wind { document } => {
                    let document = crate::document::parse(&document.to_string())
                        .map_err(|error| error.to_string())?;
                    self.set_studio_wind(&document)?;
                }
                Command::PlaybackWind { wind } => self.set_playback_wind(*wind)?,
                Command::PlacePaddle { bar, center, angle } => {
                    let shape = if *bar {
                        crate::bar::PaddleShape::Bar
                    } else {
                        crate::bar::PaddleShape::Paddle
                    };
                    self.place_paddle(shape, *center, *angle)?;
                }
                Command::MovePaddle { center, angle } => self.move_paddle(*center, *angle)?,
                Command::RemovePaddle => self.remove_paddle()?,
                Command::Profile { id } => {
                    let _ = self.set_render_profile_with_grid(id, false)?;
                }
                Command::RecipeDocument { document, profile } => {
                    let document = crate::document::parse(&document.to_string())
                        .map_err(|error| error.to_string())?;
                    self.apply_document(&document, None, profile)?;
                }
                Command::Grid { document, profile } => {
                    let document = crate::document::parse(&document.to_string())
                        .map_err(|error| error.to_string())?;
                    self.apply_document_grid(&document, profile)?;
                }
                Command::Decor {
                    id,
                    document,
                    profile,
                } => {
                    let decor = studio_decor(id)?;
                    let document = crate::document::parse(&document.to_string())
                        .map_err(|error| error.to_string())?;
                    self.apply_document(&document, Some(decor), profile)?;
                }
            }
        }
        Ok(())
    }
}
