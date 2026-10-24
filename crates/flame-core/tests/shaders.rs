#[test]
fn wgsl_modules_validate() {
    let common = include_str!("../shaders/common.wgsl");
    for (name, code) in [
        (
            "simulation",
            format!("{common}\n{}", include_str!("../shaders/sim.wgsl")),
        ),
        (
            "render",
            format!("{common}\n{}", include_str!("../shaders/render.wgsl")),
        ),
        (
            "multigrid",
            include_str!("../shaders/multigrid.wgsl").to_string(),
        ),
    ] {
        let module = naga::front::wgsl::parse_str(&code)
            .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&code)));
    }
}

#[test]
fn nonce_guards_survive_wgsl_to_msl() {
    // Exercise the actual browser injector, then the Rust WGSL/MSL compiler.
    // This proves live MSL branches, not Apple/Dawn cache-hit telemetry.
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let output = std::process::Command::new("node")
        .current_dir(root)
        .args(["--input-type=module", "-e", r#"
import {readFileSync} from 'node:fs';
import {injectNonce} from './scripts/s1/nonce.mjs';
const common=readFileSync('crates/flame-core/shaders/common.wgsl','utf8');
console.log(JSON.stringify(['sim','multigrid','render'].map(name=>injectNonce(
(name==='multigrid'?'':common)+readFileSync(`crates/flame-core/shaders/${name}.wgsl`,'utf8'),1234))));
"#])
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
