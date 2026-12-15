//! C141b5 diagnostics. Copies and synchronizations are confined to ignored Metal tests.
use super::{VolumetricCore as Core, read};
use std::path::Path;

pub(super) fn perturb(core: &mut Core) {
    let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
    let mut raw = copy.unpad(&read(core, &copy.buffer));
    let mut perturbed = 0;
    for cell in raw.as_chunks_mut::<8>().0 {
        let t = u16::from_le_bytes([cell[2], cell[3]]);
        if t > 0 {
            cell[2..4].copy_from_slice(&(t + 1).to_le_bytes());
            perturbed += 1;
        }
    }
    core.scalars.upload(&core.queue, &raw, 8);
    eprintln!("sensibilité au pas 120 : +1 ULP FP16 sur les {perturbed} températures positives");
}

pub(super) fn load_previous(core: &mut Core, dir: &Path, tick: u32) {
    load_fields(core, dir, tick - 1, None);
}

pub(super) fn load_fields(core: &mut Core, dir: &Path, tick: u32, metal_required: Option<bool>) {
    for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
        field.upload(
            &core.queue,
            &std::fs::read(dir.join(format!("tsl-{name}-{tick}.bin"))).unwrap(),
            8,
        );
    }
    core.pressure[0].a.upload(
        &core.queue,
        &std::fs::read(dir.join(format!("tsl-pressure-{tick}.bin"))).unwrap(),
        4,
    );
    let metal = dir.join(format!("tsl-metal-{tick}.bin"));
    if metal_required.unwrap_or_else(|| metal.exists()) {
        let temperatures: Vec<_> = std::fs::read(metal)
            .unwrap()
            .as_chunks::<8>()
            .0
            .iter()
            .map(|rgba| half::f16::from_le_bytes([rgba[0], rgba[1]]).to_f32())
            .collect();
        core.queue.write_buffer(
            &core.paddle.as_ref().unwrap().heat,
            0,
            bytemuck::cast_slice(&temperatures),
        );
    }
}

pub(super) fn passes(core: &mut Core, dir: &Path, tick: u32) {
    load_previous(core, dir, tick);
    core.frame(None, true, false, None);
    let heat = &core.paddle.as_ref().unwrap().heat;
    let staging = core.device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: heat.size(),
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = core.device.create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(heat, 0, &staging, 0, heat.size());
    core.queue.submit([encoder.finish()]);
    let actual = read(core, &staging);
    std::fs::write(dir.join(format!("probe-metal-{tick}.bin")), &actual).unwrap();
    if tick == 331 && dir.ends_with("step7") {
        let tsl = std::fs::read(dir.join("tsl-metal-331.bin")).unwrap();
        assert_eq!(actual.len(), 384 * 4);
        assert_eq!(tsl.len(), 384 * 8);
        for (i, (native, reference)) in actual
            .as_chunks::<4>()
            .0
            .iter()
            .zip(tsl.as_chunks::<8>().0)
            .enumerate()
        {
            assert_eq!(
                f32::from_le_bytes(*native),
                half::f16::from_le_bytes(reference[..2].try_into().unwrap()).to_f32(),
                "température {i}"
            );
        }
        let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
        let scalars = copy.unpad(&read(core, &copy.buffer));
        assert!(
            scalars == std::fs::read(dir.join("tsl-scalars-331.bin")).unwrap(),
            "réaction du foyer humide"
        );
    }
    let [vel_b, scal_b, scal_c, curl, _] = core.owned.as_slice() else {
        unreachable!()
    };
    for (name, field) in [
        ("curl", curl),
        ("scalB", scal_b),
        ("scalC", scal_c),
        ("scalars", &core.scalars),
        ("velB", vel_b),
        ("velocity", &core.velocity),
    ] {
        let copy = field.copy_to_buffer(&core.device, &core.queue, 8);
        std::fs::write(
            dir.join(format!("probe-{name}-{tick}.bin")),
            copy.unpad(&read(core, &copy.buffer)),
        )
        .unwrap();
    }
    for (name, field) in [
        ("pressure", &core.pressure[0].a),
        ("rhs", &core.pressure[0].rhs),
    ] {
        let copy = field.copy_to_buffer(&core.device, &core.queue, 4);
        std::fs::write(
            dir.join(format!("probe-{name}-{tick}.bin")),
            copy.unpad(&read(core, &copy.buffer)),
        )
        .unwrap();
    }
}

