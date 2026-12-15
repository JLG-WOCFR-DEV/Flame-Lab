use flame_core::scene::*;
fn root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}
#[test]
fn source_export_and_fire_light_match_ts() {
    assert!(
        std::process::Command::new("node")
            .args(["scripts/rust/scene-export.mjs", "--check"])
            .current_dir(root())
            .status()
            .unwrap()
            .success()
    );
    let json: serde_json::Value =
        serde_json::from_str(include_str!("../src/scene/reference.json")).unwrap();
    let data = reference();
    for case in json["lightCases"].as_array().unwrap() {
        let p = data
            .recipes
            .iter()
            .find(|p| p.id == case["recipe"])
            .unwrap();
        let tools: Vec<flame_core::recipe::Brush> =
            serde_json::from_value(case["tools"].clone()).unwrap();
        let mut brushes = p.brushes.clone();
        brushes.extend(tools);
        let mut light = cpu::FireLight::default();
        light
            .update(
                &brushes,
                p.world_height,
                p.light_gain,
                case["time"].as_f64().unwrap(),
            )
            .unwrap();
        for (a, v) in light.position.iter().enumerate() {
            assert!((v - case["position"][a].as_f64().unwrap()).abs() < 1e-12);
        }
        assert!((light.intensity - case["intensity"].as_f64().unwrap()).abs() < 1e-12);
        let position = light.position;
        light.update(&[], p.world_height, p.light_gain, 8.).unwrap();
        assert_eq!(light.intensity, 0.);
        assert_eq!(light.position, position);
        assert!(
            light
                .update(&brushes, p.world_height, p.light_gain, f64::NAN)
                .is_err()
        );
    }
}
#[test]
fn shaders_validate_without_storage_textures() {
    for code in [SCENE_SHADER, DISPLAY_SHADER] {
        let module = naga::front::wgsl::parse_str(code)
            .unwrap_or_else(|e| panic!("{}", e.emit_to_string(code)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(code)));
        assert!(!code.contains("texture_storage"));
    }
}
#[test]
fn meshes_and_transform_corruption_rejected_before_gpu() {
    let p = reference().floor;
    validate_props(std::slice::from_ref(&p)).unwrap();
    let mut bad = p.clone();
    bad.positions[0][0] = f32::NAN;
    assert!(validate_props(&[bad]).is_err());
    let mut bad = p.clone();
    bad.indices[0] = u32::MAX;
    assert!(validate_props(&[bad]).is_err());
    let mut bad = p.clone();
    bad.normals.pop();
    assert!(validate_props(&[bad]).is_err());
    let mut bad = p.clone();
    bad.world[0] = [0.; 4];
    assert!(validate_props(&[bad]).is_err());
    let mut bad = p.clone();
    bad.material.roughness = -1.;
    assert!(validate_props(&[bad]).is_err());
    let mut bad = p;
    bad.world[1][3] = 1.;
    assert!(validate_props(&[bad]).is_err());
    let mut world = IDENTITY;
    world[0][0] = -2.;
    world[1][1] = 3.;
    world[2][2] = 4.;
    world[3][0] = 10.;
    assert_eq!(transform(world, [1., 1., 1.], 1.), [8., 3., 4.]);
    assert_eq!(determinant(world), -24.);
    let normal = transform(normal_matrix(world).unwrap(), [1., 1., 1.], 0.);
    assert_eq!(normal, [-0.5, 1. / 3., 0.25]);
}
#[test]
fn projection_has_webgpu_depth_and_framing() {
    let pose = CameraPose {
        position: [0., 0., 2.],
        target: [0.; 3],
        fov: 60.,
    };
    let a = SceneCamera::perspective(pose, 1., 0.1, 20., 0.).unwrap();
    let b = SceneCamera::perspective(pose, 1., 0.1, 20., 0.2).unwrap();
    let project = |m: Mat4, z: f32| {
        let v = transform(m, [0., 0., z], 1.);
        [v[1] / -z, v[2] / -z]
    };
    assert!(project(a.projection, -0.1)[1].abs() < 1e-6);
    assert!((project(a.projection, -20.)[1] - 1.).abs() < 1e-6);
    assert!((project(b.projection, -1.)[0] - 0.4).abs() < 1e-6);
    assert!(SceneCamera::perspective(pose, 0., 0.1, 20., 0.).is_err());
}
#[test]
fn native_gltf_preserves_vertex_colors_and_cutaways() {
    let a = load_gltf(root().join("public/scene-library/bougie-v1.gltf"), IDENTITY).unwrap();
    let b = load_gltf(root().join("public/scene-library/piece-v2.gltf"), IDENTITY).unwrap();
    assert_eq!(a.len(), 4);
    assert_eq!(b.len(), 14);
    assert!(
        a.iter()
            .chain(&b)
            .all(|m| m.colors.len() == m.positions.len() && m.material.double_sided)
    );
    assert!(a.iter().any(|m| m.colors.iter().any(|c| c[0] < 0.5)));
    assert!(load_gltf(root().join("Cargo.toml"), IDENTITY).is_err());
}

#[test]
fn native_gltf_checks_binary_ranges_and_attribute_counts() {
    let source: serde_json::Value = serde_json::from_slice(
        &std::fs::read(root().join("public/scene-library/bougie-v1.gltf")).unwrap(),
    )
    .unwrap();
    let dir = std::env::temp_dir().join(format!("flame-scene-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("fixture.gltf");
    let load = |value: &serde_json::Value, root| {
        std::fs::write(&file, serde_json::to_vec(value).unwrap()).unwrap();
        load_gltf(&file, root)
    };
    let original = load(&source, IDENTITY).unwrap();
    let mut world = IDENTITY;
    world[0][0] = -2.;
    world[1][1] = 3.;
    world[3][0] = 7.;
    let transformed = load(&source, world).unwrap();
    for (a, b) in original.iter().zip(&transformed) {
        assert_eq!(b.world, multiply(world, a.world));
    }
    let mut bad = source.clone();
    bad["bufferViews"][0]["byteOffset"] = 100_000_000.into();
    assert!(load(&bad, IDENTITY).is_err());
    let mut bad = source.clone();
    bad["accessors"][0]["count"] = 100_000_000.into();
    assert!(load(&bad, IDENTITY).is_err());
    let normal = source["meshes"][0]["primitives"][0]["attributes"]["NORMAL"]
        .as_u64()
        .unwrap() as usize;
    let mut bad = source.clone();
    bad["accessors"][normal]["count"] = 1.into();
    assert!(load(&bad, IDENTITY).is_err());
    let mut flat = source;
    for mesh in flat["meshes"].as_array_mut().unwrap() {
        for p in mesh["primitives"].as_array_mut().unwrap() {
            p["attributes"].as_object_mut().unwrap().remove("NORMAL");
        }
    }
    let flat = load(&flat, IDENTITY).unwrap();
    for mesh in flat {
        assert_eq!(mesh.positions.len(), mesh.indices.len());
        assert_eq!(mesh.normals.len(), mesh.colors.len());
        for triangle in mesh.normals.as_chunks::<3>().0 {
            assert_eq!(triangle[0], triangle[1]);
            assert_eq!(triangle[0], triangle[2]);
        }
    }
    std::fs::remove_dir_all(dir).unwrap();
}
