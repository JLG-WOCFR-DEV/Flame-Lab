#![cfg(not(target_arch = "wasm32"))]
use flame_core::{recipe, scene};
use serde_json::Value;

#[test]
fn studio_recipe_fields_match_ts() {
    let source = std::env::var_os("FLAME_C144_CATALOGUE").map_or_else(
        || include_str!("../assets/native-recipes.json").into(),
        |path| std::fs::read_to_string(path).unwrap(),
    );
    let ts: Value = serde_json::from_str(&source).unwrap();
    let expected = ts["recipes"].as_array().unwrap();
    let actual = recipe::native_catalogue();
    assert_eq!(actual.len(), 10);
    assert_eq!(actual.len(), expected.len());
    for (entry, witness) in actual.iter().zip(expected) {
        assert_eq!(entry.id, witness["id"]);
        assert_eq!(entry.label, witness["label"]);
        assert_eq!(serde_json::json!(entry.unavailable), witness["unavailable"]);
        match recipe::native(&entry.id) {
            Ok(config) => {
                let witness: recipe::Recipe =
                    serde_json::from_value(witness["expected"].clone()).unwrap();
                let witness = serde_json::to_value(witness).unwrap();
                let actual = serde_json::to_value(config).unwrap();
                let expected = witness.as_object().unwrap();
                assert_eq!(actual.as_object().unwrap().len(), expected.len());
                for (field, value) in expected {
                    assert_field(&actual[field], value, &format!("{}.{field}", entry.id));
                }
            }
            Err(error) => {
                assert!(witness["expected"].is_null());
                assert!(error.contains(entry.unavailable.as_deref().unwrap()));
            }
        }
    }
    assert_eq!(scene::studio_decors().len(), 2);
}

fn assert_field(actual: &Value, expected: &Value, path: &str) {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => assert_eq!(a.as_f64(), b.as_f64(), "{path}"),
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
            for (key, value) in b {
                assert_field(&a[key], value, &format!("{path}.{key}"));
            }
        }
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
            for (i, (actual, expected)) in a.iter().zip(b).enumerate() {
                assert_field(actual, expected, &format!("{path}[{i}]"));
            }
        }
        _ => assert_eq!(actual, expected, "{path}"),
    }
}