pub(super) fn shared_render(core: &mut Core, dir: &Path, tick: u32) {
    let heat = &core.paddle.as_ref().unwrap().heat;
    let staging = core.device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: heat.size(),
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = core.device.create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(heat, 0, &staging, 0, heat.size());
    core.queue.submit([encoder.finish()]);
    let previous = read(core, &staging);
    std::fs::write(dir.join(format!("native-metal-{tick}.bin")), &previous).unwrap();
    let temperatures = std::fs::read(dir.join(format!("tsl-metal-{tick}.bin")))
        .unwrap()
        .as_chunks::<8>()
        .0
        .iter()
        .map(|rgba| half::f16::from_le_bytes([rgba[0], rgba[1]]).to_f32())
        .collect::<Vec<_>>();
    for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
        field.upload(
            &core.queue,
            &std::fs::read(dir.join(format!("tsl-{name}-{tick}.bin"))).unwrap(),
            8,
        );
    }
    core.queue.write_buffer(
        &core.paddle.as_ref().unwrap().heat,
        0,
        bytemuck::cast_slice(&temperatures),
    );
    core.render_count -= 1;
    core.frame(None, false, false, None);
    std::fs::write(
        dir.join(format!("native-shared-{tick}.rgba")),
        read(core, &core.copy_image()),
    )
    .unwrap();
    if tick == 465 && std::env::var_os("C141B_HDR").is_some() {
        let scene = &core.scene.as_ref().unwrap().pass;
        let color = crate::field::Field {
            texture: scene.color_texture().clone(),
            view: scene.color_view().clone(),
        };
        let copy = color.copy_to_buffer(&core.device, &core.queue, 8);
        std::fs::write(
            dir.join("native-shared-scene.bin"),
            copy.unpad(&read(core, &copy.buffer)),
        )
        .unwrap();
    }
    let water = core.watering.take();
    core.render_count -= 1;
    core.frame(None, false, false, None);
    std::fs::write(
        dir.join(format!("native-no-steam-{tick}.rgba")),
        read(core, &core.copy_image()),
    )
    .unwrap();
    core.watering = water;
    for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
        field.upload(
            &core.queue,
            &std::fs::read(dir.join(format!("native-{name}-{tick}.bin"))).unwrap(),
            8,
        );
    }
    if tick == 465 && std::env::var_os("C141B_HDR").is_some() {
        core.render_count -= 1;
        core.frame(None, false, false, None);
        std::fs::write(
            dir.join("native-tsl-metal-465.rgba"),
            read(core, &core.copy_image()),
        )
        .unwrap();
    }
    core.queue
        .write_buffer(&core.paddle.as_ref().unwrap().heat, 0, &previous);
}

pub(super) fn controls(core: &mut Core, dir: &Path) {
    let draw = |core: &mut Core| {
        core.frame(None, false, true, None);
        read(core, &core.copy_image())
    };
    let hot = draw(core);
    assert!(hot == draw(core), "rendu fixe non reproductible");
    let paddle = core.paddle.take().unwrap();
    let hidden = draw(core);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    encoder.clear_buffer(&paddle.heat, 0, None);
    core.queue.submit([encoder.finish()]);
    core.paddle = Some(paddle);
    let cold = draw(core);
    let changed = |a: &[u8], b: &[u8]| {
        a.as_chunks::<4>()
            .0
            .iter()
            .zip(b.as_chunks::<4>().0)
            .filter(|(p, q)| p != q)
            .count()
    };
    eprintln!(
        "palette chaude/froide {} pixels ; froide/masquée {} pixels",
        changed(&hot, &cold),
        changed(&cold, &hidden)
    );
    assert_ne!(changed(&hot, &cold), 0);
    assert_ne!(changed(&cold, &hidden), 0);
    for (name, data) in [("hot", hot), ("cold", cold), ("hidden", hidden)] {
        std::fs::write(dir.join(format!("paddle-{name}-465.rgba")), data).unwrap();
    }
}
