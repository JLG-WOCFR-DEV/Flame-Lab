//! CPU-only scene admission and canonical serialization.
use serde_json::{Map, Value, json, value::RawValue};
use std::collections::{BTreeMap, HashSet};
use std::fmt::{self, Write};

pub const MAX_JSON_UNITS: usize = 16_384;
pub const MAX_SLOT_JSON_UNITS: usize = MAX_JSON_UNITS + 160;
pub const SCENE_VERSION: u32 = 2;
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DocumentError {
    pub code: &'static str,
    pub path: String,
}
impl DocumentError {
    fn new(code: &'static str, path: &str) -> Self {
        Self {
            code,
            path: path.into(),
        }
    }
}
impl fmt::Display for DocumentError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({})", self.code, self.path)
    }
}
impl std::error::Error for DocumentError {}
type Result<T> = std::result::Result<T, DocumentError>;
type Object<'a> = BTreeMap<String, &'a RawValue>;
type Canonical = Map<String, Value>;

/// Private construction keeps serialization and recipe application on the validated path.
#[derive(Clone, Debug, PartialEq)]
pub struct SceneDocument(Value);
impl SceneDocument {
    pub fn value(&self) -> &Value {
        &self.0
    }
    pub fn serialize(&self) -> String {
        self.0.to_string()
    }
    pub fn with_view(
        &self,
        tier: crate::grid::Tier,
        pose: &crate::render::CameraPose,
    ) -> Result<Self> {
        let mut next = self.0.clone();
        next["tier"] = json!(tier);
        next["camera"] = json!(pose);
        parse(&next.to_string())
    }
    pub fn preset(&self) -> &str {
        self.0["preset"].as_str().unwrap()
    }
    pub fn tier(&self) -> crate::grid::Tier {
        self.0["tier"].as_str().unwrap().parse().unwrap()
    }

    pub fn moved_decor(&self) -> Option<&'static crate::scene::StudioDecor> {
        crate::scene::studio_decors().iter().find(|decor| {
            decor.preset == self.preset()
                && self.0["obstacles"]
                    .get(format!("decor-{}", decor.id))
                    .is_some()
        })
    }
}

