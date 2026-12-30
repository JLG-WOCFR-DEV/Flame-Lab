//! Complete linear-HDR volume renderer. Owns all render resources and history.
//! Scene inputs are borrowed GPU views, never CPU readbacks (C42 contract).
#[cfg(not(target_arch = "wasm32"))]
pub mod approx;
pub mod camera;
#[cfg(not(target_arch = "wasm32"))]
pub mod decor_light;
#[cfg(not(target_arch = "wasm32"))]
#[path = "embers.rs"]
pub mod embers;
#[cfg(not(target_arch = "wasm32"))]
mod heat_haze;
mod params;
pub(crate) mod post;
use crate::{
    context::*,
    field::{Field, SimFields},
    grid::Grid,
    pipeline::*,
    recipe::Recipe,
    render_cpu::TemporalHistory,
};
pub use camera::{Camera, CameraPose};
pub use params::{FlameRenderParams, NativeLook};
use post::{Post, target, uniform};
pub(crate) struct RenderInputs<'a> {
    pub fields: &'a SimFields,
    pub linear: &'a wgpu::Sampler,
    pub repeat: &'a wgpu::Sampler,
}
pub struct RenderFrame {
    pub time: f64,
    pub index: u32,
    pub reduced_motion: bool,
}
/// Explicit native diagnostic, never selected by Core::frame().
#[derive(Clone, Copy)]
pub enum PostEffect {
    Occupancy,
    Light,
    Raymarch,
    Temporal,
    Bloom,
    Composite,
}
impl PostEffect {
    pub const ALL: [(&str, Self); 6] = [
        ("occupancy", Self::Occupancy),
        ("light", Self::Light),
        ("raymarch", Self::Raymarch),
        ("temporal", Self::Temporal),
        ("bloom", Self::Bloom),
        ("composite", Self::Composite),
    ];
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.iter().find(|(n, _)| *n == name).map(|(_, e)| *e)
    }
    pub fn sections(self) -> std::ops::Range<u32> {
        match self {
            Self::Occupancy => 1..3,
            Self::Light => 3..4,
            Self::Raymarch => 4..5,
            Self::Temporal => 5..6,
            Self::Bloom => 6..18,
            Self::Composite => 18..19,
        }
    }
}
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum DetailNoise {
    Disabled,
    Volume,
    OneLatticeOctave,
    TwoLatticeOctaves,
}

#[cfg(not(target_arch = "wasm32"))]
impl DetailNoise {
    fn shader_option(self) -> f32 {
        match self {
            Self::Disabled => -1.,
            Self::Volume => 0.,
            Self::OneLatticeOctave => 1.,
            Self::TwoLatticeOctaves => 2.,
        }
    }
}

