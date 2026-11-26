#[test]
fn wgsl_modules_validate() {
    for recipe in flame_core::recipe::recipes() {
        for tier in [
            flame_core::grid::Tier::S,
            flame_core::grid::Tier::M,
            flame_core::grid::Tier::L,
            flame_core::grid::Tier::XL,
        ] {
            let grid = recipe.grid(tier);
            for (name, code) in ["simulation", "multigrid", "render"]
                .into_iter()
                .zip(flame_core::pipeline::shader_sources(&grid))
            {
                let module = naga::front::wgsl::parse_str(&code)
                    .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
                let storage_count = module
                    .global_variables
                    .iter()
                    .filter(|(_, v)| {
                        matches!(
                            module.types[v.ty].inner,
                            naga::TypeInner::Image {
                                class: naga::ImageClass::Storage { .. },
                                ..
                            }
                        )
                    })
                    .count();
                assert!(
                    storage_count <= 4,
                    "{name}: WebGPU core storage texture limit"
                );
                naga::valid::Validator::new(
                    naga::valid::ValidationFlags::all(),
                    naga::valid::Capabilities::all(),
                )
                .validate(&module)
                .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
            }
        }
    }
}

#[test]
fn nonce_guards_survive_wgsl_to_msl() {
    // Exercise the actual browser injector, then the Rust WGSL/MSL compiler.
    // This proves live MSL branches, not Apple/Dawn cache-hit telemetry.
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let output = std::process::Command::new("node")
        .current_dir(root)
        .args([
            "--input-type=module",
            "-e",
            r#"
import {readFileSync} from 'node:fs';
import {injectNonce} from './scripts/s1/nonce.mjs';
const [sim,mg,render]=JSON.parse(process.env.FLAME_SHADER_SOURCES);
console.log(JSON.stringify([sim,mg,render].map(code=>injectNonce(code,1234))));
"#,
        ])
        .env(
            "FLAME_SHADER_SOURCES",
            serde_json::to_string(&flame_core::pipeline::shader_sources(
                &flame_core::recipe::get("bois")
                    .unwrap()
                    .grid(flame_core::grid::Tier::M),
            ))
            .unwrap(),
        )
        .output()
        .expect("Node is required for the cross-language nonce test");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let cases: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout).unwrap();
    for case in cases {
        let code = case["code"].as_str().unwrap();
        let module = naga::front::wgsl::parse_str(code)
            .unwrap_or_else(|e| panic!("{}", e.emit_to_string(code)));
        let info = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(code)));
        let (msl, translation) = naga::back::msl::write_string(
            &module,
            &info,
            &naga::back::msl::Options {
                lang_version: (3, 0),
                ..Default::default()
            },
            &naga::back::msl::PipelineOptions::default(),
        )
        .unwrap();
        assert!(translation.entry_point_names.iter().all(Result::is_ok));
        for stage in case["stages"].as_array().unwrap() {
            let value = stage["value"].as_u64().unwrap();
            if stage["stage"] == "compute" {
                assert!(code.contains("vec4<f32>(0.125)"));
                assert!(
                    msl.contains("0.125"),
                    "Observable nonce store missing from MSL"
                );
            }
            assert!(
                msl.contains(&format!("== {value}u")),
                "Live guard missing from MSL"
            );
        }
    }
}
