//! Explicit GPU fields. A/B pressure and vector fields retain fixed end-of-step roles.
pub struct Field {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
}
impl Field {
    pub(crate) fn new(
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
    pub fn upload(&self, queue: &wgpu::Queue, data: &[u8], bytes: u32) {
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
    /// C57 bench readback: an explicit copy into a mappable buffer, rows padded to 256 bytes.
    /// Never called from a frame; the caller maps `buffer`, then `unpad`s it.
    pub fn copy_to_buffer(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bytes: u32,
    ) -> Readback {
        let size = self.texture.size();
        let row = (size.width * bytes).div_ceil(256) * 256;
        let rows = size.height * size.depth_or_array_layers;
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("explicit field readback"),
            size: u64::from(row * rows),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            self.texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row),
                    rows_per_image: Some(size.height),
                },
            },
            size,
        );
        crate::context::submit_gpu_readback!(queue, encoder);
        Readback {
            buffer,
            row,
            tight: size.width * bytes,
            rows,
        }
    }
}

/// A pending explicit field copy; owns no texture, so it can outlive a borrow of the field.
pub struct Readback {
    pub buffer: wgpu::Buffer,
    row: u32,
    tight: u32,
    rows: u32,
}
impl Readback {
    /// Drops the 256-byte row padding of the mapped copy.
    pub fn unpad(&self, padded: &[u8]) -> Vec<u8> {
        padded
            .chunks_exact(self.row as usize)
            .take(self.rows as usize)
            .flat_map(|r| &r[..self.tight as usize])
            .copied()
            .collect()
    }
}

/// Fixed-role pressure ping-pong at one level. A holds the completed V-cycle.
pub(crate) struct Pressure {
    pub(crate) a: Field,
    pub(crate) b: Field,
    pub(crate) rhs: Field,
    pub(crate) solid: Field,
    pub(crate) uniform: wgpu::Buffer,
    pub(crate) dims: [u32; 3],
}

use crate::{cpu::hierarchy, grid::Grid, recipe::Recipe};
use wgpu::util::DeviceExt;
pub(crate) struct SimFields {
    pub(crate) velocity: Field,
    pub(crate) vel_b: Field,
    pub(crate) scalars: Field,
    pub(crate) scal_b: Field,
    pub(crate) scal_c: Field,
    pub(crate) curl: Field,
    pub(crate) mask: Field,
    pub(crate) noise: Field,
    pub(crate) pressure: Vec<Pressure>,
}
impl SimFields {
    pub(crate) fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        recipe: &Recipe,
        grid: &Grid,
    ) -> Self {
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
        let velocity = v3("velocity-a", d);
        let vel_b = v3("velocity-b", d);
        let scalars = v3("scalars-a", d);
        let scal_b = v3("scalars-b", d);
        let scal_c = v3("scalars-c", d);
        let curl = v3("curl", d);
        let mask = Field::new(
            device,
            "solid-mask",
            d,
            wgpu::TextureFormat::R8Unorm,
            wgpu::TextureDimension::D3,
            false,
        );
        let solid_data = crate::cpu::brushes::rasterize(grid, &recipe.solids);
        mask.upload(queue, &solid_data, 1);
        let noise = Field::new(
            device,
            "noise",
            [64; 3],
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureDimension::D3,
            false,
        );
        noise.upload(queue, &crate::cpu::noise_volume(), 4);
        let solid: Vec<f32> = solid_data
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect();
        let cpu_levels = hierarchy(d.map(|v| v as usize), &solid);
        let pressure: Vec<Pressure> = cpu_levels
            .iter()
            .enumerate()
            .map(|(index, l)| {
                let dims = l.dims.map(|v| v as u32);
                let solid = scalar("mg-solid", dims);
                solid.upload(queue, bytemuck::cast_slice(&l.solid), 4);
                let mut data = Vec::from(bytemuck::cast_slice::<u32, u8>(&[
                    dims[0], dims[1], dims[2], 0,
                ]));
                data.extend_from_slice(bytemuck::cast_slice(&[
                    (grid.cell_size * 2_f64.powi(index as i32)).powi(2) as f32,
                    6.0 / 7.0,
                    f32::from(recipe.boundary.top_open),
                    f32::from(recipe.boundary.sides_open),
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
        Self {
            velocity,
            vel_b,
            scalars,
            scal_b,
            scal_c,
            curl,
            mask,
            noise,
            pressure,
        }
    }
}
