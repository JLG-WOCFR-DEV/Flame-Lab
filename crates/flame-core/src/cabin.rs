//! GPU-owned wood stock and fall history, allocated once per native Cabane grid.
use crate::{
    cpu::cabin::Layout,
    field::{Field, Pressure},
    grid::Grid,
    pipeline::*,
};
use wgpu::util::DeviceExt;

pub(crate) struct CabinGpu {
    pub(crate) wood: wgpu::Buffer,
    pub(crate) ember_box: Option<crate::cpu::embers::WoodBox>,
    cells: wgpu::Buffer,
    next: wgpu::Buffer,
    falls: wgpu::Buffer,
    #[cfg(test)]
    partial: wgpu::Buffer,
    external: wgpu::Buffer,
    initial: Vec<[f32; 4]>,
    mask_bytes: wgpu::Buffer,
    row: u32,
    pyrolysis: Compute,
    tick: Vec<Compute>,
    coarse: Vec<Compute>,
}
fn run(e: &mut wgpu::CommandEncoder, c: &Compute) {
    let mut p = e.begin_compute_pass(&Default::default());
    p.set_pipeline(&c.pipeline);
    p.set_bind_group(0, &c.group, &[]);
    p.dispatch_workgroups(c.count.min(65535), c.count.div_ceil(65535), 1);
}
impl CabinGpu {
    pub(crate) fn copy_state(&self, to: &Self, encoder: &mut wgpu::CommandEncoder) {
        for (src, dst) in [
            (&self.wood, &to.wood),
            (&self.falls, &to.falls),
            (&self.external, &to.external),
        ] {
            encoder.copy_buffer_to_buffer(src, 0, dst, 0, src.size());
        }
    }

