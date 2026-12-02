use crate::pipeline;

pub(super) struct HeatTexture {
    pub view: wgpu::TextureView,
    pipelines: [wgpu::ComputePipeline; 2],
    levels: Vec<(wgpu::BindGroup, u32, u32)>,
}

impl HeatTexture {
    pub fn new(device: &wgpu::Device, heat: &wgpu::Buffer) -> Self {
        let width = 24u32;
        let height = (heat.size() / (u64::from(width) * 4)) as u32;
        let count = width.max(height).ilog2() + 1;
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("température de surface de la palette"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: count,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let shader = pipeline::module(
            device,
            "réduction thermique",
            include_str!("../../shaders/paddle_heat_mips.wgsl").into(),
        );
        let pipelines = ["publish", "reduce"].map(|entry| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        });
        let views: Vec<_> = (0..count)
            .map(|level| {
                texture.create_view(&wgpu::TextureViewDescriptor {
                    base_mip_level: level,
                    mip_level_count: Some(1),
                    ..Default::default()
                })
            })
            .collect();
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let levels = (0..count)
            .map(|level| {
                let dst = (
                    1,
                    wgpu::BindingResource::TextureView(&views[level as usize]),
                );
                let group = if level == 0 {
                    pipeline::group(
                        device,
                        &pipelines[0].get_bind_group_layout(0),
                        &[(0, pipeline::buf(heat)), dst],
                    )
                } else {
                    pipeline::group(
                        device,
                        &pipelines[1].get_bind_group_layout(0),
                        &[
                            dst,
                            (
                                2,
                                wgpu::BindingResource::TextureView(&views[level as usize - 1]),
                            ),
                            (3, pipeline::sampler(&sampler)),
                        ],
                    )
                };
                (
                    group,
                    (width >> level).max(1).div_ceil(8),
                    (height >> level).max(1).div_ceil(8),
                )
            })
            .collect();
        Self {
            view: texture.create_view(&Default::default()),
            pipelines,
            levels,
        }
    }

    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder) {
        for (i, (group, x, y)) in self.levels.iter().enumerate() {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            pass.set_pipeline(&self.pipelines[usize::from(i != 0)]);
            pass.set_bind_group(0, group, &[]);
            pass.dispatch_workgroups(*x, *y, 1);
        }
    }
}
