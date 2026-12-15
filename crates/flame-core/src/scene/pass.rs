use super::*;
use wgpu::util::DeviceExt;
pub const SCENE_SHADER: &str = include_str!("../../shaders/scene.wgsl");
pub const DISPLAY_SHADER: &str = include_str!("../../shaders/scene_display.wgsl");
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub(super) struct Vertex {
    pub(super) position: [f32; 3],
    pub(super) normal: [f32; 3],
    pub(super) color: [f32; 4],
}
struct Mesh {
    vertices: wgpu::Buffer,
    indices: wgpu::Buffer,
    uniform: wgpu::Buffer,
    group: wgpu::BindGroup,
    count: u32,
    double_sided: bool,
    #[cfg(not(target_arch = "wasm32"))]
    nozzle: Option<(Vec<Vertex>, [f32; 3])>,
}
impl Drop for Mesh {
    fn drop(&mut self) {
        self.vertices.destroy();
        self.indices.destroy();
        self.uniform.destroy();
    }
}
/// Output is linear Rgba16Float, depth is Depth32Float in WebGPU [0,1].
/// Resize replaces both views: consumers must rebuild their bindings afterwards.
/// dispose destroys only owned resources, never the shared device or queue.
pub struct ScenePass {
    pub(super) device: wgpu::Device,
    queue: wgpu::Queue,
    color: wgpu::Texture,
    color_view: wgpu::TextureView,
    depth: wgpu::Texture,
    depth_view: wgpu::TextureView,
    uniform: wgpu::Buffer,
    pub(super) group: wgpu::BindGroup,
    dfg: wgpu::Texture,
    pub(super) pipeline: wgpu::RenderPipeline,
    double_pipeline: wgpu::RenderPipeline,
    material_layout: wgpu::BindGroupLayout,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) decor: Option<crate::render::decor_light::DecorLight>,
    #[cfg(not(target_arch = "wasm32"))]
    cabin: Option<(
        wgpu::RenderPipeline,
        wgpu::RenderPipeline,
        wgpu::BindGroup,
        wgpu::ShaderModule,
    )>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) corridor_lighting: Option<super::catalogue::CorridorLighting>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) scene_light: Option<super::integration::SceneLight>,
    meshes: Vec<Mesh>,
    disposed: bool,
}
fn texture(
    device: &wgpu::Device,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
) -> (wgpu::Texture, wgpu::TextureView) {
    let t = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("C42 scene attachment"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT
            | wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let v = t.create_view(&Default::default());
    (t, v)
}
fn size_valid(device: &wgpu::Device, w: u32, h: u32) -> Result<(), String> {
    let max = device.limits().max_texture_dimension_2d;
    if w == 0 || h == 0 || w > max || h > max || u64::from(w) * u64::from(h) > 33_554_432 {
        Err("Résolution scène hors bornes".into())
    } else {
        Ok(())
    }
}
pub(super) fn scene_pipeline(
    device: &wgpu::Device,
    module: &wgpu::ShaderModule,
    layout: &wgpu::PipelineLayout,
    vertex: &str,
    fragment: &str,
    cull: Option<wgpu::Face>,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("C42 scene"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module,
            entry_point: Some(vertex),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: 40,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x4],
            })],
        },
        primitive: wgpu::PrimitiveState {
            cull_mode: cull,
            ..Default::default()
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        fragment: Some(wgpu::FragmentState {
            module,
            entry_point: Some(fragment),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::TextureFormat::Rgba16Float.into())],
        }),
        multiview_mask: None,
        cache: None,
    })
}
impl ScenePass {
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn field_pipelines(
        &self,
        field_layout: &wgpu::BindGroupLayout,
    ) -> [wgpu::RenderPipeline; 2] {
        let frame = self.pipeline.get_bind_group_layout(0);
        let cabin_layout = self
            .cabin
            .as_ref()
            .map(|(pipeline, ..)| pipeline.get_bind_group_layout(2));
        let mut layouts = vec![Some(&frame), Some(&self.material_layout)];
        if let Some(layout) = &cabin_layout {
            layouts.push(Some(layout));
        }
        layouts.push(Some(field_layout));
        let layout = self
            .device
            .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("scene with decor light"),
                bind_group_layouts: &layouts,
                immediate_size: 0,
            });
        // In the Couloir field pipeline the point uniform holds only the
        // pilot. Use the same BRDF and attenuation as the point pipeline.
        let source = if self.corridor_lighting.is_some() {
            SCENE_SHADER.replacen(
                "    let up=normalize",
                r#"    if frame.fire.w > 0.0 {
        let delta=frame.fire.xyz-p.position;
        let distance2=dot(delta,delta);
        let direction=(frame.view*vec4f(delta/max(sqrt(distance2),1e-20),0)).xyz;
        color+=direct(base,metal,rough,n,v,direction,frame.fire_color.rgb*frame.fire.w/max(distance2,0.01));
    }
    let up=normalize"#,
                1,
            ).into()
        } else {
            SCENE_SHADER.into()
        };
        let module = self
            .device
            .create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("C138 scene"),
                source: wgpu::ShaderSource::Wgsl(source),
            });
        let (shader, vertex, fragment) = match &self.cabin {
            Some((_, _, _, shader)) => (shader, "cabin_vertex", "cabin_field_fragment"),
            None => (&module, "scene_vertex", "field_fragment"),
        };
        [Some(wgpu::Face::Back), None]
            .map(|cull| scene_pipeline(&self.device, shader, &layout, vertex, fragment, cull))
    }
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        size_valid(device, width, height)?;
        let reference = reference();
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("C42 frame"),
            size: 240,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("scene frame"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let material_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("scene material"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let dfg = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Three r185 DFG LUT"),
            size: wgpu::Extent3d {
                width: 16,
                height: 16,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rg16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        queue.write_texture(
            dfg.as_image_copy(),
            bytemuck::cast_slice(&reference.dfg),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(64),
                rows_per_image: Some(16),
            },
            dfg.size(),
        );
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("scene frame"),
            layout: &frame_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(
                        &dfg.create_view(&Default::default()),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("C42 scene"),
            source: wgpu::ShaderSource::Wgsl(SCENE_SHADER.into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("C42 scene"),
            bind_group_layouts: &[Some(&frame_layout), Some(&material_layout)],
            immediate_size: 0,
        });
        let pipeline = scene_pipeline(
            device,
            &module,
            &layout,
            "scene_vertex",
            "scene_fragment",
            Some(wgpu::Face::Back),
        );
        let double_pipeline = scene_pipeline(
            device,
            &module,
            &layout,
            "scene_vertex",
            "scene_fragment",
            None,
        );
        let (color, color_view) = texture(device, width, height, wgpu::TextureFormat::Rgba16Float);
        let (depth, depth_view) = texture(device, width, height, wgpu::TextureFormat::Depth32Float);
        Ok(Self {
            device: device.clone(),
            queue: queue.clone(),
            color,
            color_view,
            depth,
            depth_view,
            uniform,
            group,
            dfg,
            pipeline,
            double_pipeline,
            material_layout,
            #[cfg(not(target_arch = "wasm32"))]
            decor: None,
            #[cfg(not(target_arch = "wasm32"))]
            cabin: None,
            #[cfg(not(target_arch = "wasm32"))]
            corridor_lighting: None,
            #[cfg(not(target_arch = "wasm32"))]
            scene_light: None,
            meshes: vec![],
            disposed: false,
        })
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn bind_cabin(
        &mut self,
        source: String,
        resources: &[(u32, wgpu::BindingResource)],
    ) {
        let module = crate::pipeline::module(&self.device, "Cabane C53", source);
        use wgpu::ShaderStages as Stage;
        let mut entries: Vec<_> = [
            Stage::FRAGMENT,
            Stage::FRAGMENT,
            Stage::VERTEX,
            Stage::VERTEX,
            Stage::VERTEX,
            Stage::VERTEX,
        ]
        .into_iter()
        .enumerate()
        .map(|(i, visibility)| wgpu::BindGroupLayoutEntry {
            binding: i as u32,
            visibility,
            ty: wgpu::BindingType::Buffer {
                ty: if i == 5 {
                    wgpu::BufferBindingType::Uniform
                } else {
                    wgpu::BufferBindingType::Storage { read_only: true }
                },
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        })
        .collect();
        entries.extend([
            wgpu::BindGroupLayoutEntry {
                binding: 6,
                visibility: Stage::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D3,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 7,
                visibility: Stage::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            },
        ]);
        let layout = self
            .device
            .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("Cabane"),
                entries: &entries,
            });
        let group = crate::pipeline::group(&self.device, &layout, resources);
        let bindings = self
            .device
            .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("Cabane"),
                bind_group_layouts: &[
                    Some(&self.pipeline.get_bind_group_layout(0)),
                    Some(&self.material_layout),
                    Some(&layout),
                ],
                immediate_size: 0,
            });
        let make = |cull| {
            scene_pipeline(
                &self.device,
                &module,
                &bindings,
                "cabin_vertex",
                "cabin_fragment",
                cull,
            )
        };
        let had_cabin = self.cabin.is_some();
        self.cabin = Some((make(Some(wgpu::Face::Back)), make(None), group, module));
        // C138 field pipelines depend on the cabin group: rebuild them so the
        // light stays at group 3 whatever the order of set_props/bind_scene.
        if let Some(mut field) = self.decor.take() {
            let layout = field.pipelines[0].get_bind_group_layout(if had_cabin { 3 } else { 2 });
            field.pipelines = self.field_pipelines(&layout);
            self.decor = Some(field);
        }
    }
    pub fn color_view(&self) -> &wgpu::TextureView {
        &self.color_view
    }
    pub fn depth_view(&self) -> &wgpu::TextureView {
        &self.depth_view
    }
    /// For explicit bench exports only, never frame-loop readbacks.
    pub fn color_texture(&self) -> &wgpu::Texture {
        &self.color
    }
    pub fn depth_texture(&self) -> &wgpu::Texture {
        &self.depth
    }
    pub fn mesh_count(&self) -> usize {
        self.meshes.len()
    }
    /// Atomic replacement after complete CPU validation; structural upload only.
    /// Includes the floor and recipe meshes if desired; [] explicitly clears all.
    pub fn set_props(&mut self, props: &[PropMesh]) -> Result<(), String> {
        if self.disposed {
            return Err("Passe scène détruite".into());
        }
        validate_props(props)?;
        let prepared = props
            .iter()
            .map(|p| {
                let normal = normal_matrix(p.world)?;
                let vertices = p
                    .positions
                    .iter()
                    .enumerate()
                    .map(|(i, pos)| Vertex {
                        position: transform(p.world, *pos, 1.),
                        normal: cpu::normalize(transform(normal, p.normals[i], 0.).map(f64::from))
                            .map(|v| v as f32),
                        color: p.colors.get(i).copied().unwrap_or([1.; 4]),
                    })
                    .collect::<Vec<_>>();
                if vertices
                    .iter()
                    .any(|v| v.position.iter().chain(&v.normal).any(|x| !x.is_finite()))
                {
                    return Err("Transformation scène non représentable".into());
                }
                let mut indices = p.indices.clone();
                if determinant(p.world) < 0. {
                    for t in indices.as_chunks_mut::<3>().0 {
                        t.swap(1, 2);
                    }
                }
                Ok((vertices, indices))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let meshes = props
            .iter()
            .zip(prepared)
            .map(|(p, (vertices, indices))| {
                let buffer = |label, bytes, usage| {
                    self.device
                        .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                            label: Some(label),
                            contents: bytes,
                            usage,
                        })
                };
                #[cfg(target_arch = "wasm32")]
                let dynamic = wgpu::BufferUsages::empty();
                #[cfg(not(target_arch = "wasm32"))]
                let nozzle =
                    self.corridor_lighting.is_some() && p.name.starts_with("core/carried-nozzle/");
                #[cfg(not(target_arch = "wasm32"))]
                let dynamic = if nozzle {
                    wgpu::BufferUsages::COPY_DST
                } else {
                    wgpu::BufferUsages::empty()
                };
                let m = &p.material;
                let u = [
                    m.color[0],
                    m.color[1],
                    m.color[2],
                    1.,
                    m.emissive[0],
                    m.emissive[1],
                    m.emissive[2],
                    0.,
                    m.roughness,
                    m.metalness,
                    0.,
                    0.,
                ];
                let uniform = buffer(
                    "scene material",
                    bytemuck::cast_slice(&u),
                    wgpu::BufferUsages::UNIFORM | dynamic,
                );
                let group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("scene material"),
                    layout: &self.material_layout,
                    entries: &[wgpu::BindGroupEntry {
                        binding: 0,
                        resource: uniform.as_entire_binding(),
                    }],
                });
                Mesh {
                    vertices: buffer(
                        &p.name,
                        bytemuck::cast_slice(&vertices),
                        wgpu::BufferUsages::VERTEX | dynamic,
                    ),
                    indices: buffer(
                        &p.name,
                        bytemuck::cast_slice(&indices),
                        wgpu::BufferUsages::INDEX,
                    ),
                    uniform,
                    group,
                    count: indices.len() as u32,
                    double_sided: m.double_sided,
                    #[cfg(not(target_arch = "wasm32"))]
                    nozzle: nozzle.then_some((vertices, m.emissive)),
                }
            })
            .collect();
        #[cfg(not(target_arch = "wasm32"))]
        {
            if self.cabin.take().is_some()
                && let Some(mut field) = self.decor.take()
            {
                let layout = field.pipelines[0].get_bind_group_layout(3);
                field.pipelines = self.field_pipelines(&layout);
                self.decor = Some(field);
            }
        }
        self.meshes = meshes;
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn update_nozzle(&self, world: Mat4, lit: bool) {
        for mesh in &self.meshes {
            if let Some((rest, emissive)) = &mesh.nozzle {
                let vertices: Vec<_> = rest
                    .iter()
                    .map(|v| Vertex {
                        position: transform(world, v.position, 1.),
                        normal: transform(world, v.normal, 0.),
                        color: v.color,
                    })
                    .collect();
                self.queue
                    .write_buffer(&mesh.vertices, 0, bytemuck::cast_slice(&vertices));
                let glow = if lit { *emissive } else { [0.; 3] };
                self.queue
                    .write_buffer(&mesh.uniform, 16, bytemuck::cast_slice(&glow));
            }
        }
    }

    pub fn resize(&mut self, width: u32, height: u32) -> Result<(), String> {
        if self.disposed {
            return Err("Passe scène détruite".into());
        }
        size_valid(&self.device, width, height)?;
        if self.color.width() == width && self.color.height() == height {
            return Ok(());
        }
        let (color, view) = texture(
            &self.device,
            width,
            height,
            wgpu::TextureFormat::Rgba16Float,
        );
        let (depth, depth_view) = texture(
            &self.device,
            width,
            height,
            wgpu::TextureFormat::Depth32Float,
        );
        self.color.destroy();
        self.depth.destroy();
        self.color = color;
        self.color_view = view;
        self.depth = depth;
        self.depth_view = depth_view;
        Ok(())
    }
    /// Upload CPU state before encoding/submitting one frame. No map or fence.
    pub fn update(
        &self,
        camera: SceneCamera,
        key: [f32; 3],
        fire: cpu::FireLight,
    ) -> Result<(), String> {
        if self.disposed {
            return Err("Passe scène détruite".into());
        }
        let mut u = Vec::with_capacity(60);
        u.extend(camera.view.into_iter().flatten());
        u.extend(camera.projection.into_iter().flatten());
        let mut push = |v: [f64; 3], w: f64| {
            u.extend(v.map(|x| x as f32));
            u.push(w as f32);
        };
        push(camera.position.map(f64::from), 0.);
        push(key.map(f64::from), 0.);
        push(fire.position, fire.intensity);
        let (hemisphere, key_gain) = (0.25, 0.35);
        #[cfg(not(target_arch = "wasm32"))]
        let (hemisphere, key_gain) = self.scene_light.map_or((hemisphere, key_gain), |light| {
            (light.hemisphere, light.key)
        });
        push(cpu::color(0xff9a4a), 0.);
        push(cpu::color(0x8899aa).map(|v| v * hemisphere), 0.);
        push(cpu::color(0x1a1410).map(|v| v * hemisphere), 0.);
        push(cpu::color(0xfff1e0).map(|v| v * key_gain), 0.);
        if u.iter().any(|v| !v.is_finite())
            || fire.intensity < 0.
            || cpu::dot(key.map(f64::from), key.map(f64::from)) < 1e-12
        {
            return Err("Uniformes scène invalides".into());
        }
        self.queue
            .write_buffer(&self.uniform, 0, bytemuck::cast_slice(&u));
        Ok(())
    }
    pub fn encode(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        timestamps: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) -> Result<(), String> {
        if self.disposed {
            return Err("Passe scène détruite".into());
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(field) = &self.decor {
            field.encode(encoder);
        }
        let c = cpu::color(0x0b0b0e);
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("scene"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &self.color_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: c[0],
                        g: c[1],
                        b: c[2],
                        a: 1.,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &self.depth_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            timestamp_writes: timestamps,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_bind_group(0, &self.group, &[]);
        let pipelines = [&self.pipeline, &self.double_pipeline];
        #[cfg(not(target_arch = "wasm32"))]
        let pipelines = {
            let surface = if let Some((single, double, group, _)) = &self.cabin {
                pass.set_bind_group(2, group, &[]);
                [single, double]
            } else {
                pipelines
            };
            if let Some(field) = &self.decor {
                pass.set_bind_group(
                    if self.cabin.is_some() { 3 } else { 2 },
                    &field.surface,
                    &[],
                );
                [&field.pipelines[0], &field.pipelines[1]]
            } else {
                surface
            }
        };
        for (index, m) in self.meshes.iter().enumerate() {
            pass.set_pipeline(pipelines[usize::from(m.double_sided)]);
            pass.set_bind_group(1, &m.group, &[]);
            pass.set_vertex_buffer(0, m.vertices.slice(..));
            pass.set_index_buffer(m.indices.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..m.count, 0, index as u32..index as u32 + 1);
        }
        Ok(())
    }
    pub fn dispose(&mut self) {
        if self.disposed {
            return;
        }
        self.disposed = true;
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.decor.take();
            self.cabin.take();
        }
        self.meshes.clear();
        self.color.destroy();
        self.depth.destroy();
        self.uniform.destroy();
        self.dfg.destroy();
    }
}
impl Drop for ScenePass {
    fn drop(&mut self) {
        self.dispose();
    }
}
