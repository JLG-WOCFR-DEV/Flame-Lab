//! The S1 renderer retained without bloom, scene depth or temporal history.
//! Domain dimensions are generalized solely to accept C40's solver fields.
use crate::{
    field::Field,
    grid::Grid,
    pipeline::*,
    sim::{HEIGHT, WIDTH},
};
use std::collections::HashMap;
pub(crate) struct S1Render {
    pub(crate) light: Field,
    pub(crate) raw: Field,
    pub(crate) occupancy: Field,
    pub(crate) lut: Field,
    pub(crate) volume: Field,
    pub(crate) output: Field,
    pub(crate) lighting: Vec<Compute>,
    pub(crate) ray: Draw,
    pub(crate) composite: Draw,
}
pub(crate) struct RenderInputs<'a> {
    pub(crate) uniform: &'a wgpu::Buffer,
    pub(crate) fields: &'a crate::field::SimFields,
    pub(crate) linear: &'a wgpu::Sampler,
    pub(crate) repeat: &'a wgpu::Sampler,
}
impl S1Render {
    pub(crate) fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        grid: &Grid,
        output_format: wgpu::TextureFormat,
        pipelines: &HashMap<&str, wgpu::ComputePipeline>,
        render_module: &wgpu::ShaderModule,
        inputs: RenderInputs<'_>,
    ) -> Self {
        let RenderInputs {
            uniform: render_uniform,
            fields,
            linear,
            repeat,
        } = inputs;
        let scalars = &fields.scalars;
        let mask = &fields.mask;
        let noise = &fields.noise;
        let d = grid.dims;
        let v3 = |name: &str, d| {
            Field::new(
                device,
                name,
                d,
                wgpu::TextureFormat::Rgba16Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let scalar = |name: &str, d| {
            Field::new(
                device,
                name,
                d,
                wgpu::TextureFormat::R32Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let lut = Field::new(
            device,
            "blackbody",
            [256, 1, 1],
            wgpu::TextureFormat::Rgba32Float,
            wgpu::TextureDimension::D2,
            false,
        );
        lut.upload(
            queue,
            bytemuck::cast_slice(&crate::cpu::blackbody_lut()),
            16,
        );
        let light = v3("light-volume", d.map(|v| v.div_ceil(2)));
        let raw = scalar("occupancy-raw", d.map(|v| v.div_ceil(4)));
        let occupancy = scalar("occupancy", d.map(|v| v.div_ceil(4)));
        let lighting = vec![
            compute(
                device,
                &pipelines["occupancy_reduce"],
                &[
                    (0, buf(render_uniform)),
                    (3, tex(scalars)),
                    (4, tex(mask)),
                    (10, tex(&raw)),
                ],
                d.map(|v| v.div_ceil(4)).iter().product(),
            ),
            compute(
                device,
                &pipelines["occupancy_dilate"],
                &[(10, tex(&occupancy)), (11, tex(&raw))],
                d.map(|v| v.div_ceil(4)).iter().product(),
            ),
            compute(
                device,
                &pipelines["light_volume"],
                &[
                    (0, buf(render_uniform)),
                    (1, sampler(linear)),
                    (3, tex(scalars)),
                    (4, tex(mask)),
                    (9, tex(&light)),
                ],
                d.map(|v| v.div_ceil(2)).iter().product(),
            ),
        ];
        let volume = Field::new(
            device,
            "volume",
            [WIDTH / 2, HEIGHT / 2, 1],
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureDimension::D2,
            false,
        );
        let output = Field::new(
            device,
            "output",
            [WIDTH, HEIGHT, 1],
            output_format,
            wgpu::TextureDimension::D2,
            false,
        );
        let ray = draw(
            device,
            render_module,
            "raymarch",
            wgpu::TextureFormat::Rgba16Float,
            &[
                (0, buf(render_uniform)),
                (1, sampler(linear)),
                (2, sampler(repeat)),
                (3, tex(scalars)),
                (4, tex(mask)),
                (5, tex(noise)),
                (6, tex(&light)),
                (7, tex(&occupancy)),
                (8, tex(&lut)),
            ],
        );
        let composite = draw(
            device,
            render_module,
            "composite",
            output_format,
            &[
                (0, buf(render_uniform)),
                (1, sampler(linear)),
                (12, tex(&volume)),
            ],
        );
        Self {
            light,
            raw,
            occupancy,
            lut,
            volume,
            output,
            lighting,
            ray,
            composite,
        }
    }
}
