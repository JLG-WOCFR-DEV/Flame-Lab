//! CPU grimoire. Each voice is sampled on the simulation clock.
use crate::{
    cpu::brushes::distance,
    recipe::{Brush, Kind, Shape, Solid},
};
use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;

type Vec3 = [f64; 3];
const UP: Vec3 = [0., 1., 0.];
const MARGIN: f64 = 0.12;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SpellId {
    Boule,
    Mur,
    Cercle,
    Tourbillon,
    Souffle,
    Etouffement,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct SpellAim {
    pub origin: Vec3,
    pub point: Vec3,
}

pub struct SpellSpace<'a> {
    pub min: Vec3,
    pub max: Vec3,
    pub solids: &'a [Solid],
}

fn add(p: Vec3, d: Vec3, s: f64) -> Vec3 {
    std::array::from_fn(|i| p[i] + d[i] * s)
}

impl SpellSpace<'_> {
    fn solid(&self, p: Vec3) -> f64 {
        self.solids
            .iter()
            .map(|s| distance(s.shape, s.a, s.b, s.radius, p))
            .fold(f64::INFINITY, f64::min)
    }

    fn clearance(&self, p: Vec3) -> f64 {
        (0..3).fold(self.solid(p), |d, i| {
            d.min(p[i] - self.min[i]).min(self.max[i] - p[i])
        })
    }

    fn target(&self, p: Vec3) -> Vec3 {
        std::array::from_fn(|i| (self.max[i] - MARGIN).min(p[i].max(self.min[i] + MARGIN)))
    }

    fn launch(&self, p: Vec3, d: Vec3, clearance: f64) -> Result<Vec3, &'static str> {
        let lo = self.min.map(|v| v + MARGIN);
        let hi = self.max.map(|v| v - MARGIN);
        let mut start: f64 = 0.;
        if (0..3).all(|i| p[i] > lo[i] && p[i] < hi[i]) {
            start = 0.6;
        } else {
            let mut end = f64::INFINITY;
            for i in 0..3 {
                if d[i].abs() < 1e-12 {
                    if p[i] <= lo[i] || p[i] >= hi[i] {
                        return Err("La visée ne traverse pas le domaine.");
                    }
                    continue;
                }
                let a = (lo[i] - p[i]) / d[i];
                let b = (hi[i] - p[i]) / d[i];
                start = start.max(a.min(b));
                end = end.min(a.max(b));
            }
            if start >= end {
                return Err("La visée ne traverse pas le domaine.");
            }
        }
        for _ in 0..200 {
            let at = add(p, d, start);
            if self.clearance(at) >= clearance {
                return Ok(at);
            }
            start += 0.02;
        }
        Err("Aucun point de départ dégagé sur la visée.")
    }

    fn ray(&self, p: Vec3, d: Vec3, radius: f64, range: f64) -> f64 {
        let mut previous = 0.;
        let mut s: f64 = 0.02;
        loop {
            let at = s.min(range);
            if self.clearance(add(p, d, at)) < radius {
                let (mut lo, mut hi) = (previous, at);
                for _ in 0..20 {
                    let mid = (lo + hi) / 2.;
                    if self.clearance(add(p, d, mid)) < radius {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                return lo;
            }
            if at >= range {
                return range;
            }
            previous = at;
            s += 0.02;
        }
    }

    fn fit_wall(&self, c: Vec3, right: Vec3) -> f64 {
        let mut half: f64 = 1.25;
        for i in [0, 2] {
            if right[i].abs() >= 1e-12 {
                half = half.min(
                    (c[i] - (self.min[i] + MARGIN + 0.1)).min(self.max[i] - (MARGIN + 0.1) - c[i])
                        / right[i].abs(),
                );
            }
        }
        let mut s = 0.;
        while s <= half {
            if self
                .solid(add(c, right, s))
                .min(self.solid(add(c, right, -s)))
                < 0.1
            {
                return s - 0.02;
            }
            s += 0.02;
        }
        half
    }

    fn fit_circle(&self, c: Vec3, wanted: f64, margin: f64, clear: f64) -> f64 {
        let radius = [0, 2].into_iter().fold(wanted, |r, i| {
            r.min(c[i] - self.min[i] - margin)
                .min(self.max[i] - margin - c[i])
        });
        let mut r = 0.;
        while r <= radius {
            for i in 0..32 {
                let angle = TAU * f64::from(i) / 32.;
                if self.solid([c[0] + r * angle.cos(), c[1], c[2] + r * angle.sin()]) < clear {
                    return r - 0.02;
                }
            }
            r += 0.02;
        }
        radius
    }
}

fn brush(id: impl Into<String>, a: Vec3, radius: f64, softness: f64) -> Brush {
    Brush {
        id: id.into(),
        kind: Kind::Fuel,
        shape: Shape::Sphere,
        enabled: true,
        a,
        b: [0.; 3],
        radius,
        softness,
        direction: UP,
        speed: 0.,
        velocity_response: 0.,
        fuel_rate: 6.,
        heat: 0.8,
        strength: 0.,
        flicker: 0.4,
    }
}

#[derive(Clone, Copy)]
enum Motion {
    Still,
    Flight { direction: Vec3, distance: f64 },
    Circle { phase: f64, reach: f64 },
    Whirl { reach: f64 },
}

#[derive(Clone)]
struct Voice {
    start: u64,
    hold: u64,
    stop: u64,
    attack: u64,
    motion: Motion,
    brushes: Vec<Brush>,
}

impl Voice {
    fn sample(&self, k: u64, dt: f64, out: &mut Vec<Brush>) {
        if k < self.start || k >= self.stop {
            return;
        }
        let rise = if self.attack == 0 {
            1.
        } else {
            ((k + 1 - self.start) as f64 / self.attack as f64).min(1.)
        };
        let fall = if k < self.hold {
            1.
        } else {
            (self.stop - k) as f64 / (self.stop - self.hold) as f64
        };
        let gain = rise.min(fall);
        for (i, template) in self.brushes.iter().enumerate() {
            let mut b = template.clone();
            let seconds = k as f64 * dt;
            match self.motion {
                Motion::Still => (),
                Motion::Flight {
                    direction,
                    distance,
                } => {
                    let travel = 8. * dt;
                    b.a = add(template.a, direction, distance.min(travel * k as f64));
                    b.b = add(template.a, direction, distance.min(travel * (k + 1) as f64));
                }
                Motion::Circle { phase, reach } => {
                    let sign = if i == 0 { 1. } else { -1. };
                    let angle = |s| TAU * (phase + 2.5 * s);
                    let head = |at: f64| add(template.a, [at.cos(), 0., at.sin()], reach * sign);
                    let at = angle(seconds);
                    b.a = head(angle((seconds - dt).max(0.)));
                    b.b = head(at);
                    b.direction = [-sign * at.sin(), 0., sign * at.cos()];
                    b.speed = 0.3 * (TAU * 2.5 * reach);
                }
                Motion::Whirl { reach } => {
                    let angle = TAU * (0.5 * k as f64 * dt + i as f64 / 4.);
                    let (s, c) = angle.sin_cos();
                    b.a = add(template.a, [c, 0., s], reach);
                    b.b = add(template.b, [c, 0., s], reach);
                    b.direction = [-s, 0., c];
                }
            }
            b.fuel_rate *= gain;
            b.heat *= gain;
            b.strength *= gain;
            out.push(b);
        }
    }
}

fn compile(
    id: SpellId,
    aim: SpellAim,
    space: SpellSpace<'_>,
    dt: f64,
) -> Result<Vec<Voice>, &'static str> {
    let v = std::array::from_fn::<_, 3, _>(|i| aim.point[i] - aim.origin[i]);
    let length = v[0].hypot(v[1]).hypot(v[2]);
    if length < 1e-6 {
        return Err("Visée sans direction.");
    }
    let d = v.map(|v| v / length);
    let flat = d[0].hypot(d[2]);
    let right = if flat > 1e-6 {
        [-d[2] / flat, 0., d[0] / flat]
    } else {
        [0., 0., 1.]
    };
    let mut c = space.target(aim.point);
    c[1] = space.min[1];
    let steps = |s: f64| (s / dt).round() as u64;
    let voice = |hold, attack, release, motion, brushes| Voice {
        start: 0,
        hold: steps(hold).max(1),
        stop: steps(hold).max(1) + steps(release),
        attack: steps(attack),
        motion,
        brushes,
    };
    Ok(match id {
        SpellId::Boule => {
            let launch = space.launch(aim.origin, d, 0.1)?;
            let distance = space.ray(launch, d, 0.1, 12.);
            let flight = ((distance / (8. * dt)).ceil() as u64).max(1);
            let impact = add(launch, d, distance);
            let ball = Brush {
                shape: Shape::Capsule,
                b: launch,
                fuel_rate: 40.,
                heat: 1.1,
                speed: 8.,
                velocity_response: 20.,
                direction: d,
                flicker: 0.3,
                ..brush("sort-boule", launch, 0.1, 0.06)
            };
            let h = space.max[1] - space.min[1];
            let mut blast = vec![Brush {
                fuel_rate: 20.,
                heat: 1.15,
                flicker: 0.1,
                ..brush("sort-boule-impact-chaud", impact, h * 0.065, h * 0.03)
            }];
            for (i, signs) in [[1., 1., 1.], [1., -1., -1.], [-1., 1., -1.], [-1., -1., 1.]]
                .into_iter()
                .enumerate()
            {
                let dir = signs.map(|v| v / 3_f64.sqrt());
                blast.push(Brush {
                    kind: Kind::Force,
                    direction: dir,
                    strength: h * 12.,
                    ..brush(
                        format!("sort-boule-impact-force-{i}"),
                        add(impact, dir, h * 0.05),
                        h * 0.09,
                        h * 0.06,
                    )
                });
            }
            vec![
                Voice {
                    start: 0,
                    hold: flight,
                    stop: flight,
                    attack: steps(0.05),
                    motion: Motion::Flight {
                        direction: d,
                        distance,
                    },
                    brushes: vec![ball],
                },
                Voice {
                    start: flight,
                    hold: flight + steps(0.15),
                    stop: flight + 2 * steps(0.15),
                    attack: steps(0.03),
                    motion: Motion::Still,
                    brushes: blast,
                },
            ]
        }
        SpellId::Mur => {
            c[1] += 0.08;
            let half = space.fit_wall(c, right);
            if 2. * half < 0.6 {
                return Err("Pas la place pour un mur de flammes ici.");
            }
            let at = |i| add(c, right, -half + (2. * half * f64::from(i)) / 3.);
            let brushes = (0..3)
                .map(|i| Brush {
                    shape: Shape::Capsule,
                    b: at(i + 1),
                    fuel_rate: 14.,
                    heat: 0.9,
                    speed: 0.6,
                    velocity_response: 6.,
                    flicker: 0.6,
                    ..brush(format!("sort-mur-{i}"), at(i), 0.1, 0.06)
                })
                .collect();
            vec![voice(6., 0.4, 0.6, Motion::Still, brushes)]
        }
        SpellId::Cercle => {
            c[1] += 0.12;
            let reach = space.fit_circle(c, 0.6, MARGIN + 0.07, 0.07);
            if reach < 0.2 {
                return Err("Pas la place pour un cercle de feu ici.");
            }
            let phase = if flat > 1e-6 {
                (d[2] / flat).atan2(d[0] / flat) / TAU
            } else {
                0.
            };
            let brushes = ["a", "b"]
                .map(|name| Brush {
                    shape: Shape::Capsule,
                    b: c,
                    fuel_rate: 30.,
                    heat: 0.9,
                    velocity_response: 8.,
                    flicker: 0.3,
                    ..brush(format!("sort-cercle-{name}"), c, 0.07, 0.04)
                })
                .to_vec();
            vec![voice(
                4.,
                0.15,
                0.3,
                Motion::Circle { phase, reach },
                brushes,
            )]
        }
        SpellId::Tourbillon => {
            let foot = add(c, UP, 0.1);
            let reach = space.fit_circle(foot, 0.35, MARGIN, 0.);
            if reach < 0.2 {
                return Err("Pas la place pour un tourbillon ici.");
            }
            let fuel = Brush {
                fuel_rate: 16.,
                heat: 0.9,
                speed: 0.8,
                velocity_response: 4.,
                flicker: 0.5,
                ..brush("sort-tourbillon-foyer", foot, 0.15, 0.08)
            };
            let top = add(c, UP, 1.4_f64.min(0.6 * (space.max[1] - space.min[1])));
            let lobes = (0..4)
                .map(|i| Brush {
                    kind: Kind::Force,
                    shape: Shape::Capsule,
                    b: top,
                    strength: 8.,
                    fuel_rate: 0.,
                    heat: 0.,
                    flicker: 0.,
                    ..brush(format!("sort-tourbillon-lobe-{i}"), foot, 0.22, 0.15)
                })
                .collect();
            vec![
                voice(5., 0.5, 0.8, Motion::Still, vec![fuel]),
                voice(5., 0.5, 0.8, Motion::Whirl { reach }, lobes),
            ]
        }
        SpellId::Souffle => {
            let mouth = space.launch(aim.origin, d, 0.06)?;
            let length = space.ray(mouth, d, 0.05, 1.2);
            if length < 0.3 {
                return Err("Le souffle bute tout de suite sur un obstacle.");
            }
            let mut brushes = vec![Brush {
                kind: Kind::Heat,
                heat: 1.2,
                fuel_rate: 0.,
                flicker: 0.,
                ..brush("sort-souffle-allumage", mouth, 0.06, 0.03)
            }];
            let at = |i: usize| add(mouth, d, length * i as f64 / 3.);
            for (i, r) in [0.05, 0.1, 0.16].into_iter().enumerate() {
                brushes.push(Brush {
                    shape: Shape::Capsule,
                    b: at(i + 1),
                    fuel_rate: 30.,
                    heat: 0.,
                    speed: 4.,
                    velocity_response: 10.,
                    direction: d,
                    flicker: 0.3,
                    ..brush(format!("sort-souffle-{i}"), at(i), r, 0.05)
                });
            }
            brushes.push(Brush {
                kind: Kind::Force,
                direction: d,
                strength: 12.,
                fuel_rate: 0.,
                heat: 0.,
                flicker: 0.,
                ..brush(
                    "sort-souffle-force",
                    add(mouth, d, 0.5_f64.min(length / 2.)),
                    0.35,
                    0.2,
                )
            });
            vec![voice(1.5, 0.1, 0.25, Motion::Still, brushes)]
        }
        SpellId::Etouffement => {
            let c = space.target(aim.point);
            let pull = [c[0], (space.max[1] - MARGIN).min(c[1] + 0.45), c[2]];
            vec![voice(
                2.5,
                0.2,
                0.4,
                Motion::Still,
                vec![
                    Brush {
                        kind: Kind::Quench,
                        strength: 10.,
                        fuel_rate: 0.,
                        heat: 0.,
                        flicker: 0.,
                        ..brush("sort-etouffement", c, 0.45, 0.2)
                    },
                    Brush {
                        kind: Kind::Force,
                        strength: 9.,
                        direction: [0., -1., 0.],
                        fuel_rate: 0.,
                        heat: 0.,
                        flicker: 0.,
                        ..brush("sort-etouffement-rabat", pull, 0.4, 0.2)
                    },
                ],
            )]
        }
    })
}

