//! One device, fixed Bois M recipe, unchanged pass ordering and texture precision.
//! Timestamp and image readbacks are explicit bench operations, outside frame().
use crate::cpu::{hierarchy, number};
use serde_json::Value;
use std::collections::HashMap;
use wgpu::util::DeviceExt;

pub const WIDTH: u32 = 1280;
pub const HEIGHT: u32 = 900;
pub const SECTIONS: [&str; 6] = [
    "simulation",
    "occupancy-reduce",
    "occupancy-dilate",
    "light-volume",
    "raymarch",
    "composite",
];
pub const QUERIES_PER_FRAME: u32 = 12;
pub const MAX_FRAMES: u32 = 600;
const D: [u32; 3] = [64, 128, 64];
pub fn scene() -> Value {
    serde_json::from_str(include_str!("../assets/scene.json")).expect("embedded recipe")
}

pub struct Field {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
}
impl Field {
    fn new(
        device: &wgpu::Device,
        name: &str,
        d: [u32; 3],
        format: wgpu::TextureFormat,
        dimension: wgpu::TextureDimension,
        storage: bool,
    ) -> Self {
        let usage = wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_DST
            | wgpu::TextureUsages::COPY_SRC
            | if storage {
                wgpu::TextureUsages::STORAGE_BINDING
            } else if dimension == wgpu::TextureDimension::D2 {
                wgpu::TextureUsages::RENDER_ATTACHMENT
            } else {
                wgpu::TextureUsages::empty()
            };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(name),
            size: wgpu::Extent3d {
                width: d[0],
                height: d[1],
                depth_or_array_layers: d[2],
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension,
            format,
            usage,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        Self { texture, view }
    }
    fn upload(&self, queue: &wgpu::Queue, data: &[u8], bytes: u32) {
        let size = self.texture.size();
        queue.write_texture(
            self.texture.as_image_copy(),
            data,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(size.width * bytes),
                rows_per_image: Some(size.height),
            },
            size,
        );
    }
}
struct Compute {
    pipeline: wgpu::ComputePipeline,
    group: wgpu::BindGroup,
    count: u32,
}
struct Draw {
    pipeline: wgpu::RenderPipeline,
    group: wgpu::BindGroup,
}
struct Pressure {
    a: Field,
    b: Field,
    rhs: Field,
    solid: Field,
    uniform: wgpu::Buffer,
    dims: [u32; 3],
}
fn group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    entries: &[(u32, wgpu::BindingResource<'_>)],
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("S1 bindings"),
        layout,
        entries: &entries
            .iter()
            .map(|(binding, resource)| wgpu::BindGroupEntry {
                binding: *binding,
                resource: resource.clone(),
            })
            .collect::<Vec<_>>(),
    })
}
fn tex(f: &Field) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::TextureView(&f.view)
}
fn buf(b: &wgpu::Buffer) -> wgpu::BindingResource<'_> {
    b.as_entire_binding()
}
fn sampler(s: &wgpu::Sampler) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::Sampler(s)
}
fn compute(
    device: &wgpu::Device,
    pipeline: &wgpu::ComputePipeline,
    entries: &[(u32, wgpu::BindingResource<'_>)],
    count: u32,
) -> Compute {
    Compute {
        pipeline: pipeline.clone(),
        group: group(device, &pipeline.get_bind_group_layout(0), entries),
        count: count.div_ceil(64),
    }
}
fn module(device: &wgpu::Device, name: &str, code: String) -> wgpu::ShaderModule {
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(name),
        source: wgpu::ShaderSource::Wgsl(code.into()),
    })
}
fn draw(
    device: &wgpu::Device,
    module: &wgpu::ShaderModule,
    entry: &str,
    format: wgpu::TextureFormat,
    entries: &[(u32, wgpu::BindingResource<'_>)],
) -> Draw {
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(entry),
        layout: None,
        vertex: wgpu::VertexState {
            module,
            entry_point: Some("fullscreen"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        fragment: Some(wgpu::FragmentState {
            module,
            entry_point: Some(entry),
            compilation_options: Default::default(),
            targets: &[Some(format.into())],
        }),
        multiview_mask: None,
        cache: None,
    });
    let group = group(device, &pipeline.get_bind_group_layout(0), entries);
    Draw { pipeline, group }
}
fn normalized(v: [f64; 3]) -> [f64; 3] {
    let len = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    v.map(|x| x / len)
}
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn uniforms() -> Vec<f32> {
    let s = scene();
    let k = &s["combustion"];
    let f = &s["flow"];
    let r = &s["render"];
    let mut out = vec![0.0, 1.0 / 60.0, 1.8 / 128.0, 0.0];
    let mut push = |values: [f64; 4]| out.extend(values.map(|v| v as f32));
    push([
        number(k, "burnRate"),
        number(k, "ignitionHeat"),
        number(k, "ignitionWidth"),
        number(k, "heatRelease"),
    ]);
    push([
        number(k, "sootYield"),
        number(k, "radiativeCooling"),
        number(k, "linearCooling"),
        number(k, "sootOxidation"),
    ]);
    push([
        number(k, "sootOxidationHeat"),
        number(k, "sootOxidationFuelCut"),
        number(k, "sootDissipation"),
        number(k, "fuelDissipation"),
    ]);
    push([
        number(k, "expansion"),
        number(f, "buoyancy"),
        number(f, "sootWeight"),
        number(f, "vorticity"),
    ]);
    push([
        number(f, "vorticityFlameBoost"),
        number(f, "turbulence"),
        number(f, "turbulenceScale"),
        number(f, "turbulenceRise"),
    ]);
    push([0.0, 0.0, 0.0, number(f, "drag")]);
    push([
        number(r, "exposure"),
        number(r, "kelvinBase"),
        number(r, "kelvinPerHeat"),
        number(r, "heatFloor"),
    ]);
    push([
        number(r, "emissionGamma"),
        number(r, "gasGlow"),
        number(r, "blueStrength"),
        number(r, "blueSootCut"),
    ]);
    push([
        number(r, "sootExtinction"),
        number(r, "smokeAlbedo"),
        number(r, "anisotropy"),
        number(r, "detailAmplitude"),
    ]);
    push([
        number(r, "detailScale"),
        number(r, "detailRise"),
        number(r, "raySteps"),
        number(r, "lightSteps"),
    ]);
    let vector = |p: &Value, k: &str| std::array::from_fn(|i| p[k][i].as_f64().unwrap());
    for v in [
        normalized(vector(r, "lightDirection")),
        vector(r, "lightColor"),
        vector(r, "ambientColor"),
        vector(r, "blueColor"),
    ] {
        push([v[0], v[1], v[2], 0.0]);
    }
    let eye = vector(&s["camera"], "position");
    let target = vector(&s["camera"], "target");
    let forward = normalized(std::array::from_fn(|i| target[i] - eye[i]));
    let right = normalized(cross(forward, [0.0, 1.0, 0.0]));
    let up = cross(right, forward);
    let tangent = (number(&s["camera"], "fov").to_radians() / 2.0).tan();
    for v in [
        eye,
        forward,
        right.map(|v| v * tangent * f64::from(WIDTH) / f64::from(HEIGHT)),
        up.map(|v| v * tangent),
    ] {
        push([v[0], v[1], v[2], 0.0]);
    }
    push([
        f64::from(WIDTH / 2),
        f64::from(HEIGHT / 2),
        f64::from(WIDTH),
        f64::from(HEIGHT),
    ]);
    let linear = |v: f64| {
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    push([
        linear(11.0 / 255.0),
        linear(11.0 / 255.0),
        linear(14.0 / 255.0),
        0.0,
    ]);
    push([1.0, 1.0, 0.0, 0.0]);
    out.extend(
        s["brushes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_f64().unwrap() as f32),
    );
    out
}

pub struct Core {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub scalars: Field,
    pub output: Field,
    owned: Vec<Field>,
    pressure: Vec<Pressure>,
    sim_uniform: wgpu::Buffer,
    render_uniform: wgpu::Buffer,
    simulation: Vec<Compute>,
    clear: Vec<Compute>,
    lighting: Vec<Compute>,
    ray: Draw,
    composite: Draw,
    volume: Field,
    pub queries: Vec<wgpu::QuerySet>,
    pub query_resolve: wgpu::Buffer,
    pub query_read: wgpu::Buffer,
    pub step_count: u32,
    pub render_count: u32,
    disposed: bool,
}
impl Core {
    pub fn new(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
    ) -> Self {
        let v3 = |name: &str, d| {
            Field::new(
                &device,
                name,
                d,
                wgpu::TextureFormat::Rgba16Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let scalar = |name: &str, d| {
            Field::new(
                &device,
                name,
                d,
                wgpu::TextureFormat::R32Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let velocity = v3("velocity-a", D);
        let vel_b = v3("velocity-b", D);
        let scalars = v3("scalars-a", D);
        let scal_b = v3("scalars-b", D);
        let scal_c = v3("scalars-c", D);
        let curl = v3("curl", D);
        let mask = Field::new(
            &device,
            "solid-mask",
            D,
            wgpu::TextureFormat::R8Unorm,
            wgpu::TextureDimension::D3,
            false,
        );
        let solid_data = crate::cpu::solid_volume();
        mask.upload(&queue, &solid_data, 1);
        let noise = Field::new(
            &device,
            "noise",
            [64; 3],
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureDimension::D3,
            false,
        );
        noise.upload(&queue, &crate::cpu::noise_volume(), 4);
        let lut = Field::new(
            &device,
            "blackbody",
            [256, 1, 1],
            wgpu::TextureFormat::Rgba32Float,
            wgpu::TextureDimension::D2,
            false,
        );
        lut.upload(
            &queue,
            bytemuck::cast_slice(&crate::cpu::blackbody_lut()),
            16,
        );
        let solid: Vec<f32> = solid_data
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect();
        let cpu_levels = hierarchy([64, 128, 64], &solid);
        let pressure: Vec<Pressure> = cpu_levels
            .iter()
            .enumerate()
            .map(|(index, l)| {
                let dims = l.dims.map(|v| v as u32);
                let solid = scalar("mg-solid", dims);
                solid.upload(&queue, bytemuck::cast_slice(&l.solid), 4);
                let mut data = Vec::from(bytemuck::cast_slice::<u32, u8>(&[
                    dims[0], dims[1], dims[2], 0,
                ]));
                data.extend_from_slice(bytemuck::cast_slice(&[
                    ((1.8_f64 / 128.0) * 2_f64.powi(index as i32)).powi(2) as f32,
                    6.0 / 7.0,
                    1.0,
                    1.0,
                ]));
                let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("mg parameters"),
                    contents: &data,
                    usage: wgpu::BufferUsages::UNIFORM,
                });
                Pressure {
                    a: scalar("pressure-a", dims),
                    b: scalar("pressure-b", dims),
                    rhs: scalar("rhs", dims),
                    solid,
                    uniform,
                    dims,
                }
            })
            .collect();
        let u = uniforms();
        let ub = |name| {
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(name),
                contents: bytemuck::cast_slice(&u),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            })
        };
        let sim_uniform = ub("simulation parameters");
        let render_uniform = ub("render parameters");
        let linear = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("linear clamp"),
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let repeat = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("linear repeat"),
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let common = include_str!("../shaders/common.wgsl");
        let sim_module = module(
            &device,
            "simulation",
            format!("{common}\n{}", include_str!("../shaders/sim.wgsl")),
        );
        let mg_module = module(
            &device,
            "multigrid",
            include_str!("../shaders/multigrid.wgsl").into(),
        );
        let render_module = module(
            &device,
            "volume",
            format!("{common}\n{}", include_str!("../shaders/render.wgsl")),
        );
        let mut pipelines = HashMap::new();
        for (module, names) in [
            (
                &sim_module,
                &[
                    "clear_v",
                    "curl",
                    "advect",
                    "maccormack",
                    "react",
                    "velocity",
                    "divergence",
                    "project",
                ][..],
            ),
            (
                &mg_module,
                &["clear", "jacobi", "residual", "restrict_field", "prolong"][..],
            ),
            (
                &render_module,
                &["occupancy_reduce", "occupancy_dilate", "light_volume"][..],
            ),
        ] {
            for name in names {
                pipelines.insert(
                    *name,
                    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                        label: Some(name),
                        layout: None,
                        module,
                        entry_point: Some(name),
                        compilation_options: Default::default(),
                        cache: None,
                    }),
                );
            }
        }
        let sim = |name, entries: Vec<(u32, wgpu::BindingResource<'_>)>| {
            compute(&device, &pipelines[name], &entries, 524288)
        };
        let mut simulation = vec![
            sim(
                "curl",
                vec![(0, buf(&sim_uniform)), (3, tex(&velocity)), (9, tex(&curl))],
            ),
            sim(
                "advect",
                vec![
                    (0, buf(&sim_uniform)),
                    (1, sampler(&linear)),
                    (3, tex(&velocity)),
                    (4, tex(&scalars)),
                    (7, tex(&mask)),
                    (9, tex(&scal_b)),
                ],
            ),
            sim(
                "maccormack",
                vec![
                    (0, buf(&sim_uniform)),
                    (1, sampler(&linear)),
                    (3, tex(&velocity)),
                    (4, tex(&scalars)),
                    (5, tex(&scal_b)),
                    (7, tex(&mask)),
                    (9, tex(&scal_c)),
                ],
            ),
            sim(
                "react",
                vec![
                    (0, buf(&sim_uniform)),
                    (2, sampler(&repeat)),
                    (4, tex(&scal_c)),
                    (6, tex(&pressure[0].solid)),
                    (8, tex(&noise)),
                    (9, tex(&scalars)),
                ],
            ),
            sim(
                "velocity",
                vec![
                    (0, buf(&sim_uniform)),
                    (1, sampler(&linear)),
                    (2, sampler(&repeat)),
                    (3, tex(&velocity)),
                    (4, tex(&scalars)),
                    (5, tex(&curl)),
                    (6, tex(&pressure[0].solid)),
                    (7, tex(&mask)),
                    (8, tex(&noise)),
                    (9, tex(&vel_b)),
                ],
            ),
            sim(
                "divergence",
                vec![
                    (0, buf(&sim_uniform)),
                    (3, tex(&vel_b)),
                    (4, tex(&scalars)),
                    (6, tex(&pressure[0].solid)),
                    (10, tex(&pressure[0].rhs)),
                ],
            ),
        ];
        let mut clear = vec![];
        for field in [&velocity, &vel_b, &scalars, &scal_b, &scal_c] {
            clear.push(sim("clear_v", vec![(9, tex(field))]));
        }
        let mg = |name, l: &Pressure, extra: Vec<(u32, wgpu::BindingResource<'_>)>| {
            let mut e = vec![(0, buf(&l.uniform))];
            e.extend(extra);
            compute(&device, &pipelines[name], &e, l.dims.iter().product())
        };
        let smooth = |l: &Pressure, in_a: bool| {
            mg(
                "jacobi",
                l,
                vec![
                    (1, tex(if in_a { &l.a } else { &l.b })),
                    (2, tex(&l.rhs)),
                    (3, tex(&l.solid)),
                    (5, tex(if in_a { &l.b } else { &l.a })),
                ],
            )
        };
        for l in &pressure {
            for field in [&l.a, &l.b, &l.rhs] {
                clear.push(mg("clear", l, vec![(5, tex(field))]));
            }
        }
        for l in 0..pressure.len() - 1 {
            let fine = &pressure[l];
            let coarse = &pressure[l + 1];
            simulation.push(smooth(fine, true));
            simulation.push(smooth(fine, false));
            simulation.push(mg(
                "residual",
                fine,
                vec![
                    (1, tex(&fine.a)),
                    (2, tex(&fine.rhs)),
                    (3, tex(&fine.solid)),
                    (5, tex(&fine.b)),
                ],
            ));
            simulation.push(mg(
                "restrict_field",
                coarse,
                vec![
                    (1, tex(&fine.b)),
                    (5, tex(&coarse.rhs)),
                    (6, tex(&coarse.a)),
                ],
            ));
        }
        let last = pressure.last().unwrap();
        for i in 0..6 {
            simulation.push(smooth(last, i % 2 == 0));
        }
        for l in (0..pressure.len() - 1).rev() {
            let fine = &pressure[l];
            let coarse = &pressure[l + 1];
            simulation.push(mg(
                "prolong",
                fine,
                vec![
                    (1, tex(&fine.a)),
                    (3, tex(&fine.solid)),
                    (4, tex(&coarse.a)),
                    (5, tex(&fine.b)),
                ],
            ));
            simulation.push(smooth(fine, false));
        }
        simulation.push(sim(
            "project",
            vec![
                (0, buf(&sim_uniform)),
                (3, tex(&vel_b)),
                (4, tex(&pressure[0].a)),
                (6, tex(&pressure[0].solid)),
                (9, tex(&velocity)),
            ],
        ));
        assert_eq!(simulation.len(), 49);
        let light = v3("light-volume", [32, 64, 32]);
        let raw = scalar("occupancy-raw", [16, 32, 16]);
        let occupancy = scalar("occupancy", [16, 32, 16]);
        let lighting = vec![
            compute(
                &device,
                &pipelines["occupancy_reduce"],
                &[
                    (0, buf(&render_uniform)),
                    (3, tex(&scalars)),
                    (4, tex(&mask)),
                    (10, tex(&raw)),
                ],
                8192,
            ),
            compute(
                &device,
                &pipelines["occupancy_dilate"],
                &[(10, tex(&occupancy)), (11, tex(&raw))],
                8192,
            ),
            compute(
                &device,
                &pipelines["light_volume"],
                &[
                    (0, buf(&render_uniform)),
                    (1, sampler(&linear)),
                    (3, tex(&scalars)),
                    (4, tex(&mask)),
                    (9, tex(&light)),
                ],
                65536,
            ),
        ];
        let volume = Field::new(
            &device,
            "volume",
            [WIDTH / 2, HEIGHT / 2, 1],
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureDimension::D2,
            false,
        );
        let output = Field::new(
            &device,
            "output",
            [WIDTH, HEIGHT, 1],
            output_format,
            wgpu::TextureDimension::D2,
            false,
        );
        let ray = draw(
            &device,
            &render_module,
            "raymarch",
            wgpu::TextureFormat::Rgba16Float,
            &[
                (0, buf(&render_uniform)),
                (1, sampler(&linear)),
                (2, sampler(&repeat)),
                (3, tex(&scalars)),
                (4, tex(&mask)),
                (5, tex(&noise)),
                (6, tex(&light)),
                (7, tex(&occupancy)),
                (8, tex(&lut)),
            ],
        );
        let composite = draw(
            &device,
            &render_module,
            "composite",
            output_format,
            &[
                (0, buf(&render_uniform)),
                (1, sampler(&linear)),
                (12, tex(&volume)),
            ],
        );
        let queries = (0..2)
            .map(|_| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("explicit S1 campaign"),
                    ty: wgpu::QueryType::Timestamp,
                    count: 3840,
                })
            })
            .collect();
        let qb = |name, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(name),
                size: u64::from(MAX_FRAMES * 32) * 8,
                usage,
                mapped_at_creation: false,
            })
        };
        let query_resolve = qb(
            "timestamp resolve",
            wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        );
        let query_read = qb(
            "timestamp readback",
            wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        );
        Self {
            device,
            queue,
            scalars,
            output,
            owned: vec![
                velocity, vel_b, scal_b, scal_c, curl, mask, noise, lut, light, raw, occupancy,
            ],
            pressure,
            sim_uniform,
            render_uniform,
            simulation,
            clear,
            lighting,
            ray,
            composite,
            volume,
            queries,
            query_resolve,
            query_read,
            step_count: 0,
            render_count: 0,
            disposed: false,
        }
    }
    fn dispatch(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        passes: &[Compute],
        section: &str,
        query: Option<u32>,
    ) {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some(section),
            timestamp_writes: query.map(|q| wgpu::ComputePassTimestampWrites {
                query_set: &self.queries[(q / 3840) as usize],
                beginning_of_pass_write_index: Some(q % 3840),
                end_of_pass_write_index: Some(q % 3840 + 1),
            }),
        });
        for p in passes {
            pass.set_pipeline(&p.pipeline);
            pass.set_bind_group(0, &p.group, &[]);
            pass.dispatch_workgroups(p.count, 1, 1);
        }
    }
    fn render_pass(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        p: &Draw,
        target: &wgpu::TextureView,
        label: &str,
        query: Option<u32>,
    ) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some(label),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: query.map(|q| wgpu::RenderPassTimestampWrites {
                query_set: &self.queries[(q / 3840) as usize],
                beginning_of_pass_write_index: Some(q % 3840),
                end_of_pass_write_index: Some(q % 3840 + 1),
            }),
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&p.pipeline);
        pass.set_bind_group(0, &p.group, &[]);
        pass.draw(0..3, 0..1);
    }
    pub fn reset(&mut self) {
        assert!(!self.disposed);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.dispatch(&mut encoder, &self.clear, "reset", None);
        self.queue.submit([encoder.finish()]);
        self.step_count = 0;
        self.render_count = 0;
    }
    /// Exactly one 1/60 s step and one render; no map, poll or fence in this method.
    pub fn frame(
        &mut self,
        query_frame: Option<u32>,
        step: bool,
        freeze_jitter: bool,
        target: Option<&wgpu::TextureView>,
    ) {
        assert!(!self.disposed);
        assert!(query_frame.is_none_or(|f| f < MAX_FRAMES));
        let base = query_frame.map(|f| f * 12);
        let dt = 1.0 / 60.0;
        self.queue.write_buffer(
            &self.sim_uniform,
            0,
            bytemuck::cast_slice(&[self.step_count as f32 * dt, dt, 1.8 / 128.0, 0.0]),
        );
        if step {
            self.step_count += 1;
        }
        self.queue.write_buffer(
            &self.render_uniform,
            0,
            bytemuck::cast_slice(&[
                self.step_count as f32 * dt,
                dt,
                1.8 / 128.0,
                if freeze_jitter {
                    0.0
                } else {
                    (self.render_count % 4096) as f32
                },
            ]),
        );
        let mut encoder = self.device.create_command_encoder(&Default::default());
        if step {
            self.dispatch(&mut encoder, &self.simulation, "simulation", base);
        }
        for (i, p) in self.lighting.iter().enumerate() {
            self.dispatch(
                &mut encoder,
                std::slice::from_ref(p),
                SECTIONS[i + 1],
                base.map(|q| q + 2 * (i as u32 + 1)),
            );
        }
        self.render_pass(
            &mut encoder,
            &self.ray,
            &self.volume.view,
            "raymarch",
            base.map(|q| q + 8),
        );
        self.render_pass(
            &mut encoder,
            &self.composite,
            target.unwrap_or(&self.output.view),
            "composite",
            base.map(|q| q + 10),
        );
        self.queue.submit([encoder.finish()]);
        self.render_count += 1;
    }
    pub fn resolve_timestamps(&self, frames: u32) {
        assert!((1..=MAX_FRAMES).contains(&frames));
        let count = frames * 32;
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for f in 0..frames {
            encoder.resolve_query_set(
                &self.queries[(f / 320) as usize],
                (f % 320) * 12..(f % 320) * 12 + 12,
                &self.query_resolve,
                u64::from(f) * 256,
            );
        }
        encoder.copy_buffer_to_buffer(
            &self.query_resolve,
            0,
            &self.query_read,
            0,
            u64::from(count) * 8,
        );
        self.queue.submit([encoder.finish()]);
    }
    pub fn timestamp_rows(&self, bytes: &[u8]) -> Vec<[f64; 6]> {
        let ticks: Vec<u64> = bytes
            .chunks_exact(8)
            .map(|b| u64::from_le_bytes(b.try_into().unwrap()))
            .collect();
        let period = f64::from(self.queue.get_timestamp_period());
        ticks
            .chunks_exact(32)
            .map(|t| {
                std::array::from_fn(|s| {
                    assert!(
                        t[s * 2] > 0 && t[s * 2 + 1] >= t[s * 2],
                        "invalid GPU timestamp: section {s}, start {}, end {}",
                        t[s * 2],
                        t[s * 2 + 1]
                    );
                    (t[s * 2 + 1] - t[s * 2]) as f64 * period / 1e6
                })
            })
            .collect()
    }
    /// Explicit image export only. 1280*4 is already aligned to 256 bytes.
    pub fn copy_image(&self) -> wgpu::Buffer {
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("explicit image readback"),
            size: u64::from(WIDTH * HEIGHT * 4),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            self.output.texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(WIDTH * 4),
                    rows_per_image: Some(HEIGHT),
                },
            },
            self.output.texture.size(),
        );
        self.queue.submit([encoder.finish()]);
        buffer
    }
    /// Restore a held RGBA16F scalar field, explicitly from a comparison capture.
    pub fn upload_scalars(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() != 524288 * 8 {
            return Err("RGBA16F field length mismatch".into());
        }
        self.scalars.upload(&self.queue, bytes, 8);
        Ok(())
    }
    pub fn dispose(&mut self) {
        if self.disposed {
            return;
        }
        self.disposed = true;
        for f in self
            .owned
            .iter()
            .chain([&self.scalars, &self.output, &self.volume])
        {
            f.texture.destroy();
        }
        for l in &self.pressure {
            for f in [&l.a, &l.b, &l.rhs, &l.solid] {
                f.texture.destroy();
            }
            l.uniform.destroy();
        }
        self.sim_uniform.destroy();
        self.render_uniform.destroy();
        self.query_read.destroy();
        self.query_resolve.destroy();
        for query in &self.queries {
            query.destroy();
        }
        self.device.destroy();
    }
}
impl Drop for Core {
    fn drop(&mut self) {
        self.dispose();
    }
}

pub async fn request_device(
    adapter: &wgpu::Adapter,
) -> Result<(wgpu::Device, wgpu::Queue), String> {
    let required = wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::FLOAT32_FILTERABLE;
    if !adapter.features().contains(required) {
        return Err("timestamp-query and float32-filterable are required by S1".into());
    }
    adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("Flame S1 single device"),
            required_features: required,
            required_limits: wgpu::Limits::default(),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())
}