fn object<'a>(
    raw: &'a RawValue,
    path: &str,
    allowed: impl Fn(&str) -> bool,
    required: &[&str],
) -> Result<Object<'a>> {
    if !raw.get().starts_with('{') {
        return Err(DocumentError::new("object-required", path));
    }
    // RawValue delays numeric conversion until a schema path is known.
    let map: Object =
        serde_json::from_str(raw.get()).map_err(|_| DocumentError::new("unknown-key", path))?;
    if map.keys().any(|k| !allowed(k)) {
        return Err(DocumentError::new("unknown-key", path));
    }
    for k in required {
        if !map.contains_key(*k) {
            return Err(DocumentError::new("required-key", &format!("{path}.{k}")));
        }
    }
    Ok(map)
}
fn record<'a>(
    raw: &'a RawValue,
    path: &str,
    allowed: &[&str],
    required: &[&str],
) -> Result<Object<'a>> {
    object(raw, path, |k| allowed.contains(&k), required)
}
fn string(raw: &RawValue) -> Option<String> {
    serde_json::from_str(raw.get()).ok()
}
fn numeric(raw: &RawValue) -> Option<f64> {
    raw.get().parse::<f64>().ok().filter(|v| v.is_finite())
}
fn number(raw: &RawValue, path: &str, min: f64, max: f64) -> Result<f64> {
    let v = numeric(raw).ok_or_else(|| DocumentError::new("finite-number-required", path))?;
    if !(min..=max).contains(&v) {
        return Err(DocumentError::new("out-of-range", path));
    }
    Ok(v)
}
// All canonical values are bounded. Integers (including -0 and 1e0) also
// need the integer JSON representation consumed by the frozen u8 parameters.
fn decimal(n: f64) -> Value {
    if n.fract() == 0. {
        Value::from(n as i64)
    } else {
        json!(n)
    }
}
fn triple<'a>(raw: &'a RawValue, path: &str, code: &'static str) -> Result<[&'a RawValue; 3]> {
    serde_json::from_str(raw.get()).map_err(|_| DocumentError::new(code, path))
}
fn vector(raw: &RawValue, path: &str, min: f64, max: f64) -> Result<[f64; 3]> {
    let items = triple(raw, path, "vec3-required")?;
    let mut out = [0.; 3];
    for (i, item) in items.iter().enumerate() {
        out[i] = number(item, &format!("{path}[{i}]"), min, max)?;
    }
    Ok(out)
}
/// Bit-exact port of V8's `Math.hypot` (builtins/math.tq): scale by the
/// largest magnitude, then a Kahan-compensated sum of squares. The studio
/// reader decides admission with `Math.hypot`, so chained binary `hypot`
/// calls would round differently at the `1e-6` boundary.
pub fn js_hypot3(v: [f64; 3]) -> f64 {
    let mut max = 0f64;
    let mut one_nan = false;
    for x in v {
        let a = x.abs();
        if a.is_nan() {
            one_nan = true;
        } else if a > max {
            max = a;
        }
    }
    if max == f64::INFINITY {
        return f64::INFINITY;
    }
    if one_nan {
        return f64::NAN;
    }
    if max == 0. {
        return 0.;
    }
    let (mut sum, mut compensation) = (0f64, 0f64);
    for x in v {
        let n = x.abs() / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}
fn length(v: [f64; 3]) -> f64 {
    js_hypot3(v)
}

#[derive(Clone, Copy)]
enum Limit {
    Number(f64, f64),
    Integer(f64, f64),
    Vector(f64, f64),
}
use Limit::{Integer, Number, Vector};
type Rule = (&'static str, Limit);
const COMBUSTION: &[Rule] = &[
    ("burnRate", Number(0., 100.)),
    ("ignitionHeat", Number(0., 4.)),
    ("ignitionWidth", Number(0.001, 4.)),
    ("heatRelease", Number(0., 10.)),
    ("sootYield", Number(0., 4.)),
    ("radiativeCooling", Number(0., 10.)),
    ("linearCooling", Number(0., 20.)),
    ("sootOxidation", Number(0., 100.)),
    ("sootOxidationHeat", Number(0., 4.)),
    ("sootOxidationFuelCut", Number(0.001, 4.)),
    ("sootDissipation", Number(0., 20.)),
    ("fuelDissipation", Number(0., 20.)),
    ("expansion", Number(0., 10.)),
    ("oxygenDemand", Number(0., 8.)),
    ("sootFormation", Number(0., 50.)),
    ("oxygenMix", Number(0., 20.)),
];
const FLOW: &[Rule] = &[
    ("buoyancy", Number(0., 50.)),
    ("sootWeight", Number(0., 10.)),
    ("vorticity", Number(0., 5.)),
    ("vorticityFlameBoost", Number(0., 10.)),
    ("turbulence", Number(0., 50.)),
    ("turbulenceScale", Number(0.01, 200.)),
    ("turbulenceRise", Number(-20., 20.)),
    ("drag", Number(0., 20.)),
    ("wind", Vector(-50., 50.)),
    ("confinementHeatMin", Number(0., 4.)),
    ("confinementHeatMax", Number(0., 4.)),
    ("confinementSourceCut", Number(0., 1.)),
    ("confinementFloor", Number(0., 5.)),
    ("viscosity", Number(0., 0.1)),
    ("viscosityHeat", Number(0., 20.)),
    ("spongeSide", Number(0., 50.)),
    ("spongeTop", Number(0., 50.)),
    ("spongeCells", Number(0., 32.)),
];
const RENDER: &[Rule] = &[
    ("exposure", Number(0., 20.)),
    ("kelvinBase", Number(0., 20_000.)),
    ("kelvinPerHeat", Number(0., 10_000.)),
    ("heatFloor", Number(0., 4.)),
    ("emissionGamma", Number(0.1, 8.)),
    ("gasGlow", Number(0., 100.)),
    ("blueStrength", Number(0., 50.)),
    ("blueColor", Vector(0., 1.)),
    ("blueSootCut", Number(0.001, 4.)),
    ("sootExtinction", Number(0., 200.)),
    ("smokeAlbedo", Number(0., 1.)),
    ("anisotropy", Number(-0.95, 0.95)),
    ("raySteps", Integer(48., 128.)),
    ("lightSteps", Integer(1., 64.)),
    ("emptySpaceSkip", Integer(0., 1.)),
    ("detailAmplitude", Number(0., 8.)),
    ("detailScale", Number(0.01, 200.)),
    ("detailRise", Number(-20., 20.)),
    ("lightDirection", Vector(-1., 1.)),
    ("lightColor", Vector(0., 10.)),
    ("ambientColor", Vector(0., 10.)),
    ("renderScale", Number(0.5, 1.)),
    ("temporalBlend", Number(0., 0.95)),
    ("bloomStrength", Number(0., 5.)),
    ("bloomRadius", Number(0., 1.)),
    ("bloomThreshold", Number(0., 10.)),
    ("fireGlow", Number(0., 4.)),
    ("fireGlowRadius", Number(1., 24.)),
    ("edgeFade", Integer(0., 1.)),
    ("edgeFadeCells", Number(1., 32.)),
    ("sharpen", Number(0., 2.)),
    ("multiScatter", Number(0., 1.)),
    ("detailOctaves", Integer(0., 2.)),
    ("lightUpdateStride", Integer(1., 4.)),
    ("floorShadow", Number(0., 1.)),
];
fn neutral(key: &str) -> Option<i32> {
    Some(match key {
        "oxygenDemand" | "sootFormation" | "oxygenMix" | "fireGlow" | "edgeFade" | "sharpen"
        | "multiScatter" | "floorShadow" => 0,
        "fireGlowRadius" => 14,
        "edgeFadeCells" => 10,
        "detailOctaves" | "lightUpdateStride" => 1,
        _ => return None,
    })
}
fn patch(raw: &RawValue, path: &str, rules: &[Rule]) -> Result<Value> {
    let map = object(raw, path, |k| rules.iter().any(|r| r.0 == k), &[])?;
    let mut out = Canonical::new();
    for &(key, limit) in rules {
        let Some(raw) = map.get(key) else {
            if let Some(value) = neutral(key) {
                out.insert(key.into(), value.into());
            }
            continue;
        };
        let path = format!("{path}.{key}");
        let value = match limit {
            Vector(lo, hi) => {
                let v = vector(raw, &path, lo, hi)?;
                if key == "lightDirection" && length(v) < 1e-6 {
                    return Err(DocumentError::new("nonzero-vector-required", &path));
                }
                json!(v.map(decimal))
            }
            Number(lo, hi) | Integer(lo, hi) => {
                let n = number(raw, &path, lo, hi)?;
                if matches!(limit, Integer(..)) && n.fract() != 0. {
                    return Err(DocumentError::new("integer-required", &path));
                }
                decimal(n)
            }
        };
        out.insert(key.into(), value);
    }
    Ok(out.into())
}
const RADII: &[&str] = &["lance", "souffle", "eau", "etincelle", "explosion", "gaz"];
fn tools(source: &Object, preset: &str, out: &mut Canonical) -> Result<()> {
    let paddle = !matches!(preset, "couloir" | "cabane");
    let selected = source.get("selectedTool").and_then(|v| string(v));
    if source.contains_key("selectedTool") {
        let id = selected.as_deref().unwrap_or("");
        if !(RADII.contains(&id)
            || id == "none"
            || id == "porte" && preset == "couloir"
            || id == "sorts" && preset != "couloir"
            || id == "palette" && paddle)
        {
            return Err(DocumentError::new("unavailable-tool", "selectedTool"));
        }
        out.insert("selectedTool".into(), id.into());
    }
    if let Some(v) = source.get("paddleEquipped") {
        match v.get() {
            "false" => (),
            "true" if paddle && matches!(selected.as_deref(), Some("souffle" | "eau")) => {
                out.insert("paddleEquipped".into(), true.into());
            }
            _ => return Err(DocumentError::new("incompatible-tools", "paddleEquipped")),
        }
    }
    if let Some(raw) = source.get("toolRadii") {
        let map = record(raw, "toolRadii", RADII, &[])?;
        let mut radii = Canonical::new();
        for &k in RADII {
            if let Some(v) = map.get(k) {
                let n = number(v, &format!("toolRadii.{k}"), 0.5, 2.)?;
                if ![0.5, 0.75, 1., 1.5, 2.].contains(&n) {
                    return Err(DocumentError::new("unsupported-value", "toolRadii"));
                }
                if n != 1. {
                    radii.insert(k.into(), decimal(n));
                }
            }
        }
        if !radii.is_empty() {
            out.insert("toolRadii".into(), radii.into());
        }
    }
    for k in ["carriedPilot", "shortcutsEnabled"] {
        if let Some(v) = source.get(k) {
            match v.get() {
                "true" => (),
                "false" => {
                    out.insert(k.into(), false.into());
                }
                _ => return Err(DocumentError::new("boolean-required", k)),
            }
        }
    }
    if let Some(raw) = source.get("paddleSettings") {
        let keys = &["shape", "target", "angle"];
        let m = record(raw, "paddleSettings", keys, keys)?;
        let shape = string(m["shape"])
            .filter(|s| matches!(s.as_str(), "barre" | "palette"))
            .ok_or_else(|| DocumentError::new("unknown-reference", "paddleSettings.shape"))?;
        let target = vector(m["target"], "paddleSettings.target", -1000., 1000.)?;
        let limit = std::f64::consts::FRAC_PI_3;
        let angle = number(m["angle"], "paddleSettings.angle", -limit, limit)?;
        out.insert(
            "paddleSettings".into(),
            json!({"shape":shape,"target":target.map(decimal),"angle":decimal(angle)}),
        );
    }
    Ok(())
}
fn wind(source: &Object, out: &mut Canonical) -> Result<()> {
    if let Some(raw) = source.get("gust") {
        let keys = &[
            "frequency",
            "peak",
            "spread",
            "variation",
            "durationVariation",
            "gapVariation",
        ];
        let m = record(raw, "gust", keys, &keys[..2])?;
        let frequency = number(m["frequency"], "gust.frequency", 1., 120.)?;
        let peak = vector(m["peak"], "gust.peak", -50., 50.)?;
        if length(peak) > 50. + 1e-10 {
            return Err(DocumentError::new("out-of-range", "gust.peak"));
        }
        let mut gust = json!({"frequency":decimal(frequency),"peak":peak.map(decimal)});
        for (k, max) in [
            ("spread", 180.),
            ("variation", 100.),
            ("durationVariation", 90.),
            ("gapVariation", 90.),
        ] {
            if let Some(v) = m.get(k) {
                let n = number(v, &format!("gust.{k}"), 0., max)?;
                if n != 0. {
                    gust[k] = decimal(n);
                }
            }
        }
        if peak != [0.; 3] {
            out.insert("gust".into(), gust);
        }
    }
    if let Some(raw) = source.get("windOrientation") {
        let keys = &["bearing", "elevation"];
        let m = record(raw, "windOrientation", keys, keys)?;
        let bearing = number(m["bearing"], "windOrientation.bearing", 0., 360.)?;
        let elevation = number(m["elevation"], "windOrientation.elevation", -90., 90.)?;
        out.insert(
            "windOrientation".into(),
            json!({"bearing":decimal(bearing),"elevation":decimal(elevation)}),
        );
    }
    Ok(())
}
fn domain(source: &Object, preset: &str, out: &mut Canonical) -> Result<()> {
    let mut steps = [0.; 3];
    if let Some(raw) = source.get("domainSteps") {
        let path = "domainSteps";
        for (i, v) in triple(raw, path, "unsupported-value")?.iter().enumerate() {
            steps[i] = numeric(v)
                .filter(|n| (-0.5..=2.).contains(n) && (n * 4.).fract() == 0.)
                .ok_or_else(|| DocumentError::new("unsupported-value", path))?;
        }
    }
    if let Some(raw) = source.get("domainScale") {
        let n = numeric(raw)
            .filter(|n| [1., 1.15, 1.3, 1.5, 2.].contains(n))
            .ok_or_else(|| DocumentError::new("unsupported-value", "domainScale"))?;
        if n != 1. {
            out.insert("domainScale".into(), decimal(n));
        }
    }
    if preset == "festival" && steps.iter().any(|s| *s < 0.) {
        return Err(DocumentError::new("recipe-constraint", "domainSteps"));
    }
    if steps != [0.; 3] {
        out.insert("domainSteps".into(), json!(steps.map(decimal)));
    }
    Ok(())
}

pub fn parse(text: &str) -> Result<SceneDocument> {
    if text.encode_utf16().take(MAX_JSON_UNITS + 1).count() > MAX_JSON_UNITS {
        return Err(DocumentError::new("json-size", "JSON"));
    }
    let raw: &RawValue =
        serde_json::from_str(text).map_err(|_| DocumentError::new("json-syntax", "JSON"))?;
    check_unique_keys(raw)?;
    validate(raw)
}

enum JsonFrame {
    Object {
        keys: HashSet<Vec<u16>>,
        key: Vec<u16>,
    },
    Array(usize),
}

fn decode_key(text: &str) -> Vec<u16> {
    // Compare the same UTF-16 units as JSON.parse, including lone surrogates.
    let mut key = Vec::new();
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        let c = if c == '\\' {
            match chars.next().expect("validated escape") {
                'u' => {
                    let unit = chars.by_ref().take(4).fold(0, |value, digit| {
                        value * 16 + digit.to_digit(16).expect("validated hex digit") as u16
                    });
                    key.push(unit);
                    continue;
                }
                'b' => '\u{8}',
                'f' => '\u{c}',
                'n' => '\n',
                'r' => '\r',
                't' => '\t',
                escaped => escaped,
            }
        } else {
            c
        };
        key.extend_from_slice(c.encode_utf16(&mut [0; 2]));
    }
    key
}

fn object_path(stack: &[JsonFrame]) -> String {
    let mut path = String::new();
    for frame in &stack[..stack.len() - 1] {
        match frame {
            JsonFrame::Array(index) => write!(path, "[{index}]").unwrap(),
            JsonFrame::Object { key, .. }
                if !key.is_empty()
                    && key.iter().all(|&u| {
                        u8::try_from(u).is_ok_and(|c| c.is_ascii_alphanumeric() || c == b'_')
                    }) =>
            {
                if !path.is_empty() {
                    path.push('.');
                }
                path.extend(key.iter().map(|&u| char::from(u as u8)));
            }
            JsonFrame::Object { key, .. } => {
                path.push_str("[\"");
                for c in char::decode_utf16(key.iter().copied()) {
                    match c {
                        Ok(c) => {
                            let quoted = serde_json::to_string(&c).unwrap();
                            path.push_str(&quoted[1..quoted.len() - 1]);
                        }
                        Err(c) => write!(path, "\\u{:04x}", c.unpaired_surrogate()).unwrap(),
                    }
                }
                path.push_str("\"]");
            }
        }
    }
    if path.is_empty() {
        path.push_str("document");
    }
    path
}

/// Check syntax-validated, size-bounded JSON before schema maps discard members.
pub fn check_unique_keys(raw: &RawValue) -> Result<()> {
    let text = raw.get();
    let mut chars = text.char_indices().peekable();
    let mut stack = Vec::new();
    while let Some((start, c)) = chars.next() {
        match c {
            '{' => stack.push(JsonFrame::Object {
                keys: HashSet::new(),
                key: Vec::new(),
            }),
            '[' => stack.push(JsonFrame::Array(0)),
            '}' | ']' => {
                stack.pop();
            }
            ',' => {
                if let Some(JsonFrame::Array(index)) = stack.last_mut() {
                    *index += 1;
                }
            }
            '"' => {
                let end = loop {
                    match chars.next().expect("validated JSON string") {
                        (end, '"') => break end,
                        (_, '\\') => {
                            chars.next();
                        }
                        _ => (),
                    }
                };
                if let Some(JsonFrame::Object { keys, key }) = stack.last_mut() {
                    while chars
                        .next_if(|&(_, c)| matches!(c, ' ' | '\n' | '\r' | '\t'))
                        .is_some()
                    {}
                    if chars.next_if(|&(_, c)| c == ':').is_some() {
                        let name = decode_key(&text[start + 1..end]);
                        if !keys.insert(name.clone()) {
                            return Err(DocumentError {
                                code: "duplicate-key",
                                path: object_path(&stack),
                            });
                        }
                        *key = name;
                    }
                }
            }
            _ => (),
        }
    }
    Ok(())
}

/// Browser slots bound the entire envelope to MAX_JSON_UNITS + 160. JSON.parse
/// followed by JSON.stringify removes whitespace and long number spellings.
/// Every schema-valid compact document fits MAX_JSON_UNITS.
#[cfg(not(target_arch = "wasm32"))]
pub fn parse_slot_document(raw: &RawValue) -> Result<SceneDocument> {
    if raw
        .get()
        .encode_utf16()
        .take(MAX_SLOT_JSON_UNITS + 1)
        .count()
        > MAX_SLOT_JSON_UNITS
    {
        return Err(DocumentError::new("json-size", "JSON"));
    }
    check_unique_keys(raw)?;
    validate(raw)
}

fn validate(raw: &RawValue) -> Result<SceneDocument> {
    let required = &[
        "version",
        "preset",
        "combustion",
        "flow",
        "render",
        "camera",
        "tier",
    ];
    let source = object(
        raw,
        "document",
        |k| {
            required.contains(&k)
                || matches!(
                    k,
                    "domainScale"
                        | "domainSteps"
                        | "gust"
                        | "windOrientation"
                        | "toolRadii"
                        | "carriedPilot"
                        | "paddleSettings"
                        | "shortcutsEnabled"
                        | "selectedTool"
                        | "paddleEquipped"
                        | "emitters"
                        | "obstacles"
                )
        },
        required,
    )?;
    let version = numeric(source["version"]);
    if !matches!(version, Some(1. | 2.)) {
        return Err(DocumentError::new("unknown-version", "version"));
    }
    if version == Some(1.)
        && ["emitters", "obstacles"]
            .iter()
            .any(|key| source.contains_key(*key))
    {
        return Err(DocumentError::new("unknown-key", "document"));
    }
    let preset = string(source["preset"]).unwrap_or_default();
    let height = match preset.as_str() {
        "bougie" => 0.16,
        "bois" => 1.8,
        "torche" => 1.,
        "brasier" => 3.6,
        "lance" | "cabane" | "festival" => 3.,
        "fumee" | "arene" => 2.8,
        "couloir" => 2.6,
        _ => return Err(DocumentError::new("unknown-reference", "preset")),
    };
    let tier = string(source["tier"])
        .filter(|s| s.parse::<crate::grid::Tier>().is_ok())
        .ok_or_else(|| DocumentError::new("unknown-reference", "tier"))?;
    let mut out = Canonical::new();
    tools(&source, &preset, &mut out)?;
    wind(&source, &mut out)?;
    domain(&source, &preset, &mut out)?;
    let keys = &["position", "target", "fov"];
    let camera = record(source["camera"], "camera", keys, keys)?;
    let position = vector(camera["position"], "camera.position", -1000., 1000.)?;
    let target = vector(camera["target"], "camera.target", -1000., 1000.)?;
    let fov = number(camera["fov"], "camera.fov", 10., 100.)?;
    let distance = length(std::array::from_fn(|i| position[i] - target[i])) / height;
    if !(0.01..=50.).contains(&distance) {
        return Err(DocumentError::new("out-of-range", "camera"));
    }
    out.insert(
        "camera".into(),
        json!({"position":position.map(decimal),"target":target.map(decimal),"fov":decimal(fov)}),
    );
    for (group, rules) in [
        ("combustion", COMBUSTION),
        ("flow", FLOW),
        ("render", RENDER),
    ] {
        out.insert(group.into(), patch(source[group], group, rules)?);
    }
    if source.contains_key("emitters") || source.contains_key("obstacles") {
        positions(&source, &preset, height, tier.parse().unwrap(), &mut out)?;
    }
    out.insert("version".into(), SCENE_VERSION.into());
    out.insert("preset".into(), preset.into());
    out.insert("tier".into(), tier.into());
    Ok(SceneDocument(out.into()))
}

fn positions(
    source: &Object<'_>,
    preset: &str,
    height: f64,
    tier: crate::grid::Tier,
    out: &mut Canonical,
) -> Result<()> {
    let entry = crate::recipe::native_catalogue()
        .iter()
        .find(|entry| entry.id == preset)
        .expect("recette admise");
    let aspect = serde_json::from_value(entry.expected["aspect"].clone()).expect("aspect exporté");
    let base = crate::grid::Grid::new(
        tier,
        height * out.get("domainScale").and_then(Value::as_f64).unwrap_or(1.),
        aspect,
    )
    .expect("grille de recette");
    let extent = std::array::from_fn::<_, 3, _>(|axis| {
        (f64::from(base.dims[axis])
            + 16.
                * out
                    .get("domainSteps")
                    .and_then(|v| v[axis].as_f64())
                    .unwrap_or(0.))
            * base.cell_size
    });
    let emitters = entry.expected["brushes"]
        .as_array()
        .expect("brosses exportées");
    let solid_count = entry.expected["solids"]
        .as_array()
        .expect("solides exportés")
        .len();
    let ids: Vec<_> = (0..solid_count)
        .map(|i| format!("solide-{i}"))
        .chain(
            crate::scene::studio_decors()
                .iter()
                .filter(|decor| decor.preset == preset)
                .map(|decor| format!("decor-{}", decor.id)),
        )
        .collect();
    for (group, maximum) in [("emitters", 8), ("obstacles", 64)] {
        let Some(raw) = source.get(group) else {
            continue;
        };
        let fields = object(raw, group, |_| true, &[])?;
        if fields.len() > maximum {
            return Err(DocumentError::new("out-of-range", group));
        }
        let allowed = |key: &str| {
            if group == "emitters" {
                emitters.iter().any(|brush| brush["id"] == key)
            } else {
                ids.iter().any(|id| id == key)
            }
        };
        if fields.keys().any(|key| !allowed(key)) {
            return Err(DocumentError::new("unknown-key", group));
        }
        let mut placed = Canonical::new();
        for (id, value) in fields {
            let path = format!("{group}.{id}");
            let items = triple(value, &path, "vec3-required")?;
            let mut xyz = [0.; 3];
            for axis in 0..3 {
                let (min, max) = if axis == 1 {
                    (0., extent[axis])
                } else {
                    (-extent[axis] / 2., extent[axis] / 2.)
                };
                xyz[axis] = number(items[axis], &format!("{path}[{axis}]"), min, max)?;
            }
            placed.insert(id, json!(xyz.map(decimal)));
        }
        if !placed.is_empty() {
            out.insert(group.into(), placed.into());
        }
    }
    Ok(())
}

/// The fragment transport is native-only, like the existing base64 dependency.
/// URL and browser storage policies belong to the host.
#[cfg(not(target_arch = "wasm32"))]
pub fn read_hash(hash: &str) -> Result<Option<SceneDocument>> {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    if hash.is_empty() {
        return Ok(None);
    }
    let payload = hash
        .strip_prefix("#flame-core-v1=")
        .ok_or_else(|| DocumentError::new("share-format", ""))?;
    if payload
        .encode_utf16()
        .take((MAX_JSON_UNITS * 4).div_ceil(3) + 1)
        .count()
        > (MAX_JSON_UNITS * 4).div_ceil(3)
    {
        return Err(DocumentError::new("share-size", ""));
    }
    let encoding = || DocumentError::new("share-encoding", "");
    if payload.is_empty() {
        return Err(encoding());
    }
    let bytes = URL_SAFE_NO_PAD.decode(payload).map_err(|_| encoding())?;
    let text = std::str::from_utf8(&bytes).map_err(|_| encoding())?;
    parse(text.strip_prefix('\u{feff}').unwrap_or(text)).map(Some)
}
