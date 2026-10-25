//! General visual solver with the S1 rendering path retained until C41.
//! Timestamp and image readbacks are explicit bench operations, outside frame().
use crate::cpu::hierarchy;
use crate::{
    context::*,
    field::{Field, Pressure},
    grid::{Grid, Tier},
    pipeline::*,
    recipe::{self, Brush, Recipe},
};
use wgpu::util::DeviceExt;

pub const SIMULATION_DT: f64 = 1.0 / 60.0;
pub const MAX_SUBSTEPS: u32 = 2;
pub const WIDTH: u32 = 1280;
pub const HEIGHT: u32 = 900;
pub struct Core {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub scalars: Field,
    pub velocity: Field,
    mask: Field,
    pub grid: Grid,
    recipe: Recipe,
    output_format: wgpu::TextureFormat,
    accumulator: f64,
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
    pub timestamps: Timestamps,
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
        Self::for_recipe(device, queue, output_format, "bois", Tier::M).expect("default recipe")
    }
    pub fn for_recipe(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
        id: &str,
        tier: Tier,
    ) -> Result<Self, String> {
        let recipe = recipe::get(id)?;
        let grid = recipe.grid(tier);
        Self::with_grid(device, queue, output_format, recipe, grid)
    }
    /// Explicit dimensions for the parity bench; validated before GPU allocation.
    pub fn with_grid(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
    ) -> Result<Self, String> {
        recipe.validate()?;
        let checked = Grid::with_dims(grid.tier, recipe.world_height, grid.dims)?;
        if checked.cell_count != grid.cell_count
            || checked.world_size != grid.world_size
            || checked.cell_size != grid.cell_size
        {
            return Err("Grille incohérente".into());
        }
        let d = grid.dims;
        if d.iter()
            .any(|n| *n > device.limits().max_texture_dimension_3d)
        {
            return Err("Limite texture 3D".into());
        }
        let fields = crate::field::SimFields::new(&device, &queue, &recipe, &grid);
        let u = recipe::uniforms(&recipe, &grid);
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
        let (pipelines, render_module) = registry(&device, &grid);
        let (simulation, clear) = simulation_passes(
            &device,
            &pipelines,
            &grid,
            &sim_uniform,
            &fields,
            &linear,
            &repeat,
        );
        let crate::s1_render::S1Render {
            light,
            raw,
            occupancy,
            lut,
            volume,
            output,
            lighting,
            ray,
            composite,
        } = crate::s1_render::S1Render::new(
            &device,
            &queue,
            &grid,
            output_format,
            &pipelines,
            &render_module,
            crate::s1_render::RenderInputs {
                uniform: &render_uniform,
                fields: &fields,
                linear: &linear,
                repeat: &repeat,
            },
        );
        let crate::field::SimFields {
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
        let timestamps = Timestamps::new(&device);
        Ok(Self {
            grid,
            recipe,
            output_format,
            accumulator: 0.0,
            velocity,
            mask,
            device,
            queue,
            scalars,
            output,
            owned: vec![
                vel_b, scal_b, scal_c, curl, noise, lut, light, raw, occupancy,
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
            timestamps,
            step_count: 0,
            render_count: 0,
            disposed: false,
        })
    }
    pub fn recipe_id(&self) -> &str {
        &self.recipe.id
    }
    pub fn dispatches_per_step(&self) -> usize {
        self.simulation.len()
    }
    pub fn set_tool_brushes(&mut self, tools: &[Brush]) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        let room = crate::cpu::brushes::MAX_BRUSHES - self.recipe.brushes.len();
        let mut combined = self.recipe.brushes.clone();
        combined.extend(tools.iter().take(room).cloned());
        let packed = crate::cpu::brushes::pack(&combined, SIMULATION_DT)?;
        self.queue
            .write_buffer(&self.sim_uniform, 22 * 16, bytemuck::cast_slice(&packed));
        Ok(())
    }
    /// Structural upload, max-unioned with analytic recipe solids. Empty clears external obstacles.
    pub fn set_obstacle_mask(&mut self, mask: &[u8]) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        if !mask.is_empty() && mask.len() != self.grid.cell_count {
            return Err("Taille du masque obstacle invalide".into());
        }
        let mut merged = crate::cpu::brushes::rasterize(&self.grid, &self.recipe.solids);
        for (a, b) in merged.iter_mut().zip(mask) {
            *a = (*a).max(*b);
        }
        self.mask.upload(&self.queue, &merged, 1);
        let solid = merged
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect::<Vec<_>>();
        let levels = hierarchy(self.grid.dims.map(|v| v as usize), &solid);
        for (gpu, cpu) in self.pressure.iter().zip(levels) {
            gpu.solid
                .upload(&self.queue, bytemuck::cast_slice(&cpu.solid), 4);
        }
        Ok(())
    }
    /// Build before swapping; keep the same device/queue. Recipe/tier changes discard tool and obstacle state.
    pub fn reconfigure(&mut self, id: &str, tier: Tier) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        let mut replacement = Self::for_recipe(
            self.device.clone(),
            self.queue.clone(),
            self.output_format,
            id,
            tier,
        )?;
        replacement.reset();
        std::mem::swap(self, &mut replacement);
        Ok(())
    }
    /// Fixed-step clock from FlameCore.ts; no governor is ported in C40.
    pub fn advance(&mut self, seconds: f64) -> Result<u32, String> {
        if self.disposed || !seconds.is_finite() || seconds < 0.0 {
            return Err("Horloge invalide".into());
        }
        if seconds > 0.25 {
            self.accumulator = 0.0;
            return Ok(0);
        }
        self.accumulator += seconds.min(0.1);
        let mut steps = 0;
        while self.accumulator >= SIMULATION_DT && steps < MAX_SUBSTEPS {
            self.step();
            self.accumulator -= SIMULATION_DT;
            steps += 1;
        }
        if self.accumulator >= SIMULATION_DT {
            self.accumulator %= SIMULATION_DT;
        }
        Ok(steps)
    }
    /// Simulation only; explicit parity probes need no S1 render.
    pub fn step(&mut self) {
        assert!(!self.disposed);
        let dt = SIMULATION_DT as f32;
        self.queue.write_buffer(
            &self.sim_uniform,
            0,
            bytemuck::cast_slice(&[
                self.step_count as f32 * dt,
                dt,
                self.grid.cell_size as f32,
                0.0,
            ]),
        );
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.dispatch(&mut encoder, &self.simulation, "simulation", None);
        self.queue.submit([encoder.finish()]);
        self.step_count += 1;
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
                query_set: &self.timestamps.queries[(q / 3840) as usize],
                beginning_of_pass_write_index: Some(q % 3840),
                end_of_pass_write_index: Some(q % 3840 + 1),
            }),
        });
        for p in passes {
            pass.set_pipeline(&p.pipeline);
            pass.set_bind_group(0, &p.group, &[]);
            pass.dispatch_workgroups(p.count.min(65535), p.count.div_ceil(65535), 1);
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
                query_set: &self.timestamps.queries[(q / 3840) as usize],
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
        self.accumulator = 0.0;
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
        let dt = SIMULATION_DT as f32;
        self.queue.write_buffer(
            &self.sim_uniform,
            0,
            bytemuck::cast_slice(&[
                self.step_count as f32 * dt,
                dt,
                self.grid.cell_size as f32,
                0.0,
            ]),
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
                self.grid.cell_size as f32,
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
        self.timestamps.resolve(&self.device, &self.queue, frames);
    }
    pub fn timestamp_rows(&self, bytes: &[u8]) -> Vec<[f64; 6]> {
        self.timestamps.rows(&self.queue, bytes)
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
        if bytes.len() != self.grid.cell_count * 8 {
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
        for f in self.owned.iter().chain([
            &self.velocity,
            &self.mask,
            &self.scalars,
            &self.output,
            &self.volume,
        ]) {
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
        self.timestamps.dispose();
        // The device can be shared by a replacement instance during reconfiguration.
        // Its last wgpu handle releases it; do not invalidate a successor here.
    }
}
impl Drop for Core {
    fn drop(&mut self) {
        self.dispose();
    }
}
