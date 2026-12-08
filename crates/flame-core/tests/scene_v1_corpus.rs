use flame_core::{
    document::{SceneDocument, parse},
    recipe::DocumentRecipe,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::Path,
};

const FIXTURES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../scripts/fixtures/scene-v1"
);
fn fixture(name: &str) -> Vec<Value> {
    let source = fs::read_to_string(Path::new(FIXTURES).join(format!("{name}.json"))).unwrap();
    let data: Value = serde_json::from_str(&source).unwrap();
    assert_eq!(data["version"], if name == "positions" { 2 } else { 1 });
    data["cases"].as_array().unwrap().clone()
}
fn text(input: &Value) -> String {
    let mut s = input["text"].as_str().unwrap().to_owned();
    if let Some(unit) = input["suffix"]["unit"].as_str() {
        s.push_str(&unit.repeat(input["suffix"]["count"].as_u64().unwrap() as usize));
    }
    s
}
#[test]
fn scene_v1_corpus() {
    let exchange = std::env::var_os("C143_ROUNDTRIP");
    let from_ts: Option<BTreeMap<String, String>> = exchange
        .as_ref()
        .map(|path| serde_json::from_slice(&fs::read(path).unwrap()).unwrap());
    let mut ids = HashSet::new();
    let mut roundtrips = BTreeMap::new();
    let mut raw = 0;
    for category in [
        "valid",
        "legacy",
        "neutral",
        "edited",
        "corrupt",
        "share",
        "autosave",
        "positions",
    ] {
        for case in fixture(category) {
            let id = case["id"].as_str().unwrap();
            // Web-only recipes (TSL spectacle) have no native counterpart.
            if case["engine"] == "tsl" {
                continue;
            }
            assert!(ids.insert(id.to_owned()));
            let input = &case["input"];
            let mut expected = case["expected"].clone();
            if expected["document"].is_object() {
                expected["document"]["version"] = 2.into();
            }
            if let Some(source) = match input["kind"].as_str().unwrap() {
                "scene" => Some(input["value"].to_string()),
                "scene-text" => Some(text(input)),
                _ => None,
            } {
                let actual = match parse(&source) {
                    Ok(doc) => json!({"document":doc.value()}),
                    Err(err) => json!({"reject":{"code":err.code,"path":err.path}}),
                };
                assert_eq!(actual, expected, "{id}");
                raw += 1;
            }
            // Also covers the document delivered by every transport, including
            // the browser-only decisions. The shell checks transport outcomes.
            if expected["document"].is_object() {
                let source = from_ts
                    .as_ref()
                    .map_or_else(|| expected["document"].to_string(), |docs| docs[id].clone());
                let doc = parse(&source).unwrap();
                assert_eq!(doc.value(), &expected["document"], "{id}");
                assert_eq!(parse(&doc.serialize()).unwrap(), doc, "{id}");
                check_projection(&doc);
                roundtrips.insert(id.to_owned(), doc.serialize());
            }
        }
    }
    assert_eq!((ids.len(), raw), (156, 108));
    if let Some(dest) = exchange {
        assert_eq!(roundtrips.len(), from_ts.unwrap().len());
        fs::write(dest, serde_json::to_vec(&roundtrips).unwrap()).unwrap();
    }
}
fn check_projection(doc: &SceneDocument) {
    let plan = DocumentRecipe::prepare(doc).unwrap();
    let applied = json!(plan.recipe);
    assert_eq!(applied["id"], doc.preset());
    assert_eq!(plan.grid.tier, doc.tier());
    assert_eq!(applied["camera"], doc.value()["camera"]);
    for (group, components) in [
        ("emitters", &applied["brushes"]),
        ("obstacles", &applied["solids"]),
    ] {
        if let Some(positions) = doc.value()[group].as_object() {
            let components = components.as_array().unwrap();
            for (id, position) in positions {
                let component = if group == "emitters" {
                    components.iter().find(|brush| brush["id"] == id.as_str())
                } else if let Some(index) = id.strip_prefix("solide-") {
                    components.get(index.parse::<usize>().unwrap())
                } else {
                    assert!(doc.moved_decor().is_some(), "{id}");
                    continue;
                }
                .unwrap();
                for axis in 0..3 {
                    assert_eq!(
                        component["a"][axis].as_f64(),
                        position[axis].as_f64(),
                        "{id}[{axis}]"
                    );
                }
            }
        }
    }
    for group in ["combustion", "flow", "render"] {
        for (k, v) in doc.value()[group].as_object().unwrap() {
            if applied[group].get(k).is_some() {
                assert_eq!(&applied[group][k], v);
                assert!(!plan.retained.contains(&format!("{group}.{k}")));
            } else {
                assert!(plan.retained.contains(&format!("{group}.{k}")));
            }
        }
    }
    for key in [
        "selectedTool",
        "paddleEquipped",
        "paddleSettings",
        "carriedPilot",
        "toolRadii",
        "shortcutsEnabled",
    ] {
        assert_eq!(
            plan.retained.iter().any(|k| k == key),
            doc.value().get(key).is_some()
        );
    }
}