pub struct Render {
    #[cfg(not(target_arch = "wasm32"))]
    embers: Option<embers::Embers>,
    pub output: Field,
    light: Field,
    raw: Field,
    occupancy: Field,
    lut: Field,
    post: Post,
    #[cfg(not(target_arch = "wasm32"))]
    heat_haze: Option<heat_haze::HeatHaze>,
    /// Last native haze request (profile, mode, reduced motion), replayed on reconfigure.
    #[cfg(not(target_arch = "wasm32"))]
    haze_request: Option<(String, Option<String>, bool)>,
    #[cfg(not(target_arch = "wasm32"))]
    bloom_scale: f64,
    #[cfg(not(target_arch = "wasm32"))]
    light_stride: u32,
    lighting: Vec<Compute>,
    ray: VolumeRay,
    composite: Vec<Draw>,
    uniform: wgpu::Buffer,
    extra: wgpu::Buffer,
    values: Vec<f32>,
    #[cfg(not(target_arch = "wasm32"))]
    detail_noise: DetailNoise,
    ray_views: Vec<wgpu::TextureView>,
    repeat: wgpu::Sampler,
    linear: wgpu::Sampler,
    module: wgpu::ShaderModule,
    fallback_color: Field,
    fallback_depth: wgpu::Texture,
    scene_color: wgpu::TextureView,
    pub(crate) scene_depth: wgpu::TextureView,
    grid: Grid,
    #[cfg(not(target_arch = "wasm32"))]
    decor_queue: Option<wgpu::Queue>,
    params: FlameRenderParams,
    native_look: Option<NativeLook>,
    glow_tint: [f32; 3],
    camera: Camera,
    size: [u32; 2],
    format: wgpu::TextureFormat,
    hdr_headroom: f32,
    history: TemporalHistory,
    #[cfg(not(target_arch = "wasm32"))]
    reproject: bool,
    write_index: usize,
    resolved_index: usize,
    disposed: bool,
}
impl Render {
    pub fn validate_recipe(recipe: &Recipe) -> Result<(), String> {
        NativeLook::split(recipe.render.clone())?;
        let pose: CameraPose =
            serde_json::from_value(recipe.camera.clone()).map_err(|e| e.to_string())?;
        pose.validate()
    }
    pub(crate) fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        recipe: &Recipe,
        grid: &Grid,
        format: wgpu::TextureFormat,
        inputs: RenderInputs<'_>,
    ) -> Result<Self, String> {
        let RenderInputs {
            fields,
            linear,
            repeat,
        } = inputs;
        let (params, native_look) = NativeLook::split(recipe.render.clone())?;
        let size = [crate::sim::WIDTH, crate::sim::HEIGHT];
        let camera = Camera::new(
            serde_json::from_value(recipe.camera.clone()).map_err(|e| e.to_string())?,
            recipe.world_height,
            size,
        )?;
        let values = crate::recipe::uniforms(recipe, grid);
        let uniform = uniform(device, "render parameters", &values);
        let extra = post::uniform(device, "render options", &[0.; 20]);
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
        let light = Field::new(
            device,
            "light-volume",
            grid.dims.map(|v| v.div_ceil(2)),
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureDimension::D3,
            true,
        );
        let raw = Field::new(
            device,
            "occupancy-raw",
            grid.dims.map(|v| v.div_ceil(4)),
            wgpu::TextureFormat::R32Float,
            wgpu::TextureDimension::D3,
            true,
        );
        let occupancy = Field::new(
            device,
            "occupancy",
            grid.dims.map(|v| v.div_ceil(4)),
            wgpu::TextureFormat::R32Float,
            wgpu::TextureDimension::D3,
            true,
        );
        #[cfg(target_arch = "wasm32")]
        let module = module(
            device,
            "render",
            crate::pipeline::shader_sources(grid)[2].replace(
                "const LIGHT_STEPS:u32=16u;",
                &format!("const LIGHT_STEPS:u32={}u;", params.light_steps()),
            ),
        );
        #[cfg(not(target_arch = "wasm32"))]
        let (module, ray_source) = {
            let source = crate::pipeline::shader_sources(grid)[2].replace(
                "const LIGHT_STEPS:u32=16u;",
                &format!("const LIGHT_STEPS:u32={}u;", params.light_steps()),
            );
            let source = if native_look.is_some() {
                let volume = "textureSampleLevel(noise,repeat_s,position*u.r3.x+vec3f(0,-u.clock.x*u.r3.y*u.r3.x,0),0).xyz-0.5";
                assert!(
                    source.contains(volume),
                    "frozen raymarch noise expression changed"
                );
                let scattering = "(lt*phase)";
                assert!(
                    source.contains(scattering),
                    "frozen scattering expression changed"
                );
                let mut shader = source
                    .replace(volume, "detail_noise(position)")
                    .replace(scattering, "smoke_scatter_weight(lt,phase,g,cos_theta)");
                shader.push_str(include_str!("../shaders/detail_lattice.wgsl"));
                shader
            } else {
                source
            };
            irradiance::ray_module(device, source, native_look.is_some())
        };
        let pipeline = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module: &module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let lighting = vec![
            compute(
                device,
                &pipeline("occupancy_reduce"),
                &[
                    (0, buf(&uniform)),
                    (3, tex(&fields.scalars)),
                    (4, tex(&fields.mask)),
                    (10, tex(&raw)),
                    (13, buf(&extra)),
                ],
                grid.dims.map(|v| v.div_ceil(4)).iter().product(),
            ),
            compute(
                device,
                &pipeline("occupancy_dilate"),
                &[(10, tex(&occupancy)), (11, tex(&raw))],
                grid.dims.map(|v| v.div_ceil(4)).iter().product(),
            ),
            compute(
                device,
                &pipeline("light_volume"),
                &[
                    (0, buf(&uniform)),
                    (1, sampler(linear)),
                    (3, tex(&fields.scalars)),
                    (4, tex(&fields.mask)),
                    (9, tex(&light)),
                    (13, buf(&extra)),
                ],
                grid.dims.map(|v| v.div_ceil(2)).iter().product(),
            ),
        ];
        let fallback_color = target(
            device,
            "constant scene",
            [1, 1],
            wgpu::TextureFormat::Rgba16Float,
        );
        let color: [u16; 4] = std::array::from_fn(|i| {
            half::f16::from_f32(if i == 3 { 1. } else { values[80 + i] }).to_bits()
        });
        fallback_color.upload(queue, bytemuck::cast_slice(&color), 8);
        let fallback_depth = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("far scene depth"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let scene_depth = fallback_depth.create_view(&Default::default());
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("initialize far depth"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &scene_depth,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
        }
        queue.submit([encoder.finish()]);
        #[cfg(target_arch = "wasm32")]
        let ray = draw(
            device,
            &module,
            "raymarch",
            wgpu::TextureFormat::Rgba16Float,
            &[
                (0, buf(&uniform)),
                (1, sampler(linear)),
                (2, sampler(repeat)),
                (3, tex(&fields.scalars)),
                (4, tex(&fields.mask)),
                (5, tex(&fields.noise)),
                (6, tex(&light)),
                (7, tex(&occupancy)),
                (8, tex(&lut)),
                (13, buf(&extra)),
                (16, wgpu::BindingResource::TextureView(&scene_depth)),
            ],
        );
        #[cfg(target_arch = "wasm32")]
        let ray_views = [
            &fields.scalars,
            &fields.mask,
            &fields.noise,
            &light,
            &occupancy,
            &lut,
        ]
        .map(|f| f.view.clone())
        .to_vec();
        #[cfg(not(target_arch = "wasm32"))]
        let (ray, ray_views) = {
            let ray_views = [
                &fields.scalars,
                &fields.mask,
                &fields.noise,
                &light,
                &occupancy,
                &lut,
            ]
            .map(|f| f.view.clone())
            .to_vec();
            let ray_views = {
                let mut views = ray_views;
                if native_look.is_some() {
                    for (bytes, period) in crate::cpu::detail_lattice::bands().iter().zip([8, 16]) {
                        let field = Field::new(
                            device,
                            "detail lattice",
                            [period; 3],
                            wgpu::TextureFormat::Rgba8Unorm,
                            wgpu::TextureDimension::D3,
                            false,
                        );
                        field.upload(queue, bytes, 4);
                        views.push(field.view);
                    }
                }
                views
            };
            let mut entries = vec![
                (0, buf(&uniform)),
                (1, sampler(linear)),
                (2, sampler(repeat)),
                (13, buf(&extra)),
                (16, wgpu::BindingResource::TextureView(&scene_depth)),
            ];
            for (binding, view) in [3, 4, 5, 6, 7, 8, 17, 18].into_iter().zip(&ray_views) {
                entries.push((binding, wgpu::BindingResource::TextureView(view)));
            }
            let ray = draw(
                device,
                &module,
                "raymarch",
                wgpu::TextureFormat::Rgba16Float,
                &entries,
            );
            (VolumeRay::new(ray, ray_source), ray_views)
        };
        let scene_color = fallback_color.view.clone();
        let post = Post::new(
            device,
            size,
            params.render_scale,
            #[cfg(not(target_arch = "wasm32"))]
            0.5,
            linear,
        );
        let output = target(device, "output", size, format);
        let mut render = Self {
            #[cfg(not(target_arch = "wasm32"))]
            embers: None,
            output,
            light,
            raw,
            occupancy,
            lut,
            post,
            #[cfg(not(target_arch = "wasm32"))]
            heat_haze: None,
            #[cfg(not(target_arch = "wasm32"))]
            haze_request: None,
            #[cfg(not(target_arch = "wasm32"))]
            bloom_scale: 0.5,
            #[cfg(not(target_arch = "wasm32"))]
            light_stride: 1,
            lighting,
            ray,
            composite: vec![],
            uniform,
            extra,
            values,
            #[cfg(not(target_arch = "wasm32"))]
            detail_noise: DetailNoise::Volume,
            ray_views,
            repeat: repeat.clone(),
            linear: linear.clone(),
            module,
            fallback_color,
            fallback_depth,
            scene_color,
            scene_depth,
            grid: grid.clone(),
            glow_tint: Self::glow_tint(&params, native_look),
            params,
            native_look,
            #[cfg(not(target_arch = "wasm32"))]
            decor_queue: None,
            camera,
            size,
            format,
            hdr_headroom: 1.0,
            history: TemporalHistory::default(),
            #[cfg(not(target_arch = "wasm32"))]
            reproject: false,
            write_index: 0,
            resolved_index: 0,
            disposed: false,
        };
        render.bind_composite(device);
        Ok(render)
    }
    fn bind_composite(&mut self, device: &wgpu::Device) {
        #[cfg(not(target_arch = "wasm32"))]
        self.invalidate_haze_bindings();
        self.composite = [
            &self.post.volume,
            &self.post.history[0],
            &self.post.history[1],
        ]
        .iter()
        .map(|v| {
            draw(
                device,
                &self.module,
                "composite",
                self.format,
                &[
                    (0, buf(&self.uniform)),
                    (1, sampler(&self.linear)),
                    (12, tex(v)),
                    (13, buf(&self.extra)),
                    (14, wgpu::BindingResource::TextureView(&self.scene_color)),
                    (15, tex(&self.post.horizontal[0])),
                ],
            )
        })
        .collect();
        #[cfg(not(target_arch = "wasm32"))]
        self.refresh_ember_targets(device);
    }
    /// C42: Rgba16Float, linear before tone mapping, at output resolution.
    /// None restores the constant linearized 0x0b0b0e scene. Caller owns the view.
    pub fn set_scene_color(
        &mut self,
        device: &wgpu::Device,
        view: Option<&wgpu::TextureView>,
    ) -> Result<(), String> {
        self.alive()?;
        self.scene_color = view.unwrap_or(&self.fallback_color.view).clone();
        self.bind_composite(device);
        Ok(())
    }
    /// Optional opaque WebGPU depth (Depth32Float, same projection and output size).
    pub fn set_scene_depth(
        &mut self,
        device: &wgpu::Device,
        view: Option<&wgpu::TextureView>,
    ) -> Result<(), String> {
        self.alive()?;
        self.scene_depth = view
            .cloned()
            .unwrap_or_else(|| self.fallback_depth.create_view(&Default::default()));
        self.history.reset();
        self.rebind_depth(device);
        #[cfg(not(target_arch = "wasm32"))]
        self.refresh_ember_depth(device);
        #[cfg(not(target_arch = "wasm32"))]
        self.invalidate_haze_bindings();
        Ok(())
    }
    fn rebind_depth(&mut self, device: &wgpu::Device) {
        let mut entries = vec![
            (0, buf(&self.uniform)),
            (1, sampler(&self.linear)),
            (2, sampler(&self.repeat)),
            (13, buf(&self.extra)),
            (16, wgpu::BindingResource::TextureView(&self.scene_depth)),
        ];
        #[cfg(target_arch = "wasm32")]
        for (i, view) in self.ray_views.iter().enumerate() {
            entries.push((3 + i as u32, wgpu::BindingResource::TextureView(view)));
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.ray.bind_views(device, &self.ray_views, &mut entries);
        }
        self.ray.group = group(
            device,
            &self.ray.pipeline.get_bind_group_layout(0),
            &entries,
        );
    }
    /// Diagnostic/export handles. Reading them is an explicit bench operation.
    pub fn volume_field(&self) -> &Field {
        &self.post.volume
    }
    pub fn light_field(&self) -> &Field {
        &self.light
    }
    pub fn bloom_field(&self) -> &Field {
        &self.post.horizontal[0]
    }
    pub fn set_hdr_headroom(&mut self, headroom: f32) {
        self.hdr_headroom = if headroom.is_finite() {
            headroom.clamp(1.0, 8.0)
        } else {
            1.0
        };
    }
    pub fn hdr_headroom(&self) -> f32 {
        self.hdr_headroom
    }
    /// C57 bench readback only: the dilated r32float occupancy of the last encoded frame.
    pub fn occupancy_field(&self) -> &Field {
        &self.occupancy
    }
    pub fn resolved_field(&self) -> &Field {
        if self.resolved_index == 0 {
            &self.post.volume
        } else {
            &self.post.history[self.resolved_index - 1]
        }
    }
    fn glow_tint(params: &FlameRenderParams, look: Option<NativeLook>) -> [f32; 3] {
        if look.is_some_and(|p| p.fire_glow > 0.) {
            crate::cpu::chromaticity(
                (params.kelvin_base + 1.2 * params.kelvin_per_heat).clamp(800., 6500.),
            )
            .map(|v| v as f32)
        } else {
            [0.; 3]
        }
    }

    pub fn native_look(&self) -> Option<NativeLook> {
        self.native_look
    }

    pub fn params(&self) -> &FlameRenderParams {
        &self.params
    }
    pub fn camera(&self) -> &Camera {
        &self.camera
    }
    pub fn size(&self) -> [u32; 2] {
        self.size
    }
    fn alive(&self) -> Result<(), String> {
        if self.disposed {
            Err("Rendu détruit".into())
        } else {
            Ok(())
        }
    }
    pub fn set_render_params(
        &mut self,
        device: &wgpu::Device,
        patch: &serde_json::Value,
    ) -> Result<(), String> {
        self.alive()?;
        let (next, look) = if let Some(look) = self.native_look {
            let mut combined = serde_json::to_value(&self.params).map_err(|e| e.to_string())?;
            let map = combined.as_object_mut().unwrap();
            map.extend(
                serde_json::to_value(look)
                    .unwrap()
                    .as_object()
                    .unwrap()
                    .clone(),
            );
            map.extend(
                patch
                    .as_object()
                    .ok_or("Objet de paramètres requis")?
                    .clone(),
            );
            NativeLook::split(combined)?
        } else {
            (self.params.patched(patch)?, None)
        };
        if next == self.params && look == self.native_look {
            return Ok(());
        }
        if next.light_steps() != self.params.light_steps() {
            let shader = module(
                device,
                "light steps",
                crate::pipeline::shader_sources(&self.grid)[2].replace(
                    "const LIGHT_STEPS:u32=16u;",
                    &format!("const LIGHT_STEPS:u32={}u;", next.light_steps()),
                ),
            );
            let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("light-volume"),
                layout: None,
                module: &shader,
                entry_point: Some("light_volume"),
                compilation_options: Default::default(),
                cache: None,
            });
            self.lighting[2] = compute(
                device,
                &pipeline,
                &[
                    (0, buf(&self.uniform)),
                    (1, sampler(&self.linear)),
                    (3, wgpu::BindingResource::TextureView(&self.ray_views[0])),
                    (4, wgpu::BindingResource::TextureView(&self.ray_views[1])),
                    (9, tex(&self.light)),
                    (13, buf(&self.extra)),
                ],
                self.grid.dims.map(|v| v.div_ceil(2)).iter().product(),
            );
        }
        let resize = next.render_scale != self.params.render_scale;
        self.glow_tint = Self::glow_tint(&next, look);
        self.native_look = look;
        self.params = next;
        #[cfg(not(target_arch = "wasm32"))]
        self.sync_decor_look();
        self.history.reset();
        if resize {
            self.resize_targets(device);
        }
        Ok(())
    }
    pub fn set_camera_pose(&mut self, pose: CameraPose) -> Result<(), String> {
        self.alive()?;
        pose.validate()?;
        self.camera.pose = pose;
        Ok(())
    }
    pub fn set_framing_offset(&mut self, offset: f64) {
        self.camera.set_framing_offset(offset);
    }
    pub fn pick_world(&self, ndc: [f64; 2]) -> Option<[f64; 3]> {
        if self.disposed {
            None
        } else {
            self.camera.pick_world(ndc, &self.grid)
        }
    }
    pub fn resize(&mut self, device: &wgpu::Device, width: u32, height: u32) -> Result<(), String> {
        self.alive()?;
        if width == 0 || height == 0 || width.max(height) > device.limits().max_texture_dimension_2d
        {
            return Err("Résolution invalide".into());
        }
        if self.size != [width, height] {
            self.size = [width, height];
            self.camera.aspect = f64::from(width) / f64::from(height);
            self.output.texture.destroy();
            self.output = target(device, "output", self.size, self.format);
            self.resize_targets(device);
        }
        Ok(())
    }
    fn resize_targets(&mut self, device: &wgpu::Device) {
        #[cfg(not(target_arch = "wasm32"))]
        let reprojection_enabled = self.post.reprojection.is_some();
        self.post.dispose();
        self.post = Post::new(
            device,
            self.size,
            self.params.render_scale,
            #[cfg(not(target_arch = "wasm32"))]
            self.bloom_scale,
            &self.linear,
        );
        #[cfg(not(target_arch = "wasm32"))]
        if reprojection_enabled {
            self.enable_temporal_reprojection(device);
        }
        #[cfg(not(target_arch = "wasm32"))]
        self.resize_haze(device);
        self.bind_composite(device);
        self.reset();
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn enable_temporal_reprojection(&mut self, device: &wgpu::Device) {
        self.post.enable_reprojection(device, &self.linear);
    }
    pub fn reset(&mut self) {
        self.history.reset();
        self.write_index = 0;
        self.resolved_index = 0;
    }
    fn sync(&mut self, queue: &wgpu::Queue, time: f64, frame: u32, reduced: bool) -> usize {
        let p = &self.params;
        let v = &mut self.values;
        let mut set = |slot: usize, a: [f64; 4]| {
            v[slot * 4..slot * 4 + 4].copy_from_slice(&a.map(|x| x as f32))
        };
        set(
            0,
            [
                time,
                0.,
                self.grid.cell_size,
                if reduced { 0. } else { f64::from(frame % 4096) },
            ],
        );
        set(
            7,
            [p.exposure, p.kelvin_base, p.kelvin_per_heat, p.heat_floor],
        );
        set(
            8,
            [
                p.emission_gamma,
                p.gas_glow,
                p.blue_strength,
                p.blue_soot_cut,
            ],
        );
        set(
            9,
            [
                p.soot_extinction,
                p.smoke_albedo,
                p.anisotropy,
                p.detail_amplitude,
            ],
        );
        set(
            10,
            [
                p.detail_scale,
                p.detail_rise,
                f64::from(p.ray_steps()),
                f64::from(p.light_steps()),
            ],
        );
        let [f, r, u] = self.camera.basis();
        let t = (self.camera.pose.fov.to_radians() / 2.).tan();
        for (i, a) in [
            camera::normalize(p.light_direction),
            p.light_color,
            p.ambient_color,
            p.blue_color,
            self.camera.pose.position,
            f,
            r.map(|x| x * t * self.camera.aspect),
            u.map(|x| x * t),
        ]
        .into_iter()
        .enumerate()
        {
            set(11 + i, [a[0], a[1], a[2], 0.]);
        }
        let d = self.post.volume.texture.size();
        set(
            19,
            [
                f64::from(d.width),
                f64::from(d.height),
                f64::from(self.size[0]),
                f64::from(self.size[1]),
            ],
        );
        queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(v));
        let look = self.native_look.unwrap_or_default();
        #[cfg(not(target_arch = "wasm32"))]
        let (detail_noise, multi_scatter) =
            (self.detail_noise.shader_option(), look.multi_scatter as f32);
        #[cfg(target_arch = "wasm32")]
        let (detail_noise, multi_scatter) = (0., 0.);
        queue.write_buffer(
            &self.extra,
            0,
            bytemuck::cast_slice(&[
                0f32,
                #[cfg(target_arch = "wasm32")]
                if p.skip() { 1. } else { 0. },
                #[cfg(not(target_arch = "wasm32"))]
                if p.skip()
                    && (self.detail_noise != DetailNoise::TwoLatticeOctaves
                        || p.detail_amplitude.abs() * 1.38 <= 7.)
                {
                    1.
                } else {
                    0.
                },
                self.camera.framing_offset as f32,
                if self.format.is_srgb() { 0. } else { 1. },
                p.bloom_strength as f32,
                p.bloom_radius as f32,
                p.bloom_threshold as f32,
                self.hdr_headroom,
                self.camera.near as f32,
                self.camera.far as f32,
                detail_noise,
                multi_scatter,
                self.ray.glow_gains(look.fire_glow as f32)[0],
                look.fire_glow_radius as f32,
                (look.edge_fade * look.edge_fade_cells) as f32,
                look.sharpen as f32,
                self.glow_tint[0],
                self.glow_tint[1],
                self.glow_tint[2],
                self.ray.glow_gains(look.fire_glow as f32)[1],
            ]),
        );
        #[cfg(target_arch = "wasm32")]
        let weight = self.history.update(
            self.camera.view_projection(),
            [d.width, d.height],
            time,
            p.temporal_blend,
            reduced,
            &self.grid,
        );
        #[cfg(not(target_arch = "wasm32"))]
        let weight = self.sync_temporal(queue, [d.width, d.height], time, reduced);
        queue.write_buffer(
            &self.post.temporal_uniform,
            16,
            bytemuck::cast_slice(&[weight as f32, 0., 0., 0.]),
        );
        queue.write_buffer(
            &self.post.bloom_uniform,
            16,
            bytemuck::cast_slice(&[
                self.params.bloom_strength as f32,
                self.params.bloom_radius as f32,
                self.params.bloom_threshold as f32,
                0.,
            ]),
        );
        if reduced || self.params.temporal_blend == 0. {
            0
        } else {
            self.write_index + 1
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn sync_temporal(
        &mut self,
        queue: &wgpu::Queue,
        size: [u32; 2],
        time: f64,
        reduced: bool,
    ) -> f64 {
        self.reproject = false;
        let matrix = self.camera.view_projection();
        let blend = self.params.temporal_blend;
        let Some(pass) = &self.post.reprojection else {
            return self
                .history
                .update(matrix, size, time, blend, reduced, &self.grid);
        };
        let (weight, previous) = self
            .history
            .update_with_reprojection(matrix, size, time, blend, reduced, &self.grid);
        if let Some(previous) = previous {
            let mut data = [0f32; 40];
            data[..16].copy_from_slice(&self.camera.inverse_view_projection().map(|x| x as f32));
            data[16..32].copy_from_slice(&previous.map(|x| x as f32));
            data[32..35].copy_from_slice(&self.grid.origin().map(|x| x as f32));
            data[36..39].copy_from_slice(&self.grid.world_size.map(|x| x as f32));
            queue.write_buffer(&pass.uniform, 0, bytemuck::cast_slice(&data));
            self.reproject = true;
        }
        weight
    }
    /// Encode once; no map/poll/fence, and no CPU allocation during steady frames.
    pub fn encode(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        frame: RenderFrame,
        trace: Option<(&Timestamps, u32)>,
        target: Option<&wgpu::TextureView>,
    ) {
        if self.disposed {
            return;
        }
        let current = self.sync(queue, frame.time, frame.index, frame.reduced_motion);
        self.resolved_index = current;
        #[cfg(target_arch = "wasm32")]
        let end = 3;
        #[cfg(not(target_arch = "wasm32"))]
        let end = if self.ray.refresh_light(frame.index, self.light_stride) {
            3
        } else {
            2
        };
        self.encode_lighting(encoder, trace, 0..end);
        self.encode_raymarch(encoder, trace);
        self.encode_temporal(
            encoder,
            current,
            trace,
            #[cfg(not(target_arch = "wasm32"))]
            self.reproject,
        );
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(embers) = &self.embers {
            embers.encode(
                encoder,
                queue,
                current,
                &self.camera,
                self.size,
                self.params.soot_extinction,
            );
        }
        self.encode_bloom(encoder, current, trace);
        #[cfg(not(target_arch = "wasm32"))]
        self.refresh_haze_bindings();
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(haze) = &self.heat_haze {
            haze.march(encoder);
        }
        self.encode_composite(encoder, current, target, trace);
    }
    /// Occupancy reduce/dilate (0, 1) and light volume (2); occupancy only dispatches with skip on.
    fn encode_lighting(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        trace: Option<(&Timestamps, u32)>,
        passes: std::ops::Range<usize>,
    ) {
        let stamp = |section| trace.map(|(t, f)| (t, f * QUERIES_PER_FRAME + section * 2));
        for (i, p) in self
            .lighting
            .iter()
            .enumerate()
            .take(passes.end)
            .skip(passes.start)
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some(SECTIONS[i + 1]),
                timestamp_writes: stamp(i as u32 + 1).map(|(t, q)| t.compute_writes(q)),
            });
            if i == 2 || self.params.skip() {
                pass.set_pipeline(&p.pipeline);
                pass.set_bind_group(0, &p.group, &[]);
                pass.dispatch_workgroups(p.count.min(65535), p.count.div_ceil(65535), 1);
            }
        }
    }
    fn encode_composite(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        current: usize,
        target: Option<&wgpu::TextureView>,
        trace: Option<(&Timestamps, u32)>,
    ) {
        let draw = &self.composite[current];
        // C139 haze wins; its groups read hdr_before_halo() when embers exist.
        #[cfg(not(target_arch = "wasm32"))]
        let draw = self
            .hazed_composite(current)
            .or(self.embers.as_ref().map(|e| &e.composite))
            .unwrap_or(draw);
        draw_pass(
            encoder,
            Some(draw),
            target.unwrap_or(&self.output.view),
            "composite",
            trace.map(|(t, f)| (t, f * QUERIES_PER_FRAME + 36)),
        );
    }
    fn encode_raymarch(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        trace: Option<(&Timestamps, u32)>,
    ) {
        let stamp = trace.map(|(t, f)| (t, f * QUERIES_PER_FRAME + 8));
        let ray = self.prepare_ray(encoder);
        // Pixels outside the projected box keep the cleared zero.
        let d = self.post.volume.texture.size();
        let scissor = self.camera.box_scissor(
            self.grid.origin(),
            self.grid.world_size,
            [d.width, d.height],
        );
        draw_pass_in(
            encoder,
            Some(ray),
            &self.post.volume.view,
            "raymarch",
            stamp,
            scissor,
        );
    }
    fn encode_temporal(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        current: usize,
        trace: Option<(&Timestamps, u32)>,
        #[cfg(not(target_arch = "wasm32"))] reproject: bool,
    ) {
        let stamp = trace.map(|(t, f)| (t, f * QUERIES_PER_FRAME + 10));
        if current > 0 {
            let draw = &self.post.temporal[self.write_index];
            #[cfg(not(target_arch = "wasm32"))]
            let draw = if reproject {
                &self.post.reprojection.as_ref().unwrap().draw[self.write_index]
            } else {
                draw
            };
            draw_pass(
                encoder,
                Some(draw),
                &self.post.history[self.write_index].view,
                "temporal",
                stamp,
            );
            self.write_index = 1 - self.write_index;
        } else if let Some((t, q)) = stamp {
            let _pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("temporal bypass timestamp"),
                timestamp_writes: Some(t.compute_writes(q)),
            });
        }
    }
    fn encode_bloom(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        current: usize,
        trace: Option<(&Timestamps, u32)>,
    ) {
        let stamp = |section| trace.map(|(t, f)| (t, f * QUERIES_PER_FRAME + section * 2));
        let draw = &self.post.high[current];
        #[cfg(not(target_arch = "wasm32"))]
        let draw = self.embers.as_ref().map_or(draw, |e| &e.high);
        draw_pass(
            encoder,
            Some(draw),
            &self.post.bright.view,
            "bloom high pass",
            stamp(6),
        );
        for (i, p) in self.post.blur.iter().enumerate() {
            let target = if i % 2 == 0 {
                &self.post.horizontal[i / 2]
            } else {
                &self.post.vertical[i / 2]
            };
            draw_pass(
                encoder,
                Some(p),
                &target.view,
                "bloom blur",
                stamp(7 + i as u32),
            );
        }
        draw_pass(
            encoder,
            Some(&self.post.bloom),
            &self.post.horizontal[0].view,
            "bloom composite",
            stamp(17),
        );
    }
    /// Encode just one effect on already-rendered targets, with its usual shaders.
    /// A bench submits and waits between samples to exclude producer-stage latency
    /// from Metal's overlapping pass timestamps. No readback or wait occurs here.
    pub fn encode_post_profile(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        effect: PostEffect,
        trace: Option<(&Timestamps, u32)>,
    ) {
        if self.disposed {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        self.refresh_haze_bindings();
        match effect {
            PostEffect::Occupancy => self.encode_lighting(encoder, trace, 0..2),
            PostEffect::Light => self.encode_lighting(encoder, trace, 2..3),
            PostEffect::Raymarch => self.encode_raymarch(encoder, trace),
            PostEffect::Composite => {
                self.encode_composite(encoder, self.resolved_index, None, trace)
            }
            PostEffect::Temporal => {
                queue.write_buffer(
                    &self.post.temporal_uniform,
                    16,
                    bytemuck::cast_slice(&[self.params.temporal_blend as f32, 0., 0., 0.]),
                );
                let current = if self.params.temporal_blend == 0. {
                    0
                } else {
                    self.write_index + 1
                };
                self.encode_temporal(
                    encoder,
                    current,
                    trace,
                    #[cfg(not(target_arch = "wasm32"))]
                    false,
                );
            }
            PostEffect::Bloom => {
                let current = if self.params.temporal_blend == 0. {
                    0
                } else {
                    2 - self.write_index
                };
                self.encode_bloom(encoder, current, trace);
            }
        }
    }
    /// Explicit export only. Rows are padded to 256 bytes; no call from encode().
    #[cfg(test)]
    pub(crate) fn cabin_probe_fields(&self) -> [(&'static str, &Field); 2] {
        [("light", &self.light), ("volume", &self.post.volume)]
    }
    pub fn copy_image(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> wgpu::Buffer {
        assert!(!self.disposed);
        copy_output(&self.output, device, queue)
    }
    pub fn dispose(&mut self) {
        if self.disposed {
            return;
        }
        self.disposed = true;
        #[cfg(not(target_arch = "wasm32"))]
        self.drop_fire_effects();
        #[cfg(not(target_arch = "wasm32"))]
        self.heat_haze.take();
        self.post.dispose();
        for f in [
            &self.output,
            &self.light,
            &self.raw,
            &self.occupancy,
            &self.lut,
            &self.fallback_color,
        ] {
            f.texture.destroy();
        }
        #[cfg(not(target_arch = "wasm32"))]
        for view in self.ray.detail_views(&self.ray_views) {
            view.texture().destroy();
        }
        self.fallback_depth.destroy();
        self.uniform.destroy();
        self.extra.destroy();
    }
}
impl Drop for Render {
    fn drop(&mut self) {
        self.dispose();
    }
}
fn draw_pass(
    encoder: &mut wgpu::CommandEncoder,
    draw: Option<&Draw>,
    target: &wgpu::TextureView,
    label: &str,
    stamp: Option<(&Timestamps, u32)>,
) {
    draw_pass_in(encoder, draw, target, label, stamp, None);
}
/// The pass always clears its target; a scissor limits only the draw.
fn draw_pass_in(
    encoder: &mut wgpu::CommandEncoder,
    draw: Option<&Draw>,
    target: &wgpu::TextureView,
    label: &str,
    stamp: Option<(&Timestamps, u32)>,
    scissor: Option<[u32; 4]>,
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
        timestamp_writes: stamp.map(|(t, q)| t.render_writes(q)),
        occlusion_query_set: None,
        multiview_mask: None,
    });
    if let Some([x, y, width, height]) = scissor {
        if width == 0 || height == 0 {
            return;
        }
        pass.set_scissor_rect(x, y, width, height);
    }
    if let Some(p) = draw {
        pass.set_pipeline(&p.pipeline);
        pass.set_bind_group(0, &p.group, &[]);
        pass.draw(0..3, 0..1);
    }
}

