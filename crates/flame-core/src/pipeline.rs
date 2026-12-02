//! Shader registry and immutable bind groups. WGSL is embedded at build time.
use crate::{
    field::{Field, Pressure, SimFields},
    grid::Grid,
};
use std::collections::HashMap;
pub(crate) struct Compute {
    pub(crate) pipeline: wgpu::ComputePipeline,
    pub(crate) group: wgpu::BindGroup,
    pub(crate) count: u32,
}
pub(crate) struct Draw {
    pub(crate) pipeline: wgpu::RenderPipeline,
    pub(crate) group: wgpu::BindGroup,
}
pub(crate) fn group(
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
pub(crate) fn tex(f: &Field) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::TextureView(&f.view)
}
pub(crate) fn buf(b: &wgpu::Buffer) -> wgpu::BindingResource<'_> {
    b.as_entire_binding()
}
pub(crate) fn sampler(s: &wgpu::Sampler) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::Sampler(s)
}
pub(crate) fn compute(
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
pub(crate) fn module(device: &wgpu::Device, name: &str, code: String) -> wgpu::ShaderModule {
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(name),
        source: wgpu::ShaderSource::Wgsl(code.into()),
    })
}
pub(crate) fn draw(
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

/// Specialize domain constants as the TS solver does, never rewrite kernel arithmetic.
pub fn shader_sources(grid: &Grid) -> [String; 3] {
    let d = grid.dims;
    let size = grid.world_size;
    let origin = grid.origin();
    let cd = d.map(|v| v.div_ceil(4));
    let domain = format!(
        "const D=vec3i({},{},{});\nconst SIZE=vec3f({:?},{:?},{:?});\nconst ORIGIN=vec3f({:?},{:?},{:?});\nconst CD=vec3i({},{},{});\nconst CELL_COUNT={}u;\nconst LIGHT_COUNT={}u;\nconst OCCUPANCY_COUNT={}u;\n",
        d[0],
        d[1],
        d[2],
        size[0],
        size[1],
        size[2],
        origin[0],
        origin[1],
        origin[2],
        cd[0],
        cd[1],
        cd[2],
        grid.cell_count,
        d.map(|v| v.div_ceil(2)).iter().product::<u32>(),
        cd.iter().product::<u32>()
    );
    let common = include_str!("../shaders/common.wgsl");
    [
        format!("{domain}{common}\n{}", include_str!("../shaders/sim.wgsl")),
        include_str!("../shaders/multigrid.wgsl").into(),
        format!(
            "{domain}{common}\n{}",
            include_str!("../shaders/render.wgsl")
        ),
    ]
}
pub(crate) fn registry(
    device: &wgpu::Device,
    grid: &Grid,
    native: bool,
) -> HashMap<&'static str, wgpu::ComputePipeline> {
    let [sim, mg, _] = shader_sources(grid);
    let sim = module(device, "simulation", sim);
    let mg = module(device, "multigrid", mg);
    let mut pipelines = HashMap::new();
    for (module, names) in [
        (
            &sim,
            &[
                "advect_native",
                "react_native",
                "velocity_native",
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
            &mg,
            &[
                "jacobi_native",
                "residual_native",
                "clear",
                "jacobi",
                "residual",
                "restrict_field",
                "prolong",
            ][..],
        ),
    ] {
        for name in names {
            if !native && name.ends_with("_native") {
                continue;
            }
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
    pipelines
}

pub(crate) const REACTION_PASS: usize = 3;

/// Fixed schedule, exactly the TS pass order. Every step returns A fields.
pub(crate) fn simulation_passes<'a>(
    device: &wgpu::Device,
    pipelines: &HashMap<&str, wgpu::ComputePipeline>,
    grid: &Grid,
    sim_uniform: &'a wgpu::Buffer,
    fields: &'a SimFields,
    samplers: [&'a wgpu::Sampler; 2],
    native: Option<&'a wgpu::Buffer>,
) -> (Vec<Compute>, Vec<Compute>, Option<Compute>) {
    let [linear, repeat] = samplers;
    let SimFields {
        velocity,
        vel_b,
        scalars,
        scal_b,
        scal_c,
        curl,
        mask,
        noise,
        pressure,
    } = fields;
    let sim = |name, mut entries: Vec<(u32, wgpu::BindingResource<'a>)>| {
        let name = match (native, name) {
            (Some(_), "advect") => {
                entries.extend([(5, tex(curl)), (6, tex(&pressure[0].solid))]);
                "advect_native"
            }
            (Some(buffer), "react_native") => {
                entries.push((12, buf(buffer)));
                "react_native"
            }
            (Some(_), "velocity") => {
                entries.push((11, tex(scal_b)));
                "velocity_native"
            }
            _ => name,
        };
        compute(device, &pipelines[name], &entries, grid.cell_count as u32)
    };
    let reaction = |name| {
        sim(
            name,
            vec![
                (0, buf(sim_uniform)),
                (2, sampler(repeat)),
                (4, tex(scal_c)),
                (6, tex(&pressure[0].solid)),
                (8, tex(noise)),
                (9, tex(scalars)),
            ],
        )
    };
    let mut simulation = vec![
        sim(
            "curl",
            vec![(0, buf(sim_uniform)), (3, tex(velocity)), (9, tex(curl))],
        ),
        sim(
            "advect",
            vec![
                (0, buf(sim_uniform)),
                (1, sampler(linear)),
                (3, tex(velocity)),
                (4, tex(scalars)),
                (7, tex(mask)),
                (9, tex(scal_b)),
            ],
        ),
        sim(
            "maccormack",
            vec![
                (0, buf(sim_uniform)),
                (1, sampler(linear)),
                (3, tex(velocity)),
                (4, tex(scalars)),
                (5, tex(scal_b)),
                (7, tex(mask)),
                (9, tex(scal_c)),
            ],
        ),
        reaction("react"),
        sim(
            "velocity",
            vec![
                (0, buf(sim_uniform)),
                (1, sampler(linear)),
                (2, sampler(repeat)),
                (3, tex(velocity)),
                (4, tex(scalars)),
                (5, tex(curl)),
                (6, tex(&pressure[0].solid)),
                (7, tex(mask)),
                (8, tex(noise)),
                (9, tex(vel_b)),
            ],
        ),
        sim(
            "divergence",
            vec![
                (0, buf(sim_uniform)),
                (3, tex(vel_b)),
                (4, tex(scalars)),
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
        let name = match (native, name) {
            (Some(buffer), "jacobi" | "residual") => {
                e.push((7, buf(buffer)));
                if name == "jacobi" {
                    "jacobi_native"
                } else {
                    "residual_native"
                }
            }
            _ => name,
        };
        e.extend(extra);
        compute(device, &pipelines[name], &e, l.dims.iter().product())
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
    for l in pressure {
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
    for i in 0..grid.coarse_sweeps() {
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
            (0, buf(sim_uniform)),
            (3, tex(vel_b)),
            (4, tex(&pressure[0].a)),
            (6, tex(&pressure[0].solid)),
            (9, tex(velocity)),
        ],
    ));
    assert_eq!(simulation.len(), grid.dispatches_per_step());
    (simulation, clear, native.map(|_| reaction("react_native")))
}