#[test]
fn domain_changes_keep_base_cell_size_and_never_mutate_the_catalogue() {
    let mut value = fixture("valid")[1]["expected"]["document"].clone();
    assert_eq!(value["preset"], "bois");
    value["tier"] = "M".into();
    value["domainScale"] = 1.5.into();
    value["domainSteps"] = json!([-0.25, 1, 0.5]);
    let plan = DocumentRecipe::prepare(&parse(&value.to_string()).unwrap()).unwrap();
    assert_eq!(plan.grid.dims, [60, 144, 72]);
    assert!((plan.grid.cell_size - 1.8 * 1.5 / 128.).abs() < 1e-14);
}

#[test]
fn duplicate_at_maximum_array_depth_does_not_require_recursion() {
    let depth = 8_000;
    let source = format!(
        r#"{}{{"key":1,"key":2}}{}"#,
        "[".repeat(depth),
        "]".repeat(depth)
    );
    let error = parse(&source).unwrap_err();
    assert_eq!(error.code, "duplicate-key");
    assert!(error.path == "[0]".repeat(depth));
}

#[test]
fn formatting_and_number_spelling_do_not_change_admission() {
    let doc = fixture("legacy")[0]["expected"]["document"].clone();
    let original = parse(&doc.to_string()).unwrap();
    let source = original
        .serialize()
        .replace("\"version\":2", "\"version\":1.00000000000000001");
    assert_eq!(parse(&source).unwrap(), original);
    // Supplementary characters occupy two UTF-16 units, although they encode to four bytes.
    let mut source = format!("\"{}\"", "🪵".repeat(8191));
    assert_eq!(parse(&source).unwrap_err().code, "object-required");
    source.push(' ');
    assert_eq!(parse(&source).unwrap_err().code, "json-size");
}

#[test]
fn vertical_camera_and_minimum_light_are_applicable() {
    let mut value = fixture("valid")[1]["expected"]["document"].clone();
    value["camera"]["position"] = json!([0, 2, 0]);
    value["camera"]["target"] = json!([0, 0, 0]);
    value["render"]["lightDirection"] = json!([1e-6, 0, 0]);
    check_projection(&parse(&value.to_string()).unwrap());
}

fn bois_with_light_direction(direction: [f64; 3]) -> SceneDocument {
    let bois = fixture("valid")
        .into_iter()
        .find(|case| case["expected"]["document"]["preset"] == "bois")
        .unwrap();
    let mut value = bois["input"]["value"].clone();
    value["render"]["lightDirection"] = json!(direction);
    parse(&value.to_string()).unwrap_or_else(|e| panic!("{direction:?} : {e}"))
}

/// C143 review: two light directions at the 1e-6 admission boundary that the
/// studio reader accepts (Math.hypot). The first was refused by chained
/// binary hypot; the second was admitted but refused by the frozen
/// squared-norm guards of the projection.
#[test]
fn light_direction_at_admission_boundary() {
    for direction in [
        [
            3.0151134457776357e-7,
            3.0151134457776357e-7,
            9.045340337332907e-7,
        ],
        [
            1.3018891098082386e-7,
            9.11322376865767e-7,
            3.905667329424716e-7,
        ],
    ] {
        let doc = bois_with_light_direction(direction);
        assert_eq!(doc.value()["render"]["lightDirection"], json!(direction));
        let plan = DocumentRecipe::prepare(&doc).unwrap_or_else(|e| panic!("{direction:?} : {e}"));
        let unit = &plan.recipe.render["lightDirection"];
        let norm: f64 = (0..3).map(|i| unit[i].as_f64().unwrap().powi(2)).sum();
        assert!((norm - 1.).abs() < 1e-12, "{direction:?} -> {unit}");
    }
}

#[test]
fn projected_light_direction_can_be_reapplied() {
    use flame_core::{recipe, render::FlameRenderParams};

    let doc = bois_with_light_direction([
        1.3018891098082386e-7,
        9.11322376865767e-7,
        3.905667329424716e-7,
    ]);
    let plan = DocumentRecipe::prepare(&doc).unwrap();
    let params = FlameRenderParams::from_value(recipe::get("bois").unwrap().render).unwrap();
    let patch = json!({"lightDirection": plan.render_overrides(&doc).unwrap()["lightDirection"]});
    let reapplied = params.patched(&patch).unwrap();
    assert_eq!(
        json!(reapplied.light_direction),
        plan.recipe.render["lightDirection"]
    );
}

/// Bit-exact agreement with V8's Math.hypot on vectors recorded from Node
/// (scripts/refonte/c143-hypot.json, regenerated by c143-hypot.mjs).
#[test]
fn js_hypot_matches_v8() {
    let source = fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../scripts/refonte/c143-hypot.json"
    ))
    .unwrap();
    let cases: Vec<(String, String, String, String)> = serde_json::from_str(&source).unwrap();
    assert!(cases.len() >= 1000);
    let bits = |s: &str| f64::from_bits(u64::from_str_radix(s, 16).unwrap());
    for (x, y, z, h) in &cases {
        let got = flame_core::document::js_hypot3([bits(x), bits(y), bits(z)]);
        assert_eq!(got.to_bits(), bits(h).to_bits(), "[{x},{y},{z}]");
    }
}