pub(crate) fn copy_output(
    output: &crate::field::Field,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> wgpu::Buffer {
    let size = output.texture.size();
    let row = (size.width * 4).div_ceil(256) * 256;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("explicit image readback"),
        size: u64::from(row * size.height),
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        output.texture.as_image_copy(),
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
    buffer
}
/// Rust façade delegates live here so sim.rs retains only render lifecycle calls.
impl crate::sim::VolumetricCore {
    pub fn set_render_params(&mut self, patch: &serde_json::Value) -> Result<(), String> {
        self.render.set_render_params(&self.device, patch)?;
        #[cfg(not(target_arch = "wasm32"))]
        if self.render.native_look().is_some() {
            self.render_overrides
                .extend(patch.as_object().expect("validated patch").clone());
        }
        Ok(())
    }
    pub fn render_params(&self) -> &FlameRenderParams {
        self.render.params()
    }
    pub fn set_camera_pose(&mut self, pose: CameraPose) -> Result<(), String> {
        self.render.set_camera_pose(pose)
    }
    pub fn set_hdr_headroom(&mut self, headroom: f32) {
        self.render.set_hdr_headroom(headroom);
    }
    pub fn hdr_headroom(&self) -> f32 {
        self.render.hdr_headroom()
    }
    pub fn get_camera_pose(&self) -> CameraPose {
        self.render.camera().pose.clone()
    }
    pub fn set_framing_offset(&mut self, offset: f64) {
        self.render.set_framing_offset(offset);
    }
    pub fn pick_world(&self, ndc: [f64; 2]) -> Option<[f64; 3]> {
        self.render.pick_world(ndc)
    }
    pub fn resize(&mut self, width: u32, height: u32) -> Result<(), String> {
        self.render.resize(&self.device, width, height)?;
        if let Some(scene) = &mut self.scene {
            scene.pass.resize(width, height)?;
            self.bind_scene_targets()?;
        }
        Ok(())
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub mod profiles;

#[cfg(all(test, not(target_arch = "wasm32")))]
mod detail_metal;

#[cfg(not(target_arch = "wasm32"))]
mod irradiance;
#[cfg(not(target_arch = "wasm32"))]
use irradiance::VolumeRay;
#[cfg(target_arch = "wasm32")]
type VolumeRay = Draw;

#[cfg(target_arch = "wasm32")]
impl Render {
    fn prepare_ray(&self, _: &mut wgpu::CommandEncoder) -> &Draw {
        &self.ray
    }
}

#[cfg(target_arch = "wasm32")]
impl Draw {
    fn glow_gains(&self, gain: f32) -> [f32; 2] {
        [gain, 0.]
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub mod capture;
#[cfg(not(target_arch = "wasm32"))]
mod emission;
