//! Pointer projection and fixed-step sampling of the TSL studio tools.
use flame_core::{
    document::SceneDocument,
    grid::Grid,
    recipe::{Brush, Kind, Shape},
    render::{
        Camera,
        camera::{V3, dot, normalize, sub},
    },
    session::{Command, CorridorSession, StudioView},
    sim::{Core, SIMULATION_DT},
};
use serde_json::{Value, json};
use std::collections::{HashSet, VecDeque};

// Keep the oldest 32 triggers if a presentation gap fills the queue.
const MAX_PENDING_SHOTS: usize = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Tool {
    Orbit,
    Lance,
    Bellows,
    Water,
    Spark,
    Explosion,
    Gas,
    Carried,
}

impl Tool {
    pub const ALL: [Self; 8] = [
        Self::Orbit,
        Self::Lance,
        Self::Bellows,
        Self::Water,
        Self::Spark,
        Self::Explosion,
        Self::Gas,
        Self::Carried,
    ];
    const CONTINUOUS: [Self; 4] = [Self::Lance, Self::Bellows, Self::Water, Self::Gas];

    pub fn id(self) -> &'static str {
        [
            "none",
            "lance",
            "souffle",
            "eau",
            "etincelle",
            "explosion",
            "gaz",
            "porte",
        ][self as usize]
    }

    pub fn label(self) -> &'static str {
        [
            "Orbite",
            "Lance-flammes",
            "Souffle",
            "Eau",
            "Étincelle",
            "Explosion",
            "Gaz",
            "Lance porté",
        ][self as usize]
    }

    pub fn available(self, document: &SceneDocument) -> bool {
        self != Self::Carried || document.preset() == "couloir"
    }

    pub fn selected(document: &SceneDocument) -> Self {
        Self::ALL
            .into_iter()
            .find(|tool| document.value()["selectedTool"] == tool.id() && tool.available(document))
            .unwrap_or(
                if document.value()["selectedTool"].is_null() && document.preset() == "couloir" {
                    Self::Carried
                } else {
                    Self::Orbit
                },
            )
    }

    pub fn shortcut(self) -> &'static str {
        ["1", "2", "3", "4", "5", "6", "7", "8"][self as usize]
    }

    pub fn supports_radius(self) -> bool {
        !matches!(self, Self::Orbit | Self::Carried)
    }

    pub fn radius(self, document: &SceneDocument) -> f64 {
        document.value()["toolRadii"][self.id()]
            .as_f64()
            .unwrap_or(1.)
    }

    fn duration(self) -> Option<f64> {
        match self {
            Self::Spark => Some(0.12),
            Self::Explosion => Some(0.3),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Metal {
    Paddle,
    Bar,
}

impl Metal {
    pub const ALL: [Self; 2] = [Self::Paddle, Self::Bar];

    pub fn id(self) -> &'static str {
        match self {
            Self::Paddle => "palette",
            Self::Bar => "barre",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Paddle => "Palette",
            Self::Bar => "Barre de forge",
        }
    }

    pub fn shortcut(self) -> &'static str {
        match self {
            Self::Paddle => "9",
            Self::Bar => "0",
        }
    }

    pub fn available(document: &SceneDocument, profile: &str) -> bool {
        document.preset() == "brasier" && profile != "basic"
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Piece {
    pub metal: Metal,
    pub target: V3,
    pub angle: f64,
}

impl Piece {
    pub fn equipped(document: &SceneDocument, profile: &str) -> Option<Self> {
        let doc = document.value();
        (Metal::available(document, profile)
            && (doc["selectedTool"] == "palette" || doc["paddleEquipped"] == true))
            .then(|| Self::saved(document))
    }

    pub fn saved(document: &SceneDocument) -> Self {
        let settings = &document.value()["paddleSettings"];
        let default =
            flame_core::bar::default_studio_center(document.tier()).expect("Brasier natif");
        Self {
            metal: if settings["shape"] == "barre" {
                Metal::Bar
            } else {
                Metal::Paddle
            },
            target: serde_json::from_value(settings["target"].clone()).unwrap_or(default),
            angle: settings["angle"].as_f64().unwrap_or(0.),
        }
    }

    pub fn place(self) -> Command {
        Command::PlacePaddle {
            bar: self.metal == Metal::Bar,
            center: self.target,
            angle: self.angle,
        }
    }

    fn move_to(self) -> Command {
        Command::MovePaddle {
            center: self.target,
            angle: self.angle,
        }
    }

    fn nudged(mut self, key: &str, height: f64) -> Option<Self> {
        let step = height * 0.025;
        match key {
            "left" => self.target[0] -= step,
            "right" => self.target[0] += step,
            "up" => self.target[1] += step,
            "down" => self.target[1] -= step,
            "pageup" => self.target[2] -= step,
            "pagedown" => self.target[2] += step,
            "q" => self.angle += 5_f64.to_radians(),
            "e" => self.angle -= 5_f64.to_radians(),
            _ => return None,
        }
        Some(self)
    }

    pub fn settings(self) -> Value {
        json!({"shape": self.metal.id(), "target": self.target, "angle": self.angle})
    }
}

pub(crate) fn ndc(position: [f64; 2], size: [f64; 2]) -> Option<[f64; 2]> {
    if position.iter().any(|v| !v.is_finite()) || size.iter().any(|v| !v.is_finite() || *v <= 0.) {
        return None;
    }
    Some([
        2. * position[0] / size[0] - 1.,
        1. - 2. * position[1] / size[1],
    ])
}

fn pick_world(camera: &Camera, grid: &Grid, ndc: [f64; 2], bed: Option<&Brush>) -> Option<V3> {
    if let Some(bed) = bed {
        let ray = camera.ray(ndc);
        let eye = camera.pose.position;
        let t = (bed.a[1] - eye[1]) / ray[1];
        let x = eye[0] + t * ray[0];
        let z = eye[2] + t * ray[2];
        if t >= 0. && (x - bed.a[0]).abs() <= bed.b[0] && (z - bed.a[2]).abs() <= bed.b[2] {
            return Some([x, bed.a[1], z]);
        }
    }
    camera.pick_world(ndc, grid)
}

pub(crate) fn aim(core: &Core, ndc: [f64; 2], tool: Tool, document: &SceneDocument) -> Option<Aim> {
    let camera = core.studio_camera()?;
    let grid = core.active_grid()?;
    let point = if document.preset() == "couloir" {
        camera
            .pick_world([0.; 2], grid)
            .unwrap_or(camera.pose.target)
    } else {
        let blade = (tool == Tool::Water)
            .then(|| core.studio_paddle_hit(camera.ray(ndc), false))
            .flatten();
        let bed = if matches!(tool, Tool::Water | Tool::Bellows) {
            core.studio_bed()
        } else {
            None
        };
        blade.or_else(|| pick_world(camera, grid, ndc, bed))?
    };
    // The TSL uses the recipe height even when the document extends the domain.
    let height = flame_core::recipe::native(document.preset())
        .ok()?
        .world_height;
    Some(Aim {
        point,
        forward: camera.basis()[0],
        height,
        radius: tool.radius(document),
    })
}

#[derive(Clone, Copy)]
pub(crate) struct PaddleDrag {
    center: V3,
    normal: V3,
    offset: V3,
    pub latest: Option<Piece>,
}

impl PaddleDrag {
    pub fn grab(core: &Core, ndc: [f64; 2]) -> Option<Self> {
        let camera = core.studio_camera()?;
        core.studio_paddle_hit(camera.ray(ndc), true)?;
        let (center, _) = core.studio_paddle_pose()?;
        let mut drag = Self {
            center,
            normal: camera.basis()[0],
            offset: [0.; 3],
            latest: None,
        };
        drag.offset = sub(center, drag.target(camera, ndc)?);
        Some(drag)
    }

    pub fn target(self, camera: &Camera, ndc: [f64; 2]) -> Option<V3> {
        let ray = camera.ray(ndc);
        let eye = camera.pose.position;
        let divisor = dot(self.normal, ray);
        if divisor.abs() < 1e-12 {
            return None;
        }
        let t = dot(self.normal, sub(self.center, eye)) / divisor;
        (t >= 0.).then(|| std::array::from_fn(|i| eye[i] + t * ray[i] + self.offset[i]))
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Aim {
    pub point: V3,
    forward: V3,
    height: f64,
    radius: f64,
}

impl Aim {
    pub(crate) fn scripted(point: V3, forward: V3, height: f64) -> Self {
        Self {
            point,
            forward,
            height,
            radius: 1.,
        }
    }

    fn append(self, tool: Tool, gain: f64, room: usize, out: &mut Vec<Brush>) {
        if gain <= 0. || room == 0 {
            return;
        }
        let [x, y, z] = self.forward;
        let h = self.height;
        let make = |id: &str, radius, softness| Brush {
            id: id.into(),
            kind: Kind::Fuel,
            shape: Shape::Sphere,
            enabled: true,
            a: self.point,
            b: [0.; 3],
            radius: h * radius * self.radius,
            softness: h * softness * self.radius,
            direction: [0., 1., 0.],
            speed: 0.,
            velocity_response: 0.,
            fuel_rate: 6. * gain,
            heat: 0.8 * gain,
            strength: 0.,
            flicker: 0.4,
        };
        let brush = match tool {
            Tool::Lance => Brush {
                direction: normalize([x, y.max(0.) + 0.1, z]),
                speed: h * 2.5,
                velocity_response: 30. * gain,
                fuel_rate: 60. * gain,
                heat: gain,
                flicker: 0.3,
                ..make("outil-lance", 0.025, 0.02)
            },
            Tool::Bellows => Brush {
                kind: Kind::Force,
                direction: normalize([x, 0.15, z]),
                strength: h * 25. * gain,
                ..make("outil-souffle", 0.12, 0.08)
            },
            Tool::Water => Brush {
                kind: Kind::Quench,
                shape: Shape::Capsule,
                direction: self.forward,
                b: [self.point[0], self.point[1] + h * 0.065, self.point[2]],
                strength: 14. * gain,
                ..make("outil-eau", 0.087, 0.035)
            },
            Tool::Spark => Brush {
                kind: Kind::Heat,
                heat: 1.2 * gain,
                ..make("outil-etincelle", 0.03, 0.02)
            },
            Tool::Gas => Brush {
                direction: self.forward,
                speed: h * 0.35,
                velocity_response: 8. * gain,
                fuel_rate: 18. * gain,
                heat: 0.,
                flicker: 0.,
                ..make("outil-gaz", 0.04, 0.025)
            },
            Tool::Explosion => {
                self.explosion(gain, room, out);
                return;
            }
            Tool::Orbit | Tool::Carried => return,
        };
        out.push(brush);
    }

    fn explosion(self, gain: f64, room: usize, out: &mut Vec<Brush>) {
        let h = self.height;
        let base = Brush {
            id: "outil-explosion-chaud".into(),
            kind: Kind::Fuel,
            shape: Shape::Sphere,
            enabled: true,
            a: self.point,
            b: [0.; 3],
            radius: h * 0.065 * self.radius,
            softness: h * 0.03 * self.radius,
            direction: [0., 1., 0.],
            speed: 0.,
            velocity_response: 0.,
            fuel_rate: 20. * gain,
            heat: 1.15 * gain,
            strength: 0.,
            flicker: 0.1,
        };
        let axes = [
            [1., 0., 0.],
            [-1., 0., 0.],
            [0., 1., 0.],
            [0., -1., 0.],
            [0., 0., 1.],
            [0., 0., -1.],
        ];
        let tetrahedron =
            [[1., 1., 1.], [1., -1., -1.], [-1., 1., -1.], [-1., -1., 1.]].map(normalize);
        let directions: &[V3] = match room {
            7.. => &axes,
            5..=6 => &tetrahedron,
            3..=4 => &axes[..2],
            _ => &[],
        };
        out.push(base);
        for (i, &direction) in directions.iter().enumerate() {
            out.push(Brush {
                id: format!("outil-explosion-force-{i}"),
                kind: Kind::Force,
                a: std::array::from_fn(|axis| self.point[axis] + direction[axis] * h * 0.05),
                radius: h * 0.09 * self.radius,
                softness: h * 0.06 * self.radius,
                direction,
                strength: h * 12. * gain,
                fuel_rate: 6. * gain,
                heat: 0.8 * gain,
                flicker: 0.4,
                ..out[out.len() - 1].clone()
            });
        }
    }
}

#[derive(Clone, Copy)]
struct Shot {
    tool: Tool,
    aim: Aim,
    age: f64,
}

impl Shot {
    fn integral(time: f64, duration: f64) -> f64 {
        let rise = time.min(0.03);
        let fall = (time - duration / 2.).max(0.);
        rise * rise / 0.06 + (time.min(duration / 2.) - 0.03).max(0.) + fall
            - fall * fall / duration
    }
}

#[derive(Clone, Default)]
pub(crate) struct ManualTools {
    press: Option<(Tool, Aim)>,
    pending: VecDeque<Shot>,
    shots: [Option<Shot>; 2],
    held: [Option<(Aim, f64)>; 4],
    water_left: Option<f64>,
    last_upload: bool,
    pub paddle_target: Option<Piece>,
    corridor: Option<CorridorSession>,
    corridor_look: [f64; 2],
    corridor_keys: HashSet<String>,
}

impl ManualTools {
    #[cfg(test)]
    pub(crate) fn has_studio_brushes(&self) -> bool {
        self.last_upload
    }

    pub(crate) fn jet_active(&self) -> bool {
        self.press
            .is_some_and(|(tool, _)| matches!(tool, Tool::Lance | Tool::Gas))
    }

    pub(crate) fn explosion_pending(&self) -> bool {
        self.pending
            .front()
            .is_some_and(|shot| shot.tool == Tool::Explosion)
    }

    pub fn press(&mut self, tool: Tool, aim: Aim) {
        self.hold(tool, aim);
        self.resume();
    }

    fn hold(&mut self, tool: Tool, aim: Aim) {
        self.press = Some((tool, aim));
    }

    pub(crate) fn resume(&mut self) {
        let Some((tool, aim)) = self.press else {
            return;
        };
        if tool.duration().is_some() && self.pending.len() < MAX_PENDING_SHOTS {
            self.pending.push_back(Shot { tool, aim, age: 0. });
        }
    }

    pub(crate) fn carried_trigger(&self) -> bool {
        self.press.is_some_and(|(tool, _)| tool == Tool::Carried)
    }

    pub fn move_aim(&mut self, aim: Aim) {
        if let Some((_, current)) = &mut self.press {
            *current = aim;
        }
    }

    pub fn release(&mut self, cancel: bool) {
        self.press = None;
        if cancel {
            self.pending.clear();
            self.corridor_keys.clear();
        }
    }

    fn release_for_export(&mut self) {
        // A point shot already committed to the next step survives the pause.
        self.release(false);
        self.corridor_keys.clear();
    }

    pub fn reset_corridor_view(&mut self) {
        self.corridor_look = [0.; 2];
        if let Some(corridor) = &mut self.corridor {
            corridor.reset_studio_view();
        }
    }

    pub fn corridor_key(key: &str) -> bool {
        matches!(
            key,
            "up" | "down"
                | "left"
                | "right"
                | "w"
                | "a"
                | "s"
                | "d"
                | "z"
                | "q"
                | "pageup"
                | "pagedown"
        )
    }

    pub fn set_corridor_key(&mut self, key: &str, down: bool) {
        if down {
            if !self.corridor_keys.contains(key) {
                self.corridor_keys.insert(key.to_owned());
            }
        } else {
            self.corridor_keys.remove(key);
        }
    }

    fn corridor(&mut self, grid: &Grid) -> Result<&mut CorridorSession, String> {
        if let Some(corridor) = &mut self.corridor {
            Ok(corridor)
        } else {
            Ok(self.corridor.insert(CorridorSession::new(grid.clone())?))
        }
    }

    pub fn look_in_corridor(&mut self, core: &mut Core, ndc: [f64; 2]) -> Result<(), String> {
        self.corridor_look = ndc;
        self.steer_corridor(core, [0.; 3], 0.)
    }

    pub fn walk_in_corridor(&mut self, core: &mut Core, dt: f64) -> Result<(), String> {
        if self.corridor_keys.is_empty() || dt <= 0. {
            return Ok(());
        }
        let held =
            |keys: &[&str]| f64::from(keys.iter().any(|key| self.corridor_keys.contains(*key)));
        let movement = [
            held(&["up", "w", "z"]) - held(&["down", "s"]),
            held(&["right", "d"]) - held(&["left", "a", "q"]),
            held(&["pageup"]) - held(&["pagedown"]),
        ];
        self.steer_corridor(core, movement, dt)
    }

    fn steer_corridor(&mut self, core: &mut Core, movement: V3, dt: f64) -> Result<(), String> {
        let grid = core.active_grid().ok_or("Cœur détruit")?;
        let camera = core.studio_camera().ok_or("Caméra absente")?;
        let look = self.corridor_look;
        let pose = self
            .corridor(grid)?
            .steer_studio(&camera.pose, look, movement, dt)?;
        core.set_camera_pose(pose)
    }

    fn sample(&mut self, room: usize, out: &mut Vec<Brush>) {
        let dt = SIMULATION_DT;
        if let Some(shot) = self.pending.pop_front() {
            if self.shots[0].is_none_or(|current| current.tool != shot.tool) {
                self.shots[1] = self.shots[0];
            }
            self.shots[0] = Some(shot);
        }
        for state in &mut self.shots {
            if let Some(shot) = state {
                let duration = shot.tool.duration().expect("outil ponctuel");
                let end = (shot.age + dt).min(duration);
                let gain =
                    (Shot::integral(end, duration) - Shot::integral(shot.age, duration)) / dt;
                shot.aim
                    .append(shot.tool, gain, room.saturating_sub(out.len()), out);
                shot.age = end;
                if end >= duration - 1e-12 {
                    *state = None;
                }
            }
        }
        let active = self.press.and_then(|(tool, aim)| {
            Tool::CONTINUOUS
                .iter()
                .position(|&id| id == tool)
                .map(|i| (i, aim))
        });
        if self.press.is_none_or(|(tool, _)| tool != Tool::Water) {
            self.water_left = None;
        }
        let order = active
            .map(|(i, _)| i)
            .into_iter()
            .chain((0..4).filter(|i| active.is_none_or(|(a, _)| a != *i)));
        for i in order {
            let pressing = active.is_some_and(|(a, _)| i == a);
            let current = if pressing {
                Some((
                    active.unwrap().1,
                    self.held[i].map_or(0., |(_, level)| level),
                ))
            } else {
                self.held[i]
            };
            let Some((aim, level)) = current else {
                continue;
            };
            let target = f64::from(pressing);
            let duration = if pressing { 0.08 } else { 0.16 };
            let moving = dt.min((target - level).abs() * duration);
            let end = if pressing {
                (level + dt / duration).min(1.)
            } else {
                (level - dt / duration).max(0.)
            };
            let mut gain = ((level + end) / 2. * moving + target * (dt - moving)) / dt;
            let tool = Tool::CONTINUOUS[i];
            let mut end = end;
            if pressing && tool == Tool::Water {
                let remaining = self.water_left.get_or_insert(3.2);
                let available = dt.min(*remaining);
                gain *= (*remaining / 0.35).min(1.) * available / dt;
                *remaining -= available;
                if *remaining == 0. {
                    end = 0.;
                }
            }
            aim.append(tool, gain, room.saturating_sub(out.len()), out);
            self.held[i] = (end > 0.).then_some((aim, end));
        }
    }

    pub(crate) fn step(
        &mut self,
        core: &mut Core,
        document: &SceneDocument,
        scripted_tools: Option<&mut Self>,
    ) -> Result<bool, String> {
        let grid = core.active_grid().ok_or("Cœur détruit")?;
        let camera = core.studio_camera().ok_or("Caméra absente")?;
        let selected = Tool::selected(document);
        let mut brushes = Vec::new();
        if document.preset() == "couloir" {
            if let Some((tool, _)) = self.press
                && let Some(center) = aim(core, [0.; 2], tool, document)
            {
                self.move_aim(center);
            }
            let trigger = self.carried_trigger();
            let pilot = selected == Tool::Carried && document.value()["carriedPilot"] != false;
            brushes =
                self.corridor(grid)?
                    .sample_tool(&camera.pose, SIMULATION_DT, trigger, pilot)?;
        }
        let carried_firing = brushes
            .iter()
            .any(|brush| brush.kind == flame_core::recipe::Kind::Fuel);
        if let Some(piece) = self.paddle_target {
            let settled = core.studio_paddle_at(piece.target, piece.angle);
            core.apply_commands(&[piece.move_to()])?;
            if settled {
                self.paddle_target = None;
            }
        }
        let tools = scripted_tools.unwrap_or(self);
        tools.sample(core.studio_brush_room(), &mut brushes);
        if !brushes.is_empty() || tools.last_upload {
            tools.last_upload = !brushes.is_empty();
            core.apply_commands(&[Command::StudioBrushes { brushes }])?;
        }
        Ok(carried_firing || tools.jet_active())
    }

    pub fn reset(&mut self, core: &mut Core) -> Result<(), String> {
        let clear = self.last_upload;
        *self = Self::default();
        if clear {
            core.apply_commands(&[Command::StudioBrushes {
                brushes: Vec::new(),
            }])?;
        }
        Ok(())
    }

    pub(crate) fn suspend(&mut self, core: &mut Core) -> Result<(), String> {
        let manual = Self {
            press: self.press,
            paddle_target: self.paddle_target,
            corridor: self.corridor.take(),
            corridor_look: self.corridor_look,
            corridor_keys: std::mem::take(&mut self.corridor_keys),
            ..Self::default()
        };
        let result = self.reset(core);
        *self = manual;
        result
    }
}

use crate::{Shell, session::Edit};
use gpui::{prelude::*, *};

impl Shell {
    pub(crate) fn tool_dock(&self, cx: &Context<Self>) -> impl IntoElement {
        let document = self.studio.document();
        let tool = Tool::selected(document);
        let piece = Piece::equipped(document, self.studio.profile);
        let shortcuts = document.value()["shortcutsEnabled"] != false;
        div()
            .id("tool-dock")
            .role(Role::Group)
            .aria_label("Outils visuels")
            .flex()
            .flex_col()
            .gap_1()
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_1()
                    .children(
                        Tool::ALL
                            .into_iter()
                            .filter(|tool| tool.available(document))
                            .map(|choice| {
                                let shortcut = choice.shortcut();
                                self.choice(
                                    &format!("tool-{}", choice.id()),
                                    choice.label(),
                                    choice == tool && !(choice == Tool::Orbit && piece.is_some()),
                                    Edit::Tool(choice),
                                    cx,
                                )
                                .when(shortcuts, |button| button.aria_keyshortcuts(shortcut))
                            }),
                    )
                    .children(
                        Metal::ALL
                            .into_iter()
                            .filter(|_| Metal::available(document, self.studio.profile))
                            .map(|metal| {
                                self.choice(
                                    &format!("tool-{}", metal.id()),
                                    metal.label(),
                                    piece.is_some_and(|piece| piece.metal == metal),
                                    Edit::Metal(metal),
                                    cx,
                                )
                                .when(shortcuts, |button| {
                                    button.aria_keyshortcuts(metal.shortcut())
                                })
                            }),
                    ),
            )
            .when(tool.supports_radius(), |dock| {
                dock.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap_1()
                        .items_center()
                        .child(div().pr_1().child("Rayon"))
                        .children([50, 75, 100, 150, 200].map(|percent| {
                            let radius = f64::from(percent) / 100.;
                            self.choice(
                                &format!("tool-radius-{percent}"),
                                format!("{percent} %"),
                                radius == tool.radius(document),
                                Edit::ToolRadius(tool.id(), radius),
                                cx,
                            )
                            .aria_label(format!("Rayon d’action · {percent} %"))
                        })),
                )
            })
    }

    fn scene_ndc(position: Point<Pixels>, window: &Window) -> Option<[f64; 2]> {
        let size = window.viewport_size();
        ndc(
            [position.x.into(), position.y.into()],
            [size.width.into(), size.height.into()],
        )
    }

    pub(crate) fn scene_reticle(&self, window: &Window) -> Option<Div> {
        let document = self.studio.document();
        if !self.focus.is_focused(window) || Tool::selected(document) == Tool::Orbit {
            return None;
        }
        let [x, y] = if document.preset() == "couloir" {
            [0.; 2]
        } else {
            self.scene_aim
        };
        let size = window.viewport_size();
        Some(
            div()
                .absolute()
                .left(size.width * ((1. + x) * 0.5) as f32 - px(4.))
                .top(size.height * ((1. - y) * 0.5) as f32 - px(4.))
                .size(px(8.))
                .rounded_full()
                .border_1()
                .border_color(rgb(0xf0eeeb))
                .bg(rgb(0x302724)),
        )
    }

    fn press_tool(&mut self, ndc: [f64; 2]) {
        if let Some(viewport) = &mut self.viewport {
            let document = self.studio.document();
            let tool = Tool::selected(document);
            if (!viewport.paused || tool.duration().is_none())
                && let Some(aim) = aim(&viewport.core, ndc, tool, document)
            {
                if viewport.playback.is_some() {
                    // The TSL keeps a held trigger, without replaying taps
                    // received while the scripted tool session owned the step.
                    viewport.tools.hold(tool, aim);
                } else {
                    viewport.tools.press(tool, aim);
                }
            }
        }
    }

    pub(crate) fn scene_key(&mut self, event: &KeyDownEvent) -> bool {
        let key = event.keystroke.key.as_str();
        if matches!(
            key,
            "left" | "right" | "up" | "down" | "space" | "pageup" | "pagedown" | "q" | "e"
        ) {
            self.yield_spectacle();
        }
        let document = self.studio.document();
        let tool = Tool::selected(document);
        let first_person = document.preset() == "couloir";
        if first_person && ManualTools::corridor_key(key) {
            if let Some(viewport) = &mut self.viewport {
                viewport.tools.set_corridor_key(key, true);
            }
            return true;
        }
        if key == "space" && (first_person || tool != Tool::Orbit) {
            if tool != Tool::Orbit
                && !event.is_held
                && self.last_pointer.is_none()
                && !self.keyboard_trigger
            {
                self.keyboard_trigger = true;
                self.press_tool(self.scene_aim);
            }
            return true;
        }
        if first_person {
            return false;
        }
        if tool == Tool::Orbit {
            return self.nudge_paddle(key, event.keystroke.modifiers.shift);
        }
        let delta = match key {
            "left" => [-0.05, 0.],
            "right" => [0.05, 0.],
            "down" => [0., -0.05],
            "up" => [0., 0.05],
            _ => return false,
        };
        self.scene_aim = std::array::from_fn(|i| (self.scene_aim[i] + delta[i]).clamp(-1., 1.));
        if let Some(viewport) = &mut self.viewport
            && let Some(aim) = aim(&viewport.core, self.scene_aim, tool, document)
        {
            viewport.tools.move_aim(aim);
        }
        true
    }

    fn nudge_paddle(&mut self, key: &str, shift: bool) -> bool {
        let document = self.studio.document();
        if shift || document.value()["shortcutsEnabled"] == false {
            return false;
        }
        let Some(viewport) = self.viewport.as_mut().filter(|viewport| !viewport.paused) else {
            return false;
        };
        let Some(piece) = Piece::equipped(document, self.studio.profile) else {
            return false;
        };
        let Some(grid) = viewport.core.active_grid() else {
            return false;
        };
        let Some(piece) = piece.nudged(key, grid.world_size[1]) else {
            return false;
        };
        if let Some((target, angle)) = viewport.core.bound_studio_paddle(piece.target, piece.angle)
        {
            let piece = Piece {
                target,
                angle,
                ..piece
            };
            self.message = self.studio.save_piece(piece).err();
            if self.message.is_none() {
                viewport.tools.paddle_target = Some(piece);
                self.imports.begin();
            }
        }
        true
    }

    pub(crate) fn release_scene_key(&mut self, key: &str) -> bool {
        if key == "space" && self.keyboard_trigger {
            self.release_scene(false);
            return true;
        }
        if self.studio.document().preset() == "couloir"
            && ManualTools::corridor_key(key)
            && let Some(viewport) = &mut self.viewport
        {
            viewport.tools.set_corridor_key(key, false);
        }
        false
    }

    pub(crate) fn look_scene(&mut self, position: Point<Pixels>, window: &Window) -> bool {
        if self.studio.document().preset() != "couloir" {
            return false;
        }
        if let Some(viewport) = &mut self.viewport
            && let Some(ndc) = Self::scene_ndc(position, window)
            && let Err(error) = viewport.tools.look_in_corridor(&mut viewport.core, ndc)
        {
            self.message = Some(error);
        }
        true
    }

    pub(crate) fn press_scene(&mut self, position: Point<Pixels>, window: &Window) {
        self.yield_spectacle();
        let first_person = self.look_scene(position, window);
        let Some(viewport) = &mut self.viewport else {
            return;
        };
        let document = self.studio.document();
        let tool = Tool::selected(document);
        let Some(ndc) = Self::scene_ndc(position, window) else {
            return;
        };
        self.scene_aim = ndc.map(|value| value.clamp(-1., 1.));
        if tool == Tool::Orbit {
            if !first_person
                && !viewport.paused
                && Piece::equipped(document, self.studio.profile).is_some()
            {
                self.paddle_drag = PaddleDrag::grab(&viewport.core, ndc);
            }
        } else {
            self.press_tool(ndc);
        }
        self.last_pointer = Some(position);
    }

    pub(crate) fn move_scene(
        &mut self,
        event: &MouseMoveEvent,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        let Some(last) = self.last_pointer else {
            return;
        };
        if event.pressed_button != Some(MouseButton::Left) {
            self.release_scene(true);
            self.settle_camera();
            return;
        }
        self.last_pointer = Some(event.position);
        let first_person = self.look_scene(event.position, window);
        let document = self.studio.document();
        let tool = Tool::selected(document);
        let piece = Piece::equipped(document, self.studio.profile);
        if !first_person && tool == Tool::Orbit && self.paddle_drag.is_none() {
            self.orbit(
                f32::from(event.position.x - last.x),
                f32::from(event.position.y - last.y),
                0.,
            );
        } else if let Some(viewport) = &mut self.viewport
            && let Some(ndc) = Self::scene_ndc(event.position, window)
        {
            if let (Some(drag), Some(piece), Some(camera)) = (
                self.paddle_drag.as_mut(),
                piece,
                viewport.core.studio_camera(),
            ) && let Some(target) = drag.target(camera, ndc)
                && let Some((target, angle)) =
                    viewport.core.bound_studio_paddle(target, piece.angle)
            {
                let piece = Piece {
                    target,
                    angle,
                    ..piece
                };
                drag.latest = Some(piece);
                viewport.tools.paddle_target = Some(piece);
            } else if tool != Tool::Orbit
                && let Some(aim) = aim(&viewport.core, ndc, tool, document)
            {
                self.scene_aim = ndc.map(|value| value.clamp(-1., 1.));
                viewport.tools.move_aim(aim);
            }
        }
        self.input(cx);
        cx.stop_propagation();
    }

    pub(crate) fn release_scene(&mut self, cancel: bool) {
        self.release_scene_input(cancel, false);
    }

    pub(crate) fn release_scene_input(&mut self, cancel: bool, for_export: bool) {
        self.last_pointer = None;
        self.keyboard_trigger = false;
        let drag = self.paddle_drag.take();
        if let Some(viewport) = &mut self.viewport {
            if for_export {
                viewport.tools.release_for_export();
            } else {
                viewport.tools.release(cancel);
            }
            if let Some(drag) = drag {
                let mut piece = drag.latest;
                if cancel {
                    piece = viewport
                        .core
                        .studio_paddle_pose()
                        .and_then(|(target, angle)| {
                            Piece::equipped(self.studio.document(), self.studio.profile).map(
                                |piece| Piece {
                                    target,
                                    angle,
                                    ..piece
                                },
                            )
                        });
                    viewport.tools.paddle_target = piece;
                }
                if let Some(piece) = piece {
                    self.message = self.studio.save_piece(piece).err();
                    self.imports.begin();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        Aim, Camera, MAX_PENDING_SHOTS, ManualTools, Metal, PaddleDrag, Piece, StudioView, Tool,
        V3, aim, ndc, normalize, pick_world, sub,
    };
    use flame_core::{grid::Tier, render::CameraPose};

    fn screen(camera: &Camera, world: V3, size: [f64; 2]) -> [f64; 2] {
        let matrix = camera.view_projection();
        let clip: [f64; 4] = std::array::from_fn(|i| {
            (0..3).map(|j| matrix[j * 4 + i] * world[j]).sum::<f64>() + matrix[12 + i]
        });
        [
            (clip[0] / clip[3] + 1.) * size[0] / 2.,
            (1. - clip[1] / clip[3]) * size[1] / 2.,
        ]
    }

    fn assert_point(actual: V3, expected: V3) {
        assert!(
            sub(actual, expected).into_iter().all(|v| v.abs() < 1e-10),
            "{actual:?} != {expected:?}"
        );
    }

    fn metal_scene(
        preset: &str,
    ) -> (
        Option<std::net::TcpListener>,
        flame_core::sim::Core,
        flame_core::document::SceneDocument,
    ) {
        use flame_core::{context, recipe::DocumentRecipe, sim::Core};
        let lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let document = crate::controls::default_document(preset, Tier::S, None).unwrap();
        let plan = DocumentRecipe::prepare(&document).unwrap();
        let mut core =
            Core::with_native_grid(device, queue, crate::native::FORMAT, plan.recipe, plan.grid)
                .unwrap();
        core.resize(840, 560).unwrap();
        (lock, core, document)
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn corridor_standard_lance_aims_at_the_center_from_three_views() {
        let (_lock, mut core, document) = metal_scene("couloir");
        let [x, y, z] = core.get_camera_pose().position;
        for target in [
            [x + 1., y, z],
            [x, y + 0.3, z - 1.],
            [x - 1., y - 0.3, z + 1.],
        ] {
            core.set_camera_pose(CameraPose {
                position: [x, y, z],
                target,
                fov: 40.,
            })
            .unwrap();
            let camera = core.studio_camera().unwrap();
            let expected = camera
                .pick_world([0., 0.], core.active_grid().unwrap())
                .unwrap();
            for pointer in [[0., 0.], [0.8, -0.5], [-0.6, 0.3]] {
                let intent = aim(&core, pointer, Tool::Lance, &document).unwrap();
                assert_point(intent.point, expected);
                assert_point(intent.forward, camera.basis()[0]);
            }
        }
        assert!(
            Tool::Lance.available(&document),
            "le raccourci 2 doit être disponible"
        );
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn carried_jet_follows_pointer_and_corridor_view_keys() {
        let (_lock, mut core, document) = metal_scene("couloir");
        let mut tools = ManualTools::default();
        tools.look_in_corridor(&mut core, [0.; 2]).unwrap();
        let initial = core.get_camera_pose();
        tools.press(
            Tool::Carried,
            aim(&core, [0.; 2], Tool::Carried, &document).unwrap(),
        );
        tools.step(&mut core, &document, None).unwrap();
        let before = tools.corridor.as_ref().unwrap().light_position;
        tools.look_in_corridor(&mut core, [0.30, 0.2]).unwrap();
        tools.step(&mut core, &document, None).unwrap();
        let pose = core.get_camera_pose();
        assert_eq!(pose.position, initial.position);
        let [x, y, z] = sub(initial.target, initial.position);
        let yaw = z.atan2(x) + 0.30 * 1.2;
        let pitch = y.atan2(x.hypot(z)) + 0.2 * 0.7;
        let (sy, cy) = yaw.sin_cos();
        let (sp, cp) = pitch.sin_cos();
        assert_point(sub(pose.target, pose.position), [cp * cy, sp, cp * sy]);
        let corridor = tools.corridor.as_mut().unwrap();
        assert_ne!(before, corridor.light_position);
        let brushes = corridor
            .sample_tool(&pose, flame_core::sim::SIMULATION_DT, true, true)
            .unwrap();
        let jet = brushes
            .iter()
            .find(|brush| brush.id == "porte-jet")
            .expect("jet tenu");
        let nozzle = flame_core::session::corridor_nozzle_matrix(core.studio_camera().unwrap());
        assert!(
            jet.direction
                .into_iter()
                .zip(nozzle[2])
                .all(|(value, expected)| (value - f64::from(expected)).abs() < 1e-7)
        );
        tools.set_corridor_key("up", true);
        tools.suspend(&mut core).unwrap();
        tools.walk_in_corridor(&mut core, 0.1).unwrap();
        let walked = core.get_camera_pose();
        assert_point(
            sub(walked.position, pose.position),
            [0.16 * cy, 0., 0.16 * sy],
        );
        let mut scripted = ManualTools::default();
        tools
            .step(&mut core, &document, Some(&mut scripted))
            .unwrap();
        assert!(
            scripted.last_upload,
            "le lance porté reste actif pendant la lecture"
        );
        tools.set_corridor_key("up", false);
        tools.walk_in_corridor(&mut core, 0.1).unwrap();
        assert_eq!(core.get_camera_pose(), walked);
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn vj_owns_brushes_while_manual_paddle_and_held_input_survive() {
        use crate::{spectacle::Playback, vj::Observation};

        let (_lock, mut core, document) = metal_scene("brasier");
        let piece = Piece {
            metal: Metal::Paddle,
            target: [0., 1., 0.],
            angle: 0.,
        };
        core.apply_commands(&[piece.place()]).unwrap();
        let before = core.studio_paddle_pose().unwrap().0;
        let wind = core.effective_studio_wind().unwrap();
        let shot = aim(&core, [0.; 2], Tool::Explosion, &document).unwrap();
        let mut manual = ManualTools::default();
        let mut scripted = ManualTools::default();
        let mut playback = Playback::vj(&document).unwrap();
        assert!(
            playback
                .step(
                    &mut core,
                    &mut scripted,
                    Some(Observation {
                        at: 0.,
                        bass: 0.,
                        mid: 0.7,
                        treble: 0.,
                    })
                )
                .unwrap()
        );
        assert_ne!(core.effective_studio_wind(), Some(wind));

        manual.paddle_target = Some(Piece {
            target: [0.3, 1., 0.],
            ..piece
        });
        manual.hold(Tool::Explosion, shot);
        manual
            .step(&mut core, &document, Some(&mut scripted))
            .unwrap();
        assert!(core.studio_paddle_pose().unwrap().0[0] > before[0]);
        assert!(scripted.last_upload);
        assert!(!manual.last_upload);
        assert!(!manual.explosion_pending());
        manual.release(false);
        manual.resume();
        assert!(
            !manual.explosion_pending(),
            "un clic relâché ne doit pas être rejoué"
        );

        manual.hold(Tool::Explosion, shot);
        playback.release(&mut core, &mut scripted).unwrap();
        manual.resume();
        assert!(manual.explosion_pending(), "le tir tenu redevient actif");
        assert_eq!(core.effective_studio_wind(), Some(wind));
    }

    #[test]
    fn paddle_keys_match_tsl_translation_and_rotation() {
        let piece = Piece {
            metal: Metal::Paddle,
            target: [0.; 3],
            angle: 0.,
        };
        for (key, target, angle) in [
            ("left", [-0.1, 0., 0.], 0.),
            ("right", [0.1, 0., 0.], 0.),
            ("up", [0., 0.1, 0.], 0.),
            ("down", [0., -0.1, 0.], 0.),
            ("pageup", [0., 0., -0.1], 0.),
            ("pagedown", [0., 0., 0.1], 0.),
            ("q", [0.; 3], 5.),
            ("e", [0.; 3], -5.),
        ] {
            let moved = piece.nudged(key, 4.).unwrap();
            assert_point(moved.target, target);
            assert_eq!(moved.angle.to_degrees(), angle);
        }
        assert!(piece.nudged("space", 4.).is_none());
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn carried_audio_stops_with_the_trigger_held_and_a_dry_tank() {
        let (_lock, mut core, document) = metal_scene("couloir");
        let mut tools = ManualTools::default();
        let aim = aim(&core, [0.; 2], Tool::Carried, &document).unwrap();
        tools.press(Tool::Carried, aim);
        assert!(tools.step(&mut core, &document, None).unwrap());
        let camera = core.get_camera_pose();
        tools
            .corridor
            .as_mut()
            .unwrap()
            .sample_tool(&camera, 120., true, true)
            .unwrap();
        for _ in 0..60 {
            tools.step(&mut core, &document, None).unwrap();
        }
        assert!(tools.carried_trigger());
        assert!(
            !tools.step(&mut core, &document, None).unwrap(),
            "jet audible avec réservoir vide"
        );
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn carried_audio_stops_when_the_nozzle_is_blocked() {
        let (_lock, mut core, document) = metal_scene("couloir");
        let mut tools = ManualTools::default();
        let aim = aim(&core, [0.; 2], Tool::Carried, &document).unwrap();
        tools.press(Tool::Carried, aim);
        assert!(tools.step(&mut core, &document, None).unwrap());
        let mut pose = core.get_camera_pose();
        let x = core.active_grid().unwrap().origin()[0];
        pose.position[0] = x + 0.01;
        pose.target = [x - 1., pose.position[1], pose.position[2]];
        core.set_camera_pose(pose).unwrap();
        assert!(tools.carried_trigger());
        assert!(
            !tools.step(&mut core, &document, None).unwrap(),
            "jet audible avec buse bloquée"
        );
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn initialized_corridor_refuses_a_step_after_core_disposal() {
        let (_lock, mut core, document) = metal_scene("couloir");
        let mut value = document.value().clone();
        value["selectedTool"] = serde_json::json!("porte");
        let document = flame_core::document::parse(&value.to_string()).unwrap();
        let mut tools = ManualTools::default();
        tools.step(&mut core, &document, None).unwrap();
        assert!(tools.corridor.is_some());
        core.dispose();
        assert!(tools.step(&mut core, &document, None).is_err());
        assert!(core.studio_camera().is_none());
        assert!(core.pick_world([0., 0.]).is_none());
        assert!(
            core.apply_commands(&[super::Command::Grid {
                document: document.value().clone(),
                profile: "fluid".into(),
            }])
            .is_err()
        );
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn paddle_drag_grabs_the_rotated_handle() {
        let (_lock, mut core, _) = metal_scene("brasier");
        let piece = Piece {
            metal: Metal::Paddle,
            target: [0., 1., 0.],
            angle: 0.55,
        };
        core.apply_commands(&[piece.place()]).unwrap();
        let (center, angle) = core.studio_paddle_pose().unwrap();
        let (sin, cos) = angle.sin_cos();
        let camera = core.studio_camera().unwrap();
        let size = [840., 560.];
        let project = |world| ndc(screen(camera, world, size), size).unwrap();
        let handle = project([center[0] + cos * 0.9, center[1] + sin * 0.9, center[2]]);
        assert!(
            core.studio_paddle_hit(camera.ray(handle), false).is_none(),
            "eau sur la lame seule"
        );
        let drag = PaddleDrag::grab(&core, handle).expect("manche visible saisissable");
        assert_point(drag.target(camera, handle).unwrap(), center);
        assert!(PaddleDrag::grab(&core, project(center)).is_some());
        assert!(PaddleDrag::grab(&core, project([center[0], center[1] + 1., center[2]])).is_none());
    }

    #[test]
    fn screen_world_round_trip_three_cameras_and_brasier_bed() {
        let recipe = flame_core::recipe::native("brasier").unwrap();
        let grid = recipe.grid(Tier::M);
        let size = [840., 560.];
        assert_eq!(ndc([420., 280.], size), Some([0., 0.]));
        assert_eq!(ndc([0., 0.], size), Some([-1., 1.]));
        assert_eq!(ndc([840., 560.], size), Some([1., -1.]));
        assert_eq!(ndc([1., 1.], [0., 1.]), None);
        assert_eq!(ndc([f64::NAN, 1.], size), None);
        let bed = &recipe.brushes[0];
        for (i, position) in [[0., 2., 4.], [4., 1.5, 0.], [-3., 2.4, -4.]]
            .into_iter()
            .enumerate()
        {
            let pose = CameraPose {
                position,
                target: [0., 0.7, 0.],
                fov: 40.,
            };
            let mut camera = Camera::new(pose, grid.world_size[1], [840, 560]).unwrap();
            camera.set_framing_offset(0.08 * i as f64);
            let horizontal = normalize([position[2], 0., -position[0]]);
            let world = [0.2 * horizontal[0], 0.9, 0.2 * horizontal[2]];
            let projected = ndc(screen(&camera, world, size), size).unwrap();
            assert_point(pick_world(&camera, &grid, projected, None).unwrap(), world);
            let target = [
                bed.a[0] + 0.5 * bed.b[0],
                bed.a[1],
                bed.a[2] - 0.5 * bed.b[2],
            ];
            let projected = ndc(screen(&camera, target, size), size).unwrap();
            assert_point(
                pick_world(&camera, &grid, projected, Some(bed)).unwrap(),
                target,
            );

            let drag = PaddleDrag {
                center: world,
                normal: camera.basis()[0],
                offset: [0.; 3],
                latest: None,
            };
            let projected = ndc(screen(&camera, world, size), size).unwrap();
            assert_point(drag.target(&camera, projected).unwrap(), world);
        }
    }

    fn test_aim(radius: f64) -> Aim {
        Aim {
            point: [0., 0.4, 0.],
            forward: [0., 0., -1.],
            height: 2.,
            radius,
        }
    }

    #[test]
    fn c158a2_two_explosions_between_slow_steps_keep_their_aim_and_order() {
        use flame_core::sim::SIMULATION_DT;

        let mut clock = crate::clock::Clock::default();
        clock.set_speed(0.02, Tier::S);
        let mut tools = ManualTools::default();
        let first = test_aim(1.);
        let second = Aim {
            point: [0.2, 0.5, 0.1],
            ..first
        };
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        tools.press(Tool::Explosion, first);
        tools.release(false);
        assert_eq!(clock.advance(SIMULATION_DT), 0);
        tools.press(Tool::Explosion, second);
        tools.release(false);
        for _ in 2..49 {
            assert_eq!(clock.advance(SIMULATION_DT), 0);
        }

        for aim in [first, second] {
            assert_eq!(clock.advance(SIMULATION_DT), 1);
            assert!(tools.explosion_pending());
            let mut brushes = Vec::new();
            tools.sample(8, &mut brushes);
            assert_eq!(brushes.len(), 7);
            assert_eq!(brushes[0].a, aim.point);
            for _ in 0..49 {
                assert_eq!(clock.advance(SIMULATION_DT), 0);
            }
        }
        assert!(!tools.explosion_pending());
    }

    #[test]
    fn c158a2_full_shot_queue_keeps_the_oldest_triggers_and_cancels_pending() {
        let mut tools = ManualTools::default();
        let origin = test_aim(1.);
        for i in 0..=MAX_PENDING_SHOTS {
            let aim = Aim {
                point: [i as f64 * 0.01, origin.point[1], 0.],
                ..origin
            };
            tools.press(Tool::Explosion, aim);
            tools.release(false);
        }
        for i in 0..MAX_PENDING_SHOTS {
            assert!(tools.explosion_pending());
            let mut brushes = Vec::new();
            tools.sample(8, &mut brushes);
            assert_eq!(brushes[0].a[0], i as f64 * 0.01);
        }
        assert!(!tools.explosion_pending());
        tools.press(Tool::Spark, origin);
        tools.press(Tool::Explosion, origin);
        assert!(!tools.explosion_pending(), "l’étincelle est en tête");
        tools.release(true);
        assert!(tools.pending.is_empty());
    }

    #[test]
    fn tool_radii_match_tsl_at_every_scale_and_blaster_budget() {
        for scale in [0.5, 0.75, 1., 1.5, 2.] {
            for (tool, radius, softness) in [
                (Tool::Lance, 0.025, 0.02),
                (Tool::Bellows, 0.12, 0.08),
                (Tool::Water, 0.087, 0.035),
                (Tool::Spark, 0.03, 0.02),
                (Tool::Gas, 0.04, 0.025),
                (Tool::Explosion, 0.065, 0.03),
            ] {
                let mut brushes = Vec::new();
                test_aim(scale).append(tool, 0.5, 7, &mut brushes);
                assert_eq!(brushes[0].radius, 2. * radius * scale, "{tool:?}");
                assert_eq!(brushes[0].softness, 2. * softness * scale, "{tool:?}");
                if tool == Tool::Explosion {
                    assert!(brushes[1..].iter().all(|b| b.radius == 2. * 0.09 * scale));
                }
            }
        }
        for (room, count) in (0..=8).zip([0, 1, 1, 3, 3, 5, 5, 7, 7]) {
            let mut brushes = Vec::new();
            test_aim(1.).append(Tool::Explosion, 1., room, &mut brushes);
            assert_eq!(brushes.len(), count);
        }
    }

    #[test]
    fn drag_samples_latest_aim_and_release_fades_without_repeating_a_shot() {
        let mut tools = ManualTools::default();
        let origin = test_aim(1.);
        let moved = Aim {
            point: [0.2, 0.5, 0.1],
            ..origin
        };
        let mut brushes = Vec::new();
        tools.press(Tool::Lance, origin);
        tools.move_aim(moved);
        tools.sample(8, &mut brushes);
        assert_eq!(brushes[0].a, moved.point);
        tools.release(false);
        for _ in 0..12 {
            brushes.clear();
            tools.sample(8, &mut brushes);
        }
        assert!(brushes.is_empty());

        tools.press(Tool::Explosion, origin);
        tools.move_aim(moved);
        tools.release(false);
        tools.sample(8, &mut brushes);
        assert_eq!(brushes.len(), 7);
        assert_eq!(brushes[0].a, origin.point);
        for _ in 0..19 {
            brushes.clear();
            tools.sample(8, &mut brushes);
        }
        assert!(brushes.is_empty());
        tools.press(Tool::Explosion, moved);
        tools.release(true);
        tools.sample(8, &mut brushes);
        assert!(brushes.is_empty());
    }
}
