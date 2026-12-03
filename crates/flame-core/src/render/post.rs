use crate::{field::Field, pipeline::*};
use wgpu::util::DeviceExt;
pub const SOURCE: &str = include_str!("../../shaders/render_post.wgsl");
pub(crate) fn target(
    device: &wgpu::Device,
    label: &str,
    size: [u32; 2],
    format: wgpu::TextureFormat,
) -> Field {
    Field::new(
        device,
        label,
        [size[0], size[1], 1],
        format,
        wgpu::TextureDimension::D2,
        false,
    )
}
pub(crate) fn uniform(device: &wgpu::Device, label: &str, values: &[f32]) -> wgpu::Buffer {
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label),
        contents: bytemuck::cast_slice(values),
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
    })
}
pub(crate) struct Post {
    pub volume: Field,
    pub history: [Field; 2],
    pub bright: Field,
    pub horizontal: Vec<Field>,
    pub vertical: Vec<Field>,
    pub temporal: Vec<Draw>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) reprojection: Option<Reprojection>,
    pub high: Vec<Draw>,
    pub blur: Vec<Draw>,
    pub bloom: Draw,
    pub temporal_uniform: wgpu::Buffer,
    pub bloom_uniform: wgpu::Buffer,
    pub blur_uniforms: Vec<wgpu::Buffer>,
}
#[cfg(not(target_arch = "wasm32"))]
pub(super) struct Reprojection {
    pub uniform: wgpu::Buffer,
    pub draw: [Draw; 2],
}
impl Post {
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn resolved_inputs(&self) -> [&Field; 3] {
        [&self.volume, &self.history[0], &self.history[1]]
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn enable_reprojection(&mut self, device: &wgpu::Device, linear: &wgpu::Sampler) {
        let uniform = uniform(device, "temporal camera and domain", &[0.; 40]);
        let shader = module(
            device,
            "temporal reprojection",
            concat!(
                include_str!("../../shaders/render_post.wgsl"),
                include_str!("../../shaders/temporal_motion.wgsl")
            )
            .into(),
        );
        let draw = std::array::from_fn(|i| {
            draw(
                device,
                &shader,
                "temporal_motion",
                wgpu::TextureFormat::Rgba16Float,
                &[
                    (0, buf(&self.temporal_uniform)),
                    (1, sampler(linear)),
                    (2, tex(&self.volume)),
                    (3, tex(&self.history[1 - i])),
                    (8, buf(&uniform)),
                ],
            )
        });
        self.reprojection = Some(Reprojection { uniform, draw });
    }

    pub fn new(
        device: &wgpu::Device,
        size: [u32; 2],
        scale: f64,
        #[cfg(not(target_arch = "wasm32"))] bloom_scale: f64,
        linear: &wgpu::Sampler,
    ) -> Self {
        let fmt = wgpu::TextureFormat::Rgba16Float;
        let vsize = size.map(|v| (f64::from(v) * scale).floor().max(1.) as u32);
        let volume = target(device, "volume", vsize, fmt);
        let history = std::array::from_fn(|_| target(device, "temporal history", vsize, fmt));
        #[cfg(target_arch = "wasm32")]
        let bsize = size.map(|v| (v / 2).max(1));
        #[cfg(not(target_arch = "wasm32"))]
        let bsize = size.map(|v| (f64::from(v) * bloom_scale).floor().max(1.) as u32);
        let bright = target(device, "bloom bright", bsize, fmt);
        let mut dims = bsize;
        let mut horizontal = vec![];
        let mut vertical = vec![];
        for _ in 0..5 {
            horizontal.push(target(device, "bloom horizontal", dims, fmt));
            vertical.push(target(device, "bloom vertical", dims, fmt));
            dims = dims.map(|v| (v / 2).max(1));
        }
        let temporal_uniform = uniform(
            device,
            "temporal parameters",
            &[vsize[0] as f32, vsize[1] as f32, 0., 0., 0., 0., 0., 0.],
        );
        let bloom_uniform = uniform(
            device,
            "bloom parameters",
            &[bsize[0] as f32, bsize[1] as f32, 0., 0., 0., 0., 0., 0.],
        );
        let shader = module(device, "temporal and bloom", SOURCE.into());
        let temporal = (0..2)
            .map(|i| {
                draw(
                    device,
                    &shader,
                    "temporal",
                    fmt,
                    &[
                        (0, buf(&temporal_uniform)),
                        (2, tex(&volume)),
                        (3, tex(&history[1 - i])),
                    ],
                )
            })
            .collect();
        let high = [&volume, &history[0], &history[1]]
            .iter()
            .map(|v| {
                draw(
                    device,
                    &shader,
                    "high_pass",
                    fmt,
                    &[(0, buf(&bloom_uniform)), (1, sampler(linear)), (2, tex(v))],
                )
            })
            .collect();
        let mut blur = vec![];
        let mut blur_uniforms = vec![];
        for (i, radius) in [6, 10, 14, 18, 22].iter().enumerate() {
            let shader = module(
                device,
                "bloom blur",
                SOURCE.replace(
                    "override RADIUS:u32=6u;",
                    &format!("const RADIUS:u32={radius}u;"),
                ),
            );
            let d = horizontal[i].texture.size();
            for (j, source) in [
                if i == 0 { &bright } else { &vertical[i - 1] },
                &horizontal[i],
            ]
            .into_iter()
            .enumerate()
            {
                let u = uniform(
                    device,
                    "blur direction",
                    &[
                        d.width as f32,
                        d.height as f32,
                        if j == 0 { 1. } else { 0. },
                        if j == 1 { 1. } else { 0. },
                        0.,
                        0.,
                        0.,
                        0.,
                    ],
                );
                blur.push(draw(
                    device,
                    &shader,
                    "blur",
                    fmt,
                    &[(0, buf(&u)), (1, sampler(linear)), (2, tex(source))],
                ));
                blur_uniforms.push(u);
            }
        }
        let bloom = draw(
            device,
            &shader,
            "bloom_composite",
            fmt,
            &[
                (0, buf(&bloom_uniform)),
                (1, sampler(linear)),
                (2, tex(&vertical[0])),
                (4, tex(&vertical[1])),
                (5, tex(&vertical[2])),
                (6, tex(&vertical[3])),
                (7, tex(&vertical[4])),
            ],
        );
        Self {
            volume,
            history,
            bright,
            horizontal,
            vertical,
            temporal,
            #[cfg(not(target_arch = "wasm32"))]
            reprojection: None,
            high,
            blur,
            bloom,
            temporal_uniform,
            bloom_uniform,
            blur_uniforms,
        }
    }
    pub fn dispose(&self) {
        for f in [&self.volume, &self.bright]
            .into_iter()
            .chain(&self.history)
            .chain(&self.horizontal)
            .chain(&self.vertical)
        {
            f.texture.destroy();
        }
        self.temporal_uniform.destroy();
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(reprojection) = &self.reprojection {
            reprojection.uniform.destroy();
        }
        self.bloom_uniform.destroy();
        for b in &self.blur_uniforms {
            b.destroy();
        }
    }
}
