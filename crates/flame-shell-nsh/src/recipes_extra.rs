//! Pack 2 : Trois recettes physiques supplémentaires (Tornade de feu, Chalumeau bleu, Explosion)
//! construites au-dessus de `flame_core::recipe::Recipe` sans toucher au catalogue gelé.

use flame_core::recipe::{self, Brush, Kind, Recipe, Shape};
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExtraRecipe {
    Tornade,
    Chalumeau,
    Explosion,
}

impl ExtraRecipe {
    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "tornade" => Some(Self::Tornade),
            "chalumeau" => Some(Self::Chalumeau),
            "explosion" => Some(Self::Explosion),
            _ => None,
        }
    }
}

fn scale_num(obj: &mut Value, key: &str, factor: f64, min: f64, max: f64) {
    if let Some(map) = obj.as_object_mut()
        && let Some(v) = map.get(key).and_then(Value::as_f64)
    {
        map.insert(key.into(), json!((v * factor).clamp(min, max)));
    }
}

fn set_val(obj: &mut Value, key: &str, val: Value) {
    if let Some(map) = obj.as_object_mut() {
        map.insert(key.into(), val);
    }
}

/// Charge l’une des 10 recettes natives ou l’une des 3 recettes signature NSH.
pub fn load_recipe(id: &str) -> Result<Recipe, String> {
    let Some(extra) = ExtraRecipe::from_id(id) else {
        return recipe::native(id);
    };
    match extra {
        ExtraRecipe::Tornade => build_tornade(),
        ExtraRecipe::Chalumeau => build_chalumeau(),
        ExtraRecipe::Explosion => build_explosion(),
    }
}

fn build_tornade() -> Result<Recipe, String> {
    let mut rec = recipe::native("bois")?;
    let r = 0.24;
    let y = 0.14;
    let template = rec
        .brushes
        .iter()
        .find(|b| b.kind == Kind::Fuel)
        .cloned()
        .ok_or("foyer Bois absent")?;
    rec.brushes.clear();
    for i in 0..4 {
        let ang = (i as f64) * std::f64::consts::FRAC_PI_2;
        let mut b = template.clone();
        b.id = format!("tornade-{i}");
        b.shape = Shape::Sphere;
        b.a = [r * ang.cos(), y, r * ang.sin()];
        b.b = b.a;
        b.radius = 0.16;
        b.fuel_rate = 3.2;
        b.heat = 1.65;
        let dir = [-ang.sin() * 0.65, 0.76, ang.cos() * 0.65];
        let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
        b.direction = [dir[0] / len, dir[1] / len, dir[2] / len];
        b.speed = 4.2;
        b.velocity_response = 18.0;
        rec.brushes.push(b);
    }
    scale_num(&mut rec.flow, "buoyancy", 1.45, 0.5, 18.0);
    scale_num(&mut rec.flow, "vorticity", 1.55, 0.0, 12.0);
    scale_num(&mut rec.flow, "turbulence", 1.25, 0.0, 4.0);
    set_val(&mut rec.flow, "wind", json!([0.0, 0.0, 0.0]));
    Ok(rec)
}

fn build_chalumeau() -> Result<Recipe, String> {
    let mut rec = recipe::native("lance")?;
    for b in &mut rec.brushes {
        if b.kind == Kind::Fuel {
            b.fuel_rate = (b.fuel_rate * 1.15).min(80.0);
            b.heat = (b.heat * 1.35).min(3.5);
        }
    }
    scale_num(&mut rec.combustion, "sootYield", 0.14, 0.02, 2.0);
    scale_num(&mut rec.combustion, "burnRate", 1.45, 0.5, 14.0);
    scale_num(&mut rec.flow, "buoyancy", 0.45, 0.5, 12.0);
    set_val(&mut rec.render, "blueStrength", json!(2.2));
    set_val(&mut rec.render, "blueColor", json!([0.16, 0.58, 1.0]));
    set_val(&mut rec.render, "blueSootCut", json!(0.45));
    Ok(rec)
}

fn build_explosion() -> Result<Recipe, String> {
    let mut rec = recipe::native("brasier")?;
    for b in &mut rec.brushes {
        if b.kind == Kind::Fuel {
            b.fuel_rate *= 0.25;
        }
    }
    scale_num(&mut rec.flow, "buoyancy", 1.35, 0.5, 16.0);
    scale_num(&mut rec.combustion, "sootYield", 1.35, 0.1, 2.5);
    scale_num(&mut rec.flow, "vorticity", 1.35, 0.0, 10.0);
    Ok(rec)
}

/// Génère une impulsion de boule de feu explosive (pour le bouton Détoner / X).
pub fn detonation_brushes(phase: f64) -> Vec<Brush> {
    let envelope = (1.0 - phase).clamp(0.0, 1.0);
    if envelope <= 0.01 {
        return Vec::new();
    }
    let radius = 0.28 + 0.34 * phase;
    let Ok(base_rec) = recipe::native("bois") else {
        return Vec::new();
    };
    let Some(mut b) = base_rec.brushes.into_iter().find(|b| b.kind == Kind::Fuel) else {
        return Vec::new();
    };
    b.id = "detonation-core".into();
    b.shape = Shape::Sphere;
    b.a = [0.0, 0.32 + 0.35 * phase, 0.0];
    b.b = b.a;
    b.radius = radius;
    b.softness = 0.16;
    b.fuel_rate = 24.0 * envelope;
    b.heat = 2.6 * envelope;
    b.direction = [0.0, 1.0, 0.0];
    b.speed = 7.5 * envelope;
    b.velocity_response = 24.0;
    vec![b]
}

/// Crée un pinceau de poudre chimique temporaire à la position 3D visée par la souris.
pub fn chemical_brush(point: [f64; 3]) -> Option<Brush> {
    let base_rec = recipe::native("bois").ok()?;
    let mut b = base_rec.brushes.into_iter().find(|b| b.kind == Kind::Fuel)?;
    b.id = "poudre-chimique".into();
    b.shape = Shape::Sphere;
    b.a = point;
    b.b = point;
    b.radius = 0.15;
    b.softness = 0.09;
    b.fuel_rate = 5.5;
    b.heat = 1.45;
    b.direction = [0.0, 1.0, 0.0];
    b.speed = 1.8;
    b.velocity_response = 12.0;
    Some(b)
}
