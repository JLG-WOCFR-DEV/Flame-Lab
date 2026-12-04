//! Deterministic Canvas particle simulation, independent of the frame scheduler.
use super::{Ember, spawn_ember};
use serde::Deserialize;
use std::{collections::BTreeMap, sync::LazyLock};

pub const APPROX_DT: f64 = 1.0 / 60.0;
pub const DEFAULT_APPROX_SEED: u32 = 0x5eed1234;
pub const MAX_PUFFS: usize = 280;
pub const MAX_EMBERS: usize = 96;
pub const APPROX_BED_SIZE: usize = 16;

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BrushKind {
    Fuel,
    Heat,
    Quench,
    Force,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BrushShape {
    Sphere,
    Capsule,
    Box,
}

#[derive(Clone, Copy, Deserialize)]
pub struct ApproxBrush {
    #[serde(default)]
    pub fuel_bed: bool,
    pub enabled: bool,
    pub kind: BrushKind,
    pub shape: BrushShape,
    pub a: [f64; 3],
    pub b: [f64; 3],
    pub radius: f64,
    pub softness: f64,
    pub direction: [f64; 3],
    pub speed: f64,
    pub heat: Option<f64>,
    pub flicker: Option<f64>,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproxFlow {
    pub drag: f64,
    pub wind: [f64; 3],
    pub turbulence: f64,
    pub turbulence_scale: f64,
    pub buoyancy: f64,
    pub soot_weight: f64,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproxCombustion {
    pub linear_cooling: f64,
    pub radiative_cooling: f64,
    pub soot_yield: f64,
    pub soot_dissipation: f64,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproxShading {
    pub soot_extinction: f64,
    pub smoke_albedo: f64,
    pub fire_glow: f64,
    pub heat_floor: f64,
    pub exposure: f64,
    pub blue_strength: f64,
    pub kelvin_base: f64,
    pub kelvin_per_heat: f64,
}

#[derive(Deserialize)]
struct Show {
    sets: Vec<Vec<ApproxBrush>>,
    frames: Vec<usize>,
}

#[derive(Deserialize)]
pub(super) struct DecorProp {
    pub shape: BrushShape,
    pub a: [f64; 3],
    pub b: [f64; 3],
    pub radius: f64,
    pub rgb: [u8; 3],
}

pub(super) const MAX_DECOR_SPRITES: usize = APPROX_BED_SIZE * APPROX_BED_SIZE * 2 + 57;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Recipe {
    height: f64,
    embers: bool,
    brushes: Vec<ApproxBrush>,
    flow: ApproxFlow,
    combustion: ApproxCombustion,
    render: ApproxShading,
    show: Option<Show>,
    props: Vec<DecorProp>,
    #[serde(default)]
    coal_bed: bool,
}

static RECIPES: LazyLock<BTreeMap<String, Recipe>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../assets/approx-recipes.json"))
        .expect("Canvas recipe table")
});

#[derive(Clone, Copy, Default)]
struct Puff {
    position: [f32; 3],
    velocity: [f32; 3],
    age: f32,
    lifetime: f32,
    heat: f32,
    soot: f32,
    reaction: f32,
    radius: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ApproxLayer {
    Smoke,
    Flame,
    Blue,
    Ember,
}

/// World-space thermal sprites. Ember radius is in pixels. Blue scales the
/// projected, clamped flame radius by 0.7. Stops are in increasing radial order.
#[derive(Clone, Copy, Debug)]
pub struct ApproxPrimitive {
    pub layer: ApproxLayer,
    pub slot: usize,
    pub position: [f32; 3],
    pub radius: f32,
    pub stops: &'static [f32],
    pub colors: [[u8; 3]; 3],
    pub alpha: [f32; 3],
    pub radius_scale: f32,
}

fn coal_layout(source: &ApproxBrush) -> Vec<[f64; 5]> {
    let bed = APPROX_BED_SIZE as f64;
    let grain = |i: usize| {
        let n = (73.3 * i as f64 + 8.7).sin() * 43973.13;
        n - n.floor()
    };
    (0..APPROX_BED_SIZE * APPROX_BED_SIZE)
        .map(|i| {
            let size = (0.75 + 0.35 * grain(i + 1)) * source.b[0] / bed;
            let x = source.a[0]
                + (((i % APPROX_BED_SIZE) as f64 + 0.25 + 0.5 * grain(i)) / bed * 2. - 1.)
                    * source.b[0];
            let z = source.a[2]
                + (((i / APPROX_BED_SIZE) as f64 + 0.25 + 0.5 * grain(i + 5)) / bed * 2. - 1.)
                    * source.b[2];
            [
                x,
                source.a[1] + size * 0.15,
                z,
                size,
                0.4 + grain(i + 3) * 0.55,
            ]
        })
        .collect()
}

#[test]
fn canvas_coal_fixture() {
    let expected: Vec<[f64; 5]> =
        serde_json::from_str(include_str!("../../../assets/approx-coals.json")).unwrap();
    let state = ApproxState::new("brasier", DEFAULT_APPROX_SEED).unwrap();
    assert_eq!(expected.len(), state.coals.len());
    for (actual, expected) in state.coals.iter().zip(expected) {
        for (actual, expected) in actual.iter().zip(expected) {
            assert!((actual - expected).abs() < 1e-10);
        }
    }
}

#[derive(Clone)]
pub struct ApproxState {
    coals: Vec<[f64; 5]>,
    pub(crate) coal_heat: [f64; APPROX_BED_SIZE * APPROX_BED_SIZE],
    recipe: &'static Recipe,
    seed: u32,
    rng: u32,
    time: f64,
    show_step: usize,
    external_show: bool,
    paused: bool,
    puffs: [Option<Puff>; MAX_PUFFS],
    embers: [Option<Ember>; MAX_EMBERS],
    puff_cursor: usize,
    ember_cursor: usize,
    pub flow: ApproxFlow,
    pub combustion: ApproxCombustion,
    pub shading: ApproxShading,
    regime_strength: f64,
    pub domain_scale: f64,
    pub wet_bed: Option<[u8; APPROX_BED_SIZE * APPROX_BED_SIZE]>,
}

impl ApproxState {
    /// Starts with empty pools, like Canvas immediately after resetSimulation.
    pub fn new(recipe: &str, seed: u32) -> Result<Self, String> {
        let config = RECIPES
            .get(recipe)
            .ok_or_else(|| format!("Recette inconnue : {recipe}"))?;
        Ok(Self {
            recipe: config,
            coal_heat: [1.; APPROX_BED_SIZE * APPROX_BED_SIZE],
            coals: if config.coal_bed {
                coal_layout(&config.brushes[0])
            } else {
                Vec::new()
            },
            seed,
            rng: seed,
            time: 0.0,
            show_step: 0,
            external_show: false,
            paused: false,
            puffs: [None; MAX_PUFFS],
            embers: [None; MAX_EMBERS],
            puff_cursor: 0,
            ember_cursor: 0,
            flow: config.flow,
            combustion: config.combustion,
            shading: config.render,
            regime_strength: f64::from(crate::recipe::flame_regime(recipe)),
            domain_scale: 1.0,
            wet_bed: None,
        })
    }

    pub fn time(&self) -> f64 {
        self.time
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.paused = paused;
    }

    /// The Canvas engine has no reduced-motion branch; its simulation and
    /// particle primitives are identical for either preference.
    pub fn set_reduced_motion(&mut self, _reduced: bool) {}

    pub fn reset(&mut self) {
        self.wet_bed = None;
        self.puffs.fill(None);
        self.embers.fill(None);
        self.puff_cursor = 0;
        self.ember_cursor = 0;
        self.coal_heat.fill(1.);
        self.time = 0.0;
        self.show_step = 0;
        self.rng = self.seed;
    }

    pub fn set_recipe(&mut self, recipe: &str) -> Result<(), String> {
        let mut next = Self::new(recipe, self.seed)?;
        next.paused = self.paused;
        *self = next;
        Ok(())
    }

    pub(super) fn decor(&self) -> (&[[f64; 5]], &[DecorProp]) {
        (&self.coals, &self.recipe.props)
    }

    pub(crate) fn disable_bundled_show(&mut self) {
        self.external_show = true;
    }

    pub fn recipe_brushes(&self) -> &[ApproxBrush] {
        &self.recipe.brushes
    }

    /// One Canvas simulation tick. The Canvas scheduler always uses APPROX_DT.
    pub fn step(&mut self, dt: f64) {
        self.step_with_tools(dt, &[]);
    }

    pub(crate) fn step_with_tools(&mut self, dt: f64, tools: &[ApproxBrush]) {
        self.step_with_inputs(dt, &self.recipe.brushes, tools, self.flow.wind);
    }

    /// Integrate effective base brushes (e.g. after wet fuel) and transient
    /// brushes. Use the already sampled effective wind for an external gust.
    pub fn step_with_inputs(
        &mut self,
        dt: f64,
        base: &[ApproxBrush],
        transient: &[ApproxBrush],
        wind: [f64; 3],
    ) {
        if self.paused || !dt.is_finite() || dt <= 0.0 {
            return;
        }
        let show = match (&self.recipe.show, self.external_show) {
            (Some(show), false) => {
                let set = &show.sets[show.frames[self.show_step]];
                self.show_step = (self.show_step + 1).min(show.frames.len() - 1);
                set.as_slice()
            }
            _ => &[],
        };
        let brushes = || base.iter().chain(show).chain(transient);
        let height = self.recipe.height;
        for brush in brushes().filter(|brush| brush.enabled) {
            let count = match brush.kind {
                BrushKind::Fuel if base.len() + show.len() + transient.len() > 3 => 2,
                BrushKind::Fuel => 3,
                BrushKind::Heat => 1,
                _ => continue,
            };
            for _ in 0..count {
                let slot = self.puff_cursor;
                self.puff_cursor = (slot + 1) % MAX_PUFFS;
                if let Some(puff) = self.spawn_puff(brush) {
                    self.puffs[slot] = Some(puff);
                }
            }
            if self.recipe.embers && super::random(&mut self.rng) < 0.35 {
                let end = if brush.shape == BrushShape::Capsule {
                    brush.b
                } else {
                    brush.a
                };
                self.embers[self.ember_cursor] = Some(spawn_ember(
                    &mut self.rng,
                    brush.a,
                    end,
                    brush.radius,
                    height,
                ));
                self.ember_cursor = (self.ember_cursor + 1) % MAX_EMBERS;
            }
        }

        let flow = self.flow;
        let combustion = self.combustion;
        let drag = (-flow.drag.max(0.0) * dt).exp();
        let cooling = (-(combustion.linear_cooling * 0.45).max(0.2) * dt).exp();
        let soot_decay = (-(combustion.soot_dissipation * 0.6).max(0.1) * dt).exp();
        let reaction_decay = (-8.0 * dt).exp();
        let frequency = (flow.turbulence_scale * 0.45).max(0.5);
        let turbulence = flow.turbulence * 0.14 * height * 0.45;
        let t = self.time;
        for (i, slot) in self.puffs.iter_mut().enumerate() {
            let Some(puff) = slot else { continue };
            let age = f64::from(puff.age) + dt;
            if age >= f64::from(puff.lifetime) {
                *slot = None;
                continue;
            }
            let mut position = puff.position.map(f64::from);
            let mut velocity = puff.velocity.map(f64::from);
            let mut heat = f64::from(puff.heat);
            let mut soot = f64::from(puff.soot);
            let phase = position[1] * frequency;
            let acceleration = [
                wind[0] + (phase - t * 4.2 + i as f64 * 0.7).sin() * turbulence,
                wind[1] + heat * flow.buoyancy * 0.32 - soot * flow.soot_weight * 0.2,
                wind[2] + (phase - t * 3.7 + i as f64 * 1.1).cos() * turbulence,
            ];
            for axis in 0..3 {
                velocity[axis] = (velocity[axis] + acceleration[axis] * dt) * drag;
            }
            for brush in brushes().filter(|brush| {
                brush.enabled && matches!(brush.kind, BrushKind::Quench | BrushKind::Force)
            }) {
                let [x, y, z] = std::array::from_fn(|axis| position[axis] - brush.a[axis]);
                let distance2 = x * x + y * y + z * z;
                let reach = (brush.radius + brush.softness).max(height * 0.12);
                if distance2 > reach * reach {
                    continue;
                }
                let falloff = 1.0 - distance2.sqrt() / reach;
                if brush.kind == BrushKind::Quench {
                    heat *= (1.0 - falloff * 12.0 * dt).max(0.0);
                    soot = (soot + falloff * 0.6 * dt).min(2.0);
                } else {
                    for (component, direction) in velocity.iter_mut().zip(brush.direction) {
                        *component += direction * brush.speed * falloff * 6.0 * dt;
                    }
                }
            }
            for axis in 0..3 {
                position[axis] += velocity[axis] * dt;
            }
            if position[1] < 0.0 {
                position[1] = 0.0;
                velocity[1] = velocity[1].max(0.0);
            }
            if position[1] > height * self.domain_scale * 1.15 {
                *slot = None;
                continue;
            }
            let previous_heat = heat;
            heat *= cooling;
            heat /= (1.0 + 3.0 * combustion.radiative_cooling * 0.18 * heat * heat * heat * dt)
                .powf(1.0 / 3.0);
            soot =
                soot * soot_decay + (previous_heat - heat).max(0.0) * combustion.soot_yield * 0.85;
            puff.position = position.map(|x| x as f32);
            puff.velocity = velocity.map(|x| x as f32);
            puff.age = age as f32;
            puff.heat = heat as f32;
            puff.soot = soot as f32;
            puff.reaction = (f64::from(puff.reaction) * reaction_decay) as f32;
            puff.radius = (f64::from(puff.radius) + height * 0.055 * dt) as f32;
        }

        for (i, slot) in self.embers.iter_mut().enumerate() {
            let Some(ember) = slot else { continue };
            let age = f64::from(ember.age) + dt;
            if age >= f64::from(ember.lifetime) {
                *slot = None;
                continue;
            }
            ember.age = age as f32;
            let acceleration = [
                wind[0] + (t * 9.0 + i as f64).sin() * flow.turbulence * 0.12,
                flow.buoyancy * 0.14 - 0.18,
                wind[2] + (t * 8.3 + i as f64).cos() * flow.turbulence * 0.12,
            ];
            for ((velocity, position), acceleration) in ember
                .velocity
                .iter_mut()
                .zip(&mut ember.position)
                .zip(acceleration)
            {
                *velocity = (f64::from(*velocity) + acceleration * dt) as f32;
                *position = (f64::from(*position) + f64::from(*velocity) * dt) as f32;
            }
            if ember.position[1] < 0.0 {
                *slot = None;
            }
        }
        self.time += dt;
    }

    fn spawn_puff(&mut self, brush: &ApproxBrush) -> Option<Puff> {
        let mut rand = || super::random(&mut self.rng);
        let height = self.recipe.height;
        let mut position = brush.a;
        match brush.shape {
            BrushShape::Capsule => {
                let u = rand();
                for (axis, component) in position.iter_mut().enumerate() {
                    *component += (brush.b[axis] - brush.a[axis]) * u;
                }
            }
            BrushShape::Box => {
                for (component, extent) in position.iter_mut().zip(brush.b) {
                    *component += (rand() * 2.0 - 1.0) * extent;
                }
            }
            BrushShape::Sphere => {}
        }
        if let Some(bed) = self.wet_bed.as_ref().filter(|_| brush.fuel_bed) {
            let cell = |axis| {
                let fraction: f64 = (position[axis] - brush.a[axis]) / brush.b[axis] + 1.0;
                (fraction * APPROX_BED_SIZE as f64 / 2.0)
                    .floor()
                    .clamp(0.0, (APPROX_BED_SIZE - 1) as f64) as usize
            };
            if rand() * 255.0 >= f64::from(bed[cell(2) * APPROX_BED_SIZE + cell(0)]) {
                return None;
            }
        }
        let spread = brush.radius.max(height * 0.015);
        position[0] += (rand() * 2.0 - 1.0) * spread;
        position[1] = (position[1] + (rand() - 0.3) * spread * 0.6).max(0.0);
        position[2] += (rand() * 2.0 - 1.0) * spread;
        let velocity = [
            brush.direction[0] * brush.speed * 0.45 + (rand() - 0.5) * height * 0.2,
            brush.direction[1] * brush.speed * 0.45 + height * (0.18 + rand() * 0.25),
            brush.direction[2] * brush.speed * 0.45 + (rand() - 0.5) * height * 0.2,
        ];
        let flicker = 1.0 + (rand() - 0.5) * brush.flicker.unwrap_or(0.4);
        Some(Puff {
            position: position.map(|x| x as f32),
            velocity: velocity.map(|x| x as f32),
            age: 0.0,
            lifetime: (0.55 + rand() * 0.85) as f32,
            heat: (brush.heat.unwrap_or(0.85) * 1.45 * flicker).max(0.4) as f32,
            soot: (0.04 + self.combustion.soot_yield * 0.15) as f32,
            reaction: if brush.kind == BrushKind::Fuel {
                1.0
            } else {
                0.0
            },
            radius: (brush.radius * 1.25).max(height * 0.045) as f32,
        })
    }

    pub(super) fn world_height(&self) -> f64 {
        self.recipe.height
    }

    pub fn ground_glow(&self) -> f32 {
        (0.88 + 0.08 * (self.time * 11.3).sin() + 0.04 * (self.time * 23.1).sin()) as f32
    }

    /// Emits particle sprites in pool order, before camera sorting and clipping.
    pub fn primitives(&self) -> Vec<ApproxPrimitive> {
        let mut out = Vec::new();
        let shading = self.shading;
        for (slot, puff) in self.puffs.iter().enumerate() {
            let Some(puff) = puff else { continue };
            let life = 1.0 - f64::from(puff.age) / f64::from(puff.lifetime);
            let soot = f64::from(puff.soot);
            let heat = f64::from(puff.heat);
            let mut primitive = ApproxPrimitive {
                layer: ApproxLayer::Smoke,
                slot,
                position: puff.position,
                radius: puff.radius,
                stops: &[0.0, 1.0],
                colors: [[0; 3]; 3],
                alpha: [0.0; 3],
                radius_scale: 1.45,
            };
            let alpha = (soot * shading.soot_extinction * 0.025 * life).min(0.45);
            if soot >= 0.03 && alpha >= 0.01 {
                let shade = (28.0 + shading.smoke_albedo * 48.0).round();
                let lift = if shading.fire_glow > 0.0 {
                    (shading.fire_glow * 90.0 * life).round().min(60.0)
                } else {
                    0.0
                };
                primitive.colors = [
                    [
                        (shade + lift) as u8,
                        (shade + (lift * 0.45).round()) as u8,
                        shade as u8,
                    ],
                    [shade as u8; 3],
                    [0; 3],
                ];
                primitive.alpha[0] = css_alpha(alpha);
                out.push(primitive);
            }

            if heat <= shading.heat_floor * 0.7 && f64::from(puff.reaction) < 0.08 {
                continue;
            }
            let alpha = ((heat - shading.heat_floor * 0.65).max(0.0).powf(1.35)
                * shading.exposure
                * 0.14
                * life)
                .min(0.85);
            if heat > shading.heat_floor * 0.7 && alpha >= 0.01 {
                let kelvin = shading.kelvin_base + heat.max(0.0) * shading.kelvin_per_heat;
                let lut = ((kelvin - 800.0) / 5700.0).clamp(0.0, 1.0);
                let mut color = crate::cpu::chromaticity(800.0 + lut * 5700.0)
                    .map(|v| (v.max(0.0).powf(1.0 / 2.2) * 255.0).round() as u8);
                if self.regime_strength > 0. {
                    // Young particles approximate the flame base. Basic has no oxygen field.
                    let weight = self.regime_strength
                        * (1. - crate::cpu::smoothstep(0., 0.16, f64::from(puff.age)))
                        * (1. - crate::cpu::smoothstep(0., 0.16, soot))
                        * crate::cpu::smoothstep(0., 0.5, f64::from(puff.reaction));
                    for (ch, target) in color.iter_mut().zip([58., 130., 255.]) {
                        *ch = (f64::from(*ch) * (1. - weight) + target * weight).round() as u8;
                    }
                }
                let [r, g, b] = color;
                out.push(ApproxPrimitive {
                    layer: ApproxLayer::Flame,
                    stops: &[0.0, 0.5, 1.0],
                    colors: [
                        [r, g, b],
                        [
                            r,
                            (f64::from(g) * 0.65).round() as u8,
                            (f64::from(b) * 0.3).round() as u8,
                        ],
                        [r, 0, 0],
                    ],
                    alpha: [css_alpha(alpha), css_alpha(alpha * 0.42), 0.0],
                    radius_scale: 1.0,
                    ..primitive
                });
            }
            let blue = f64::from(puff.reaction) * shading.blue_strength;
            let age = f64::from(puff.age);
            if blue > 0.05 && age < 0.14 {
                out.push(ApproxPrimitive {
                    layer: ApproxLayer::Blue,
                    colors: [[60, 130, 255], [30, 80, 255], [0; 3]],
                    alpha: [
                        css_alpha((blue * 0.08 * (1.0 - age / 0.14)).min(0.45)),
                        0.0,
                        0.0,
                    ],
                    radius_scale: 0.7,
                    ..primitive
                });
            }
        }
        for (slot, ember) in self.embers.iter().enumerate() {
            let Some(ember) = ember else { continue };
            let life = 1.0 - f64::from(ember.age) / f64::from(ember.lifetime);
            out.push(ApproxPrimitive {
                layer: ApproxLayer::Ember,
                slot,
                position: ember.position,
                radius: (1.4 + life * 1.2) as f32,
                radius_scale: 1.0,
                stops: &[0.0],
                colors: [
                    [255, (110.0 + life * 110.0).round() as u8, 40],
                    [0; 3],
                    [0; 3],
                ],
                alpha: [css_alpha(life * 0.85), 0.0, 0.0],
            });
        }
        out
    }
}

fn css_alpha(value: f64) -> f32 {
    ((value * 1000.0).round() / 1000.0) as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    const RECIPES: [&str; 3] = ["bois", "torche", "brasier"];
    const LABELS: [&str; 8] = ["1", "10", "60", "300", "pause", "reset", "switch", "resume"];

    fn snapshot(state: &ApproxState) -> Vec<u32> {
        let mut words = vec![
            (state.time as f32).to_bits(),
            state.rng,
            state.puff_cursor as u32,
            state.ember_cursor as u32,
        ];
        for puff in state.puffs {
            words.push(puff.is_some() as u32);
            if let Some(p) = puff {
                words.extend(
                    p.position
                        .into_iter()
                        .chain(p.velocity)
                        .chain([p.age, p.lifetime, p.heat, p.soot, p.reaction, p.radius])
                        .map(f32::to_bits),
                );
            }
        }
        for ember in state.embers {
            words.push(ember.is_some() as u32);
            if let Some(e) = ember {
                words.extend(
                    e.position
                        .into_iter()
                        .chain(e.velocity)
                        .chain([e.age, e.lifetime])
                        .map(f32::to_bits),
                );
            }
        }
        words
    }

    fn trace(recipe: &str, seed: u32) -> Vec<Vec<u32>> {
        let mut state = ApproxState::new(recipe, seed).unwrap();
        let mut out = Vec::new();
        for step in 1..=300 {
            state.step(APPROX_DT);
            if [1, 10, 60, 300].contains(&step) {
                out.push(snapshot(&state));
            }
        }
        state.set_paused(true);
        state.step(APPROX_DT);
        out.push(snapshot(&state));
        state.reset();
        out.push(snapshot(&state));
        state
            .set_recipe(if recipe == "bois" { "torche" } else { "bois" })
            .unwrap();
        out.push(snapshot(&state));
        state.set_paused(false);
        state.step(APPROX_DT);
        out.push(snapshot(&state));
        out
    }

    #[test]
    fn regime_tints_only_young_reacting_puffs() {
        let mut state = ApproxState::new("bougie", DEFAULT_APPROX_SEED).unwrap();
        for _ in 0..60 {
            state.step(APPROX_DT);
        }
        state.regime_strength = 0.;
        let before = state.primitives();
        state.regime_strength = 1.;
        let after = state.primitives();
        assert_eq!(before.len(), after.len());
        let mut blue_bases = 0;
        for (a, b) in before.iter().zip(after) {
            assert_eq!(a.alpha, b.alpha);
            if a.colors != b.colors {
                let puff = state.puffs[a.slot].unwrap();
                assert!(a.layer == ApproxLayer::Flame && puff.age < 0.16 && puff.reaction > 0.);
                let [r, g, blue] = b.colors[0];
                blue_bases += usize::from(blue > r && blue > g && blue > a.colors[0][2]);
            }
        }
        println!("{blue_bases} young blue-dominant flame sprites at step 60");
        assert!(blue_bases > 0);
    }

    #[test]
    fn canvas_particle_fixture() {
        let reference: Vec<Vec<Vec<u32>>> =
            serde_json::from_str(include_str!("../../../assets/approx-fixture.json")).unwrap();
        for (recipe, expected) in RECIPES.into_iter().zip(&reference) {
            for ((actual, expected), label) in trace(recipe, DEFAULT_APPROX_SEED)
                .iter()
                .zip(expected)
                .zip(LABELS)
            {
                assert_eq!(actual.len(), expected.len(), "{recipe} {label}");
                for (i, (actual, expected)) in actual.iter().zip(expected).enumerate() {
                    assert_eq!(actual, expected, "{recipe} {label} word {i}");
                }
                println!("{recipe} {label}: {} f32/state words match", actual.len());
            }
        }
        assert_ne!(trace("bois", DEFAULT_APPROX_SEED ^ 1)[0], reference[0][0]);
        println!("negative seed: Bois step 1 differs");
        assert_ne!(trace("torche", DEFAULT_APPROX_SEED)[0], reference[0][0]);
        println!("negative recipe: Torche differs from Bois at step 1");
    }
}