    pub fn new(
        d: &wgpu::Device,
        domain: (&Grid, &[crate::recipe::Solid]),
        u: &wgpu::Buffer,
        mask: &Field,
        gas: &Field,
        pressure: &[Pressure],
    ) -> Result<Self, String> {
        let (grid, solids) = domain;
        let [nx, ny, nz] = grid.dims;
        if !nx.is_multiple_of(4)
            || grid.cell_count * 16 > d.limits().max_storage_buffer_binding_size as usize
        {
            return Err("Dimensions du stock Cabane hors limites".into());
        }
        let layout = Layout::with_solids(grid, solids);
        let count = grid.cell_count as u32;
        let buffer = |label, data: &[u8]| {
            d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(label),
                contents: data,
                usage: wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_SRC
                    | wgpu::BufferUsages::COPY_DST,
            })
        };
        let initial: Vec<_> = layout
            .reset()
            .into_iter()
            .map(|w| [w, 0., 0., 0.])
            .collect();
        let wood = buffer("wood", bytemuck::cast_slice(&initial));
        let next = buffer("next wood", bytemuck::cast_slice(&initial));
        let cells: Vec<_> = layout
            .groups
            .iter()
            .enumerate()
            .map(|(i, g)| {
                [
                    u32::from_le_bytes(*g),
                    u32::from(layout.occupancy[i]) | (u32::from(layout.combustible[i]) << 8),
                ]
            })
            .collect();
        let cells = buffer("cabin layout", bytemuck::cast_slice(&cells));
        let external = buffer(
            "external solids",
            bytemuck::cast_slice(&vec![0u32; grid.cell_count]),
        );
        let falls = buffer("fall times", bytemuck::cast_slice(&[-1f32; 8]));
        let partial = buffer(
            "support slices",
            bytemuck::cast_slice(&vec![0f32; nz as usize * 8]),
        );
        let limits = buffer(
            "support limits",
            bytemuck::cast_slice(&std::array::from_fn::<_, 8, _>(|g| {
                [layout.initial[g], layout.thresholds[g]]
            })),
        );
        let row = nx.div_ceil(256) * 256;
        let mask_bytes = buffer("padded mask", &vec![0; (row * ny * nz) as usize]);
        let source = format!(
            "const D=vec3i({nx},{ny},{nz}); const CELL_COUNT={count}u; const ROW_WORDS={}u; const SIZE=vec3f({:?},{:?},{:?}); const ORIGIN=vec3f({:?},0.,{:?});\n{}\n{}",
            row / 4,
            grid.world_size[0],
            grid.world_size[1],
            grid.world_size[2],
            grid.origin()[0],
            grid.origin()[2],
            include_str!("../shaders/common.wgsl"),
            include_str!("../shaders/cabin.wgsl")
        );
        let m = module(d, "cabin", source);
        let pass = |name, entries: &[(u32, wgpu::BindingResource)], n| {
            let p = d.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(name),
                layout: None,
                module: &m,
                entry_point: Some(name),
                compilation_options: Default::default(),
                cache: None,
            });
            compute(d, &p, entries, n)
        };
        let pyrolysis = pass(
            "pyrolysis",
            &[
                (0, buf(u)),
                (1, buf(&cells)),
                (2, buf(&wood)),
                (3, buf(&next)),
                (4, tex(mask)),
                (5, tex(gas)),
                (7, buf(&falls)),
            ],
            count,
        );
        let tick = vec![
            pass(
                "sum_support",
                &[
                    (1, buf(&cells)),
                    (2, buf(&wood)),
                    (4, tex(mask)),
                    (8, buf(&partial)),
                ],
                8 * nz,
            ),
            pass(
                "decide",
                &[
                    (0, buf(u)),
                    (7, buf(&falls)),
                    (8, buf(&partial)),
                    (9, buf(&limits)),
                ],
                8,
            ),
            pass(
                "effective",
                &[
                    (1, buf(&cells)),
                    (2, buf(&wood)),
                    (7, buf(&falls)),
                    (10, buf(&mask_bytes)),
                    (11, tex(&pressure[0].solid)),
                    (12, buf(&external)),
                ],
                count / 4,
            ),
        ];
        let coarse = pressure
            .windows(2)
            .map(|p| {
                pass(
                    "coarse",
                    &[(4, tex(&p[0].solid)), (11, tex(&p[1].solid))],
                    p[1].dims.iter().product(),
                )
            })
            .collect();
        Ok(Self {
            ember_box: crate::cpu::embers::WoodBox::from_mask(grid, &layout.combustible),
            wood,
            cells,
            next,
            falls,
            #[cfg(test)]
            partial,
            external,
            initial,
            mask_bytes,
            row,
            pyrolysis,
            tick,
            coarse,
        })
    }
    pub fn external(&self, q: &wgpu::Queue, data: &[u8]) {
        let mut cells = vec![0u32; self.initial.len()];
        for (c, v) in cells.iter_mut().zip(data) {
            *c = u32::from(*v);
        }
        q.write_buffer(&self.external, 0, bytemuck::cast_slice(&cells));
    }
    pub fn reset(&self, q: &wgpu::Queue) {
        q.write_buffer(&self.wood, 0, bytemuck::cast_slice(&self.initial));
        q.write_buffer(&self.falls, 0, bytemuck::cast_slice(&[-1f32; 8]));
    }
    pub fn mask(&self, e: &mut wgpu::CommandEncoder, mask: &Field) {
        run(e, &self.tick[2]);
        let size = mask.texture.size();
        e.copy_buffer_to_texture(
            wgpu::TexelCopyBufferInfo {
                buffer: &self.mask_bytes,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.row),
                    rows_per_image: Some(size.height),
                },
            },
            mask.texture.as_image_copy(),
            size,
        );
        for c in &self.coarse {
            run(e, c);
        }
    }
    pub fn step(&self, e: &mut wgpu::CommandEncoder, mask: &Field, tick: u32) {
        if tick > 0 && tick.is_multiple_of(60) {
            for c in &self.tick[..2] {
                run(e, c);
            }
            self.mask(e, mask);
        }
        run(e, &self.pyrolysis);
        e.copy_buffer_to_buffer(&self.next, 0, &self.wood, 0, self.wood.size());
    }
    pub fn bind_scene(
        &self,
        pass: &mut crate::scene::ScenePass,
        d: &wgpu::Device,
        grid: &Grid,
        clock: &wgpu::Buffer,
        noise: &Field,
    ) {
        #[derive(serde::Deserialize)]
        struct Scene {
            draws: Vec<[i32; 2]>,
        }
        #[derive(serde::Deserialize)]
        struct Fall {
            pivot: [f32; 3],
            axis: [f32; 3],
            angle: f32,
            drop: f32,
        }
        #[derive(serde::Deserialize)]
        struct Cabin {
            collapse: Vec<Fall>,
        }
        let scene: Scene =
            serde_json::from_str(include_str!("../assets/native-cabin-scene.json")).unwrap();
        let data: Cabin =
            serde_json::from_str(include_str!("../assets/native-cabin.json")).unwrap();
        let groups: Vec<_> = data
            .collapse
            .iter()
            .map(|g| {
                [
                    g.pivot[0], g.pivot[1], g.pivot[2], g.drop, g.axis[0], g.axis[1], g.axis[2],
                    g.angle,
                ]
            })
            .collect();
        let storage = |data: &[u8]| {
            d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("Cabane draws"),
                usage: wgpu::BufferUsages::STORAGE,
                contents: data,
            })
        };
        let repeat = d.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let [nx, ny, nz] = grid.dims;
        let [x, y, z] = grid.origin();
        let source = format!(
            "const LOG_D=vec3i({nx},{ny},{nz});const LOG_ORIGIN=vec3f({x:?},{y:?},{z:?});const LOG_H={:?};\n{}\n{}",
            grid.cell_size,
            crate::scene::SCENE_SHADER.replace("@group(2)", "@group(3)"),
            include_str!("../shaders/cabin_scene.wgsl")
        );
        pass.bind_cabin(
            source,
            &[
                (0, buf(&self.wood)),
                (1, buf(&self.cells)),
                (2, buf(&self.falls)),
                (3, buf(&storage(bytemuck::cast_slice(&scene.draws)))),
                (4, buf(&storage(bytemuck::cast_slice(&groups)))),
                (5, buf(clock)),
                (6, tex(noise)),
                (7, sampler(&repeat)),
            ],
        );
    }
    pub fn reaction(
        &self,
        d: &wgpu::Device,
        grid: &Grid,
        u: &wgpu::Buffer,
        native: Option<&wgpu::Buffer>,
        inputs: [&Field; 4],
    ) -> Compute {
        let [transport, pressure, noise, output] = inputs;
        let [mut source, _, _] = shader_sources(grid);
        source.push_str(include_str!("../shaders/cabin_reaction.wgsl"));
        let m = module(d, "cabin gas reaction", source);
        let pipeline = d.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("cabin gas reaction"),
            layout: None,
            module: &m,
            entry_point: Some("react_cabin"),
            compilation_options: Default::default(),
            cache: None,
        });
        let repeat = d.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let fallback;
        let options = match native {
            Some(buffer) => buffer,
            None => {
                fallback = d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("neutral fuel profiles"),
                    contents: &[0; 144],
                    usage: wgpu::BufferUsages::UNIFORM,
                });
                &fallback
            }
        };
        compute(
            d,
            &pipeline,
            &[
                (0, buf(u)),
                (2, sampler(&repeat)),
                (4, tex(transport)),
                (6, tex(pressure)),
                (8, tex(noise)),
                (9, tex(output)),
                (12, buf(options)),
                (13, buf(&self.wood)),
            ],
            grid.cell_count as u32,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        context::{campaign_lock, request_device},
        grid::Tier,
        recipe,
        sim::Core,
    };
    use serde_json::Value;

    fn read(d: &wgpu::Device, b: &wgpu::Buffer) -> Vec<u8> {
        let (tx, rx) = std::sync::mpsc::channel();
        b.map_async(wgpu::MapMode::Read, .., move |r| tx.send(r).unwrap());
        d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        rx.recv().unwrap().unwrap();
        let data = b.get_mapped_range(..).unwrap().to_vec();
        b.unmap();
        data
    }

    #[test]
    #[ignore = "C141 Cabane, Metal, verrou de campagne partagé"]
    fn metal_collapse() {
        let _lock = campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (d, q) = pollster::block_on(request_device(&adapter)).unwrap();
        let r = recipe::native("cabane").unwrap();
        let grid = r.grid(Tier::S);
        let layout = Layout::new(&grid);
        let mut core = Core::with_native_grid(
            d.clone(),
            q.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            r,
            grid,
        )
        .unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(crate::scene::CoreScene::new(&d, &q, "cabane", core.render.size()).unwrap());
        core.bind_scene().unwrap();
        core.reset();
        core.frame(None, false, false, None);
        let cabin = core.cabin.as_ref().unwrap();
        let mut hot = cabin.initial.clone();
        for (i, c) in hot.iter_mut().enumerate() {
            if c[0] > 0. {
                c[1] = if i % 2 == 1 { 0.6 } else { 0.8 };
            }
        }
        q.write_buffer(&cabin.wood, 0, bytemuck::cast_slice(&hot));
        let gas = vec![[0u16, half::f16::ONE.to_bits(), 0, 0]; hot.len()];
        core.scalars.upload(&q, bytemuck::cast_slice(&gas), 8);
        core.step();
        let cabin = core.cabin.as_ref().unwrap();
        let probe = d.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: cabin.wood.size(),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut e = d.create_command_encoder(&Default::default());
        e.copy_buffer_to_buffer(&cabin.wood, 0, &probe, 0, cabin.wood.size());
        q.submit([e.finish()]);
        let bytes = read(&d, &probe);
        let stock = bytemuck::cast_slice::<u8, [f32; 4]>(&bytes);
        let samples: Vec<[f64; 5]> =
            serde_json::from_str(include_str!("../assets/cabin-heated.json")).unwrap();
        for [index, w, theta, release, char] in samples {
            for (actual, expected) in stock[index as usize].iter().zip([w, theta, release, char]) {
                assert!((f64::from(*actual) - expected).abs() < 2e-6);
            }
        }
        core.reset();
        let frames: Vec<Value> =
            serde_json::from_str(include_str!("../assets/cabin-collapse.json")).unwrap();
        for (tick, expected) in frames.iter().enumerate() {
            let cabin = core.cabin.as_ref().unwrap();
            let mut cells = cabin.initial.clone();
            for (i, g) in layout.groups.iter().enumerate() {
                if (tick >= 1 && g[1] & 8 != 0)
                    || (tick >= 2 && g[1] != 0)
                    || (tick >= 3 && g[2] != 0)
                {
                    cells[i][0] = 0.;
                }
            }
            q.write_buffer(&cabin.wood, 0, bytemuck::cast_slice(&cells));
            let bytes = cabin.partial.size();
            let probe = d.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: bytes,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let mut e = d.create_command_encoder(&Default::default());
            run(&mut e, &cabin.tick[0]);
            e.copy_buffer_to_buffer(&cabin.partial, 0, &probe, 0, bytes);
            q.submit([e.finish()]);
            let data = read(&d, &probe);
            let mut sums = [0f32; 8];
            for slice in bytemuck::cast_slice::<u8, f32>(&data).as_chunks::<8>().0 {
                for g in 0..8 {
                    sums[g] += slice[g];
                }
            }
            for (g, sum) in sums.iter().enumerate() {
                let reference = expected["sums"][g].as_f64().unwrap();
                assert!((f64::from(*sum) - reference).abs() <= 0.001 * reference.max(1.));
            }
            core.volumetric_mut().unwrap().step_count = 60 * tick as u32;
            core.step();
            let mask = core.mask.copy_to_buffer(&d, &q, 1);
            let bytes = mask.unpad(&read(&d, &mask.buffer));
            let edges: Vec<_> = (0..bytes.len())
                .filter(|&i| (bytes[i] > 127) != (i > 0 && bytes[i - 1] > 127))
                .collect();
            assert_eq!(serde_json::json!(edges), expected["edges"]);
            let cabin = core.cabin.as_ref().unwrap();
            let buffer = d.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: 32,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let mut e = d.create_command_encoder(&Default::default());
            e.copy_buffer_to_buffer(&cabin.falls, 0, &buffer, 0, 32);
            q.submit([e.finish()]);
            let data = read(&d, &buffer);
            for (g, t) in bytemuck::cast_slice::<u8, f32>(&data).iter().enumerate() {
                let state = &expected["states"][g];
                assert_eq!(
                    *t,
                    if state["collapsed"] == 1 {
                        state["time"].as_f64().unwrap() as f32
                    } else {
                        -1.
                    }
                );
            }
        }
        core.set_decor_light(crate::render::decor_light::DecorLightMode::Field)
            .unwrap();
        core.set_props(&[crate::scene::reference().floor]).unwrap();
        core.resize(96, 64).unwrap();
        core.frame(None, false, false, None);
        d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    }
    #[test]
    #[ignore = "Captures Cabane C44, verrou GPU partagé"]
    fn native_images() {
        let _lock = campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (d, q) = pollster::block_on(request_device(&adapter)).unwrap();
        let r = recipe::native("cabane").unwrap();
        let doc = serde_json::json!({"version":1,"preset":"cabane","tier":"S","camera":r.camera,"flow":{},"combustion":{},"render":r.render});
        let plan =
            recipe::DocumentRecipe::prepare(&crate::document::parse(&doc.to_string()).unwrap())
                .unwrap();
        let mut core = Core::with_native_grid(
            d.clone(),
            q.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            plan.recipe,
            plan.grid,
        )
        .unwrap();
        let look = core.render.native_look().unwrap();
        assert_eq!(
            (look.fire_glow, look.edge_fade, look.sharpen),
            (0.2, 1., 1.)
        );
        assert_eq!(
            (
                core.render.params().soot_extinction,
                core.render.params().smoke_albedo
            ),
            (12., 0.5)
        );
        core.volumetric_mut().unwrap().scene =
            Some(crate::scene::CoreScene::new(&d, &q, "cabane", [1280, 900]).unwrap());
        core.bind_scene().unwrap();
        core.set_decor_light(crate::render::decor_light::DecorLightMode::Field)
            .unwrap();
        core.set_heat_haze_profile("balanced", None, false).unwrap();
        core.resize(1280, 900).unwrap();
        core.set_framing_offset(0.);
        core.reset();
        let isolated = std::env::var("C141_VOLUME_ONLY").as_deref() == Ok("1");
        if isolated {
            core.set_decor_light(crate::render::decor_light::DecorLightMode::Point)
                .unwrap();
            core.volumetric_mut()
                .unwrap()
                .scene
                .as_mut()
                .unwrap()
                .external_light = Some(Default::default());
            core.set_ember_rate(0.).unwrap();
        }
        let fields = std::env::var("C141_FIELDS").as_deref() == Ok("1");
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../artifacts/refonte")
            .join("C141a-socle");
        let dir = if isolated {
            dir.join("volume-only")
        } else {
            dir
        };
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("camera.json"),
            serde_json::to_string(&core.get_camera_pose()).unwrap(),
        )
        .unwrap();
        for step in 0..=120 {
            core.frame(None, step > 0, false, None);
            if fields && [1, 30, 120].contains(&step) {
                for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
                    let copy = field.copy_to_buffer(&d, &q, 8);
                    std::fs::write(
                        dir.join(format!("native-{name}-{step}.bin")),
                        copy.unpad(&read(&d, &copy.buffer)),
                    )
                    .unwrap();
                }
                let wood = &core.cabin.as_ref().unwrap().wood;
                let probe = d.create_buffer(&wgpu::BufferDescriptor {
                    label: None,
                    size: wood.size(),
                    usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                let mut encoder = d.create_command_encoder(&Default::default());
                encoder.copy_buffer_to_buffer(wood, 0, &probe, 0, wood.size());
                q.submit([encoder.finish()]);
                std::fs::write(
                    dir.join(format!("native-wood-{step}.bin")),
                    read(&d, &probe),
                )
                .unwrap();
            }
            if [0, 30, 120].contains(&step) {
                if fields {
                    for (name, field) in core.render.cabin_probe_fields() {
                        let copy = field.copy_to_buffer(&d, &q, 8);
                        std::fs::write(
                            dir.join(format!("native-{name}-{step}.bin")),
                            copy.unpad(&read(&d, &copy.buffer)),
                        )
                        .unwrap();
                    }
                    let scene = &core.scene.as_ref().unwrap().pass;
                    let image = Field {
                        texture: scene.color_texture().clone(),
                        view: scene.color_view().clone(),
                    };
                    let copy = image.copy_to_buffer(&d, &q, 8);
                    std::fs::write(
                        dir.join(format!("native-scene-{step}.bin")),
                        copy.unpad(&read(&d, &copy.buffer)),
                    )
                    .unwrap();
                    let copy = core
                        .decor_light()
                        .unwrap()
                        .irradiance
                        .copy_to_buffer(&d, &q, 8);
                    std::fs::write(
                        dir.join(format!("native-irradiance-{step}.bin")),
                        copy.unpad(&read(&d, &copy.buffer)),
                    )
                    .unwrap();
                }
                std::fs::write(
                    dir.join(format!("native-{step}.rgba")),
                    read(&d, &core.copy_image()),
                )
                .unwrap();
            }
            if step % 12 == 0 {
                d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            }
        }
        if fields {
            core.set_decor_light(crate::render::decor_light::DecorLightMode::Point)
                .unwrap();
            core.reset();
            core.frame(None, false, false, None);
            std::fs::write(
                dir.join("native-cold-point.rgba"),
                read(&d, &core.copy_image()),
            )
            .unwrap();
            core.volumetric_mut()
                .unwrap()
                .scene
                .as_mut()
                .unwrap()
                .external_light = Some(Default::default());
            core.frame(None, false, false, None);
            std::fs::write(
                dir.join("native-cold-no-point.rgba"),
                read(&d, &core.copy_image()),
            )
            .unwrap();
        }
    }
}