#[derive(Clone)]
struct Cast {
    step: u64,
    end: u64,
    slots: usize,
    voices: Vec<Voice>,
}

#[derive(Clone, Default)]
pub struct SpellBook {
    entries: [Option<Cast>; 2],
    ready_at: [u64; 6],
}

impl SpellBook {
    pub fn cast(
        &mut self,
        id: SpellId,
        aim: SpellAim,
        step: u64,
        room: usize,
        space: SpellSpace<'_>,
        dt: f64,
    ) -> Result<usize, &'static str> {
        let (slots, cooldown) =
            [(5, 1.5), (3, 8.), (2, 5.), (5, 8.), (5, 3.), (2, 5.)][id as usize];
        if step < self.ready_at[id as usize] {
            return Err("Le sort se recharge.");
        }
        if !aim
            .origin
            .into_iter()
            .chain(aim.point)
            .all(|v| ((v * 128.) as f32).is_finite())
            || dt != crate::sim::SIMULATION_DT
        {
            return Err("Visée ou pas de temps invalide.");
        }
        let voices = compile(id, aim, space, dt)?;
        if slots > room.min(8) {
            return Err("Pas assez de places pour le sort.");
        }
        for entry in &mut self.entries {
            if entry
                .as_ref()
                .is_some_and(|cast| step < cast.step || step >= cast.end)
            {
                *entry = None;
            }
        }
        let mut replaced = 0;
        loop {
            let busy: usize = self.entries.iter().flatten().map(|cast| cast.slots).sum();
            if busy + slots <= room.min(8)
                && let Some(entry) = self.entries.iter_mut().find(|entry| entry.is_none())
            {
                let duration = voices.iter().map(|voice| voice.stop).max().unwrap();
                *entry = Some(Cast {
                    step,
                    end: step.saturating_add(duration),
                    slots,
                    voices,
                });
                self.ready_at[id as usize] = step.saturating_add((cooldown / dt).round() as u64);
                return Ok(replaced);
            }
            let oldest = self
                .entries
                .iter_mut()
                .filter(|entry| entry.is_some())
                .min_by_key(|entry| entry.as_ref().unwrap().step)
                .unwrap();
            *oldest = None;
            replaced += 1;
        }
    }

    pub fn sample(&self, step: u64, out: &mut Vec<Brush>) {
        let mut entries = self.entries.each_ref().map(Option::as_ref);
        if matches!(entries, [Some(a), Some(b)] if a.step > b.step) {
            entries.swap(0, 1);
        }
        for cast in entries
            .into_iter()
            .flatten()
            .filter(|cast| step >= cast.step && step < cast.end)
        {
            for voice in &cast.voices {
                voice.sample(step - cast.step, crate::sim::SIMULATION_DT, out);
            }
        }
    }
}
