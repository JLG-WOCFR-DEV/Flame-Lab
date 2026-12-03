//! Native 8³ brick membership. IDs are x-major. Their GPU append order is unspecified.

//! A consumer must schedule the whole grid when the GPU overflow word is set.
use crate::{
    field::Field,
    grid::Grid,
    pipeline::{buf, group, module, tex},
};

const CAPACITY: u32 = 4096;
pub(crate) const THRESHOLD: f32 = 0.0001;
pub(crate) const HOLD: u32 = 3; // Keep membership for two further empty classifications.

pub(crate) struct Bricks {
    dims: [u32; 3],
    classify: (wgpu::ComputePipeline, wgpu::BindGroup),
    compact: (wgpu::ComputePipeline, wgpu::BindGroup),
    lifetime: wgpu::Buffer,
    // Two header words (total active, dense fallback), followed by bounded IDs.
    list: wgpu::Buffer,
}

impl Bricks {
    pub(crate) fn new(
        device: &wgpu::Device,
        grid: &Grid,
        scalars: &Field,
        solids: &Field,
        simulation: &wgpu::Buffer,
    ) -> Self {
        Self::with_capacity(device, grid, scalars, solids, simulation, CAPACITY)
    }

    fn with_capacity(
        device: &wgpu::Device,
        grid: &Grid,
        scalars: &Field,
        solids: &Field,
        simulation: &wgpu::Buffer,
        capacity: u32,
    ) -> Self {
        let dims = grid.dims.map(|n| n.div_ceil(8));
        let count = dims.iter().product::<u32>();
        let buffer = |label, words| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: u64::from(words) * 4,
                usage: wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_SRC
                    | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let seeds = buffer("brick seeds", count);
        let lifetime = buffer("brick lifetime", count);
        let list = buffer("active brick list", 2 + capacity.min(count));
        let [dx, dy, dz] = grid.dims;
        let [bx, by, bz] = dims;
        let [ox, oy, oz] = grid.origin().map(|x| x as f32);
        let [sx, sy, sz] = grid.world_size.map(|x| x as f32);
        let cell = grid.cell_size as f32;
        let source = format!(
            "const D=vec3i({dx},{dy},{dz}); const BD=vec3u({bx},{by},{bz}); const SIZE=vec3f({sx:?},{sy:?},{sz:?}); const ORIGIN=vec3f({ox:?},{oy:?},{oz:?}); const CELL={cell:?}; const THRESHOLD={THRESHOLD:?}; const HOLD={HOLD}u;\n{}\n{}",
            include_str!("../shaders/common.wgsl"),
            include_str!("../shaders/bricks.wgsl")
        );
        let shader = module(device, "native bricks", source);
        let pass = |name, entries: &[(u32, wgpu::BindingResource<'_>)]| {
            let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(name),
                layout: None,
                module: &shader,
                entry_point: Some(name),
                compilation_options: Default::default(),
                cache: None,
            });
            let bindings = group(device, &pipeline.get_bind_group_layout(0), entries);
            (pipeline, bindings)
        };
        let classify = pass(
            "classify",
            &[
                (0, buf(simulation)),
                (1, tex(scalars)),
                (2, tex(solids)),
                (3, buf(&seeds)),
            ],
        );
        let compact = pass(
            "compact",
            &[(3, buf(&seeds)), (4, buf(&lifetime)), (5, buf(&list))],
        );
        Self {
            dims,
            classify,
            compact,
            lifetime,
            list,
        }
    }

    pub(crate) fn reset(&self, encoder: &mut wgpu::CommandEncoder) {
        encoder.clear_buffer(&self.lifetime, 0, None);
        encoder.clear_buffer(&self.list, 0, Some(8));
    }

    pub(crate) fn encode(&self, encoder: &mut wgpu::CommandEncoder) {
        encoder.clear_buffer(&self.list, 0, Some(8));
        let count = self.dims.iter().product::<u32>();
        for (label, (pipeline, group), [x, y, z]) in [
            ("brick seeds", &self.classify, self.dims),
            (
                "brick halo and list",
                &self.compact,
                [count.div_ceil(64), 1, 1],
            ),
        ] {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some(label),
                timestamp_writes: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.dispatch_workgroups(x, y, z);
        }
    }
}

#[cfg(test)]
mod tests;
