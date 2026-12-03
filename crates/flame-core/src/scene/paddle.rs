#[path = "paddle_heat.rs"]
mod paddle_heat;
use super::pass::{SCENE_SHADER, ScenePass, Vertex, scene_pipeline};
use crate::bar::{HANDLE_END, HANDLE_RADIUS, HANDLE_SIDES, HANDLE_START, Paddle};
use paddle_heat::HeatTexture;
use wgpu::util::DeviceExt;

pub(crate) struct PaddleDraw {
    heat: HeatTexture,
    field: bool,
    pipeline: wgpu::RenderPipeline,
    vertices: wgpu::Buffer,
    materials: [wgpu::BindGroup; 2],
    count: u32,
}

fn geometry(half: [f32; 3], handle: bool) -> Vec<Vertex> {
    let mut vertices = Vec::new();
    for axis in 0..3 {
        for sign in [-1., 1.] {
            for [u, v] in [
                [-1., -1.],
                [1., -1.],
                [1., 1.],
                [-1., -1.],
                [1., 1.],
                [-1., 1.],
            ] {
                let mut pos = [0.; 3];
                let mut normal = [0.; 3];
                normal[axis] = sign;
                pos[axis] = sign;
                pos[(axis + 1) % 3] = sign * u;
                pos[(axis + 2) % 3] = v;
                vertices.push(Vertex {
                    position: std::array::from_fn(|i| pos[i] * half[i]),
                    normal,
                    color: [0.5 + 0.5 * pos[0], 0.5 + 0.5 * pos[2], 1., 1.],
                });
            }
        }
    }
    if handle {
        let scale = half[0] / 0.32;
        let ring = |i: u32| {
            let (s, c) = (i as f32 * std::f32::consts::TAU / HANDLE_SIDES as f32).sin_cos();
            [0., c, s]
        };
        for i in 0..HANDLE_SIDES {
            let a = ring(i);
            let b = ring((i + 1) % HANDLE_SIDES);
            let vertex = |x: f32, r: [f32; 3], normal| Vertex {
                position: [
                    x * scale,
                    HANDLE_RADIUS * scale * r[1],
                    HANDLE_RADIUS * scale * r[2],
                ],
                normal,
                color: [0.; 4],
            };
            for (x, r) in [
                (HANDLE_START, a),
                (HANDLE_START, b),
                (HANDLE_END, b),
                (HANDLE_START, a),
                (HANDLE_END, b),
                (HANDLE_END, a),
            ] {
                vertices.push(vertex(x, r, r));
            }
            for (x, normal, first, last) in [
                (HANDLE_START, [-1., 0., 0.], b, a),
                (HANDLE_END, [1., 0., 0.], a, b),
            ] {
                for r in [[0.; 3], first, last] {
                    vertices.push(vertex(x, r, normal));
                }
            }
        }
    }
    vertices
}

impl PaddleDraw {
    fn new(scene: &ScenePass, paddle: &Paddle) -> Self {
        let device = &scene.device;
        let vertices = geometry(paddle.pose.half.map(|x| x as f32), paddle.pose.has_handle);
        let count = vertices.len() as u32;
        let vertices = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("maillage palette"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let entry = |binding, visibility, ty| wgpu::BindGroupLayoutEntry {
            binding,
            visibility,
            ty: wgpu::BindingType::Buffer {
                ty,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        use wgpu::{BufferBindingType as B, ShaderStages as S};
        let heat = HeatTexture::new(device, &paddle.heat);
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("palette thermique"),
            entries: &[
                entry(0, S::FRAGMENT, B::Uniform),
                entry(1, S::VERTEX, B::Uniform),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: S::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let materials =
            [(0xb0b1b5, 0.4, 0.25), (0x504646, 0.65, 0.2)].map(|(hex, rough, metal)| {
                let [r, g, b] = super::cpu::color(hex).map(|v| v as f32);
                let m = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("matériau palette"),
                    contents: bytemuck::cast_slice(&[
                        r, g, b, 1., 0., 0., 0., 0., rough, metal, 0., 0.,
                    ]),
                    usage: wgpu::BufferUsages::UNIFORM,
                });
                crate::pipeline::group(
                    device,
                    &layout,
                    &[
                        (0, crate::pipeline::buf(&m)),
                        (1, crate::pipeline::buf(&paddle.uniform)),
                        (2, wgpu::BindingResource::TextureView(&heat.view)),
                    ],
                )
            });
        let frame = scene.pipeline.get_bind_group_layout(0);
        let field_layout = scene
            .decor
            .as_ref()
            .map(|d| d.pipelines[0].get_bind_group_layout(2));
        let mut layouts = vec![Some(&frame), Some(&layout)];
        if let Some(field) = &field_layout {
            layouts.push(Some(field));
        }
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("palette"),
            bind_group_layouts: &layouts,
            immediate_size: 0,
        });
        let shader = crate::pipeline::module(
            device,
            "palette",
            format!(
                "{}\n{}",
                SCENE_SHADER,
                include_str!("../../shaders/paddle_scene.wgsl")
            ),
        );
        let field = field_layout.is_some();
        let pipeline = scene_pipeline(
            device,
            &shader,
            &pipeline_layout,
            "tool_vertex",
            if field { "tool_field" } else { "tool_point" },
            Some(wgpu::Face::Back),
        );
        Self {
            heat,
            field,
            pipeline,
            materials,
            vertices,
            count,
        }
    }
    pub(crate) fn encode(
        scene: &ScenePass,
        paddle: &mut Paddle,
        encoder: &mut wgpu::CommandEncoder,
    ) {
        if paddle
            .draw
            .as_ref()
            .is_none_or(|d| d.field != scene.decor.is_some())
        {
            paddle.draw = Some(Self::new(scene, paddle));
        }
        let draw = paddle.draw.as_ref().unwrap();
        draw.heat.encode(encoder);
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("palette chauffée"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: scene.color_view(),
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: scene.depth_view(),
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        pass.set_pipeline(&draw.pipeline);
        pass.set_bind_group(0, &scene.group, &[]);
        if let Some(field) = &scene.decor {
            pass.set_bind_group(2, &field.surface, &[]);
        }
        pass.set_vertex_buffer(0, draw.vertices.slice(..));
        pass.set_bind_group(1, &draw.materials[0], &[]);
        pass.draw(0..36, 0..1);
        if draw.count > 36 {
            pass.set_bind_group(1, &draw.materials[1], &[]);
            pass.draw(36..draw.count, 0..1);
        }
    }
}
