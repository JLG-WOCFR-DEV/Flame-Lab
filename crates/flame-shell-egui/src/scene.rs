//! Shared C39 workload: one device supplied by the host, one storage texture,
//! two GPU passes and a GPU composition. No per-frame readback or GPU wait.
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

pub const WIDTH: u32 = 1024;
pub const HEIGHT: u32 = 640;
const QUERY_COUNT: u32 = 4096;
#[derive(Clone, Copy, Pod, Zeroable)]
#[repr(C)]
pub struct Params {
    pub time: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub distance: f32,
    pub steps: f32,
    pub exposure: f32,
    pub recipe: f32,
    pub aspect: f32,
}
impl Default for Params {
    fn default() -> Self {
        Self {
            time: 0.,
            yaw: 0.35,
            pitch: 0.12,
            distance: 3.8,
            steps: 256.,
            exposure: 1.6,
            recipe: 1.,
            aspect: WIDTH as f32 / HEIGHT as f32,
        }
    }
}

pub struct Scene {
    uniform: wgpu::Buffer,
    compute: wgpu::ComputePipeline,
    compute_group: wgpu::BindGroup,
    march: wgpu::RenderPipeline,
    march_group: wgpu::BindGroup,
    target: wgpu::TextureView,
    blit: wgpu::RenderPipeline,
    blit_group: wgpu::BindGroup,
    query: Option<wgpu::QuerySet>,
    query_count: u32,
    frame: u64,
}
fn pipeline(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    fragment: &str,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(fragment),
        layout: None,
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vertex"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(fragment),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}
fn group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    resources: &[(u32, wgpu::BindingResource<'_>)],
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("C39 bindings"),
        layout,
        entries: &resources
            .iter()
            .map(|(binding, resource)| wgpu::BindGroupEntry {
                binding: *binding,
                resource: resource.clone(),
            })
            .collect::<Vec<_>>(),
    })
}
impl Scene {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat, measure: bool) -> Self {
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("C39 params"),
            contents: bytemuck::bytes_of(&Params::default()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let volume = device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("C39 64x128x64 animated noise"),
                size: wgpu::Extent3d {
                    width: 64,
                    height: 128,
                    depth_or_array_layers: 64,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D3,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
            .create_view(&Default::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("C39 linear"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("C39 workload"),
            source: wgpu::ShaderSource::Wgsl(include_str!("scene.wgsl").into()),
        });
        let compute = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("C39 fill"),
            layout: None,
            module: &shader,
            entry_point: Some("fill"),
            compilation_options: Default::default(),
            cache: None,
        });
        let compute_group = group(
            device,
            &compute.get_bind_group_layout(0),
            &[
                (0, uniform.as_entire_binding()),
                (1, wgpu::BindingResource::TextureView(&volume)),
            ],
        );
        let march = pipeline(device, &shader, "raymarch", wgpu::TextureFormat::Rgba8Unorm);
        let march_group = group(
            device,
            &march.get_bind_group_layout(0),
            &[
                (0, uniform.as_entire_binding()),
                (2, wgpu::BindingResource::TextureView(&volume)),
                (3, wgpu::BindingResource::Sampler(&sampler)),
            ],
        );
        let target = device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("C39 viewport 1024x640"),
                size: wgpu::Extent3d {
                    width: WIDTH,
                    height: HEIGHT,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
            .create_view(&Default::default());
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("C39 GPU composition"),
            source: wgpu::ShaderSource::Wgsl(include_str!("blit.wgsl").into()),
        });
        let blit = pipeline(device, &shader, "fragment", format);
        let blit_group = group(
            device,
            &blit.get_bind_group_layout(0),
            &[
                (0, wgpu::BindingResource::TextureView(&target)),
                (1, wgpu::BindingResource::Sampler(&sampler)),
            ],
        );
        let query =
            (measure && device.features().contains(wgpu::Features::TIMESTAMP_QUERY)).then(|| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("C39 deferred timestamps"),
                    ty: wgpu::QueryType::Timestamp,
                    count: QUERY_COUNT,
                })
            });
        Self {
            uniform,
            compute,
            compute_group,
            march,
            march_group,
            target,
            blit,
            blit_group,
            query,
            query_count: 0,
            frame: 0,
        }
    }
    pub fn encode(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        params: Params,
        measuring: bool,
    ) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
        let sampled = measuring
            && self.frame % 8 == 0
            && self.query.is_some()
            && self.query_count + 4 <= QUERY_COUNT;
        let offset = self.query_count;
        let q = if sampled { self.query.as_ref() } else { None };
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("C39 noise"),
                timestamp_writes: q.map(|query_set| wgpu::ComputePassTimestampWrites {
                    query_set,
                    beginning_of_pass_write_index: Some(offset),
                    end_of_pass_write_index: Some(offset + 1),
                }),
            });
            pass.set_pipeline(&self.compute);
            pass.set_bind_group(0, &self.compute_group, &[]);
            pass.dispatch_workgroups(16, 32, 16);
        }
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("C39 raymarch"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                timestamp_writes: q.map(|query_set| wgpu::RenderPassTimestampWrites {
                    query_set,
                    beginning_of_pass_write_index: Some(offset + 2),
                    end_of_pass_write_index: Some(offset + 3),
                }),
                ..Default::default()
            });
            pass.set_pipeline(&self.march);
            pass.set_bind_group(0, &self.march_group, &[]);
            pass.draw(0..3, 0..1);
        }
        if sampled {
            self.query_count += 4;
        }
        self.frame += 1;
    }
    pub fn paint(&self, pass: &mut wgpu::RenderPass<'_>) {
        pass.set_pipeline(&self.blit);
        pass.set_bind_group(0, &self.blit_group, &[]);
        pass.draw(0..3, 0..1);
    }
    /// Explicit end-of-campaign readback only. No pixels or simulation fields read.
    pub fn finish_timestamps(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
    ) -> Result<Vec<f64>, String> {
        let Some(query) = self.query.as_ref() else {
            return Ok(vec![]);
        };
        if self.query_count == 0 {
            return Ok(vec![]);
        }
        let bytes = u64::from(self.query_count) * 8;
        let resolve = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("C39 query resolve"),
            size: bytes,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("C39 end-only readback"),
            size: bytes,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.resolve_query_set(query, 0..self.query_count, &resolve, 0);
        encoder.copy_buffer_to_buffer(&resolve, 0, &readback, 0, bytes);
        queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| e.to_string())?;
        rx.recv()
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        let mapped = readback
            .slice(..)
            .get_mapped_range()
            .map_err(|e| e.to_string())?;
        let ticks: &[u64] = bytemuck::cast_slice(&mapped);
        let period = f64::from(queue.get_timestamp_period()) / 1e6;
        let result = ticks
            .chunks_exact(4)
            .map(|t| ((t[1] - t[0]) + (t[3] - t[2])) as f64 * period)
            .collect();
        drop(mapped);
        readback.unmap();
        Ok(result)
    }
}
