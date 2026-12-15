//! C42 scene-only images and GPU timestamps. No change to C41's main binary.
use flame_core::scene::*;
use serde_json::json;
use std::{error::Error, fs, path::PathBuf};
fn wait(device: &wgpu::Device) -> Result<(), Box<dyn Error>> {
    device.poll(wgpu::PollType::wait_indefinitely())?;
    Ok(())
}
fn read(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Result<Vec<u8>, Box<dyn Error>> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    wait(device)?;
    rx.recv()??;
    let out = buffer.slice(..).get_mapped_range()?.to_vec();
    buffer.unmap();
    Ok(out)
}
fn copy(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    texture: &wgpu::Texture,
    bpp: u32,
) -> Result<Vec<u8>, Box<dyn Error>> {
    let row = (texture.width() * bpp).div_ceil(256) * 256;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("C42 explicit export"),
        size: u64::from(row) * u64::from(texture.height()),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    let mut source = texture.as_image_copy();
    if texture.format() == wgpu::TextureFormat::Depth32Float {
        source.aspect = wgpu::TextureAspect::DepthOnly;
    }
    encoder.copy_texture_to_buffer(
        source,
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(texture.height()),
            },
        },
        texture.size(),
    );
    queue.submit([encoder.finish()]);
    let data = read(device, &buffer)?
        .chunks_exact(row as usize)
        .flat_map(|r| r[..(texture.width() * bpp) as usize].to_vec())
        .collect();
    buffer.destroy();
    Ok(data)
}
fn main() -> Result<(), Box<dyn Error>> {
    let _lock = flame_core::context::campaign_lock()?;
    let args: Vec<String> = std::env::args().collect();
    let arg = |key| args.windows(2).find(|p| p[0] == key).map(|p| p[1].clone());
    let id = arg("--recipe").unwrap_or("bois".into());
    let decor = arg("--gltf");
    let frames: u32 = arg("--frames").unwrap_or("600".into()).parse()?;
    if !(1..=600).contains(&frames) {
        return Err("1..600 frames requis".into());
    }
    let out = PathBuf::from(arg("--out").unwrap_or(format!("artifacts/refonte/C42/native/{id}")));
    fs::create_dir_all(&out)?;
    let mut reference = reference();
    let p = reference
        .recipes
        .iter_mut()
        .find(|p| p.id == id)
        .ok_or("Recette inconnue")?;
    let mut props = vec![reference.floor];
    props.append(&mut p.props);
    if let Some(decor) = &decor {
        let (file, scale, position, camera) = match decor.as_str() {
            "piece" => (
                "piece-v2.gltf",
                [0.45; 3],
                [-0.81, -0.054, 0.5625],
                CameraPose {
                    position: [0.65, 1.2, 3.3],
                    target: [-0.45, 0.58, 0.25],
                    fov: 48.,
                },
            ),
            "bougie" => (
                "bougie-v1.gltf",
                [0.11, 0.088, 0.11],
                [0.; 3],
                CameraPose {
                    position: [0.21, 0.14, 0.3],
                    target: [0., 0.055, 0.],
                    fov: 38.,
                },
            ),
            _ => return Err("Décor inconnu".into()),
        };
        let mut world = IDENTITY;
        for i in 0..3 {
            world[i][i] = scale[i];
            world[3][i] = position[i];
        }
        props.extend(load_gltf(
            PathBuf::from("public/scene-library").join(file),
            world,
        )?);
        p.camera = camera;
    }
    let camera = SceneCamera::perspective(
        p.camera,
        1280. / 900.,
        p.world_height / 200.,
        p.world_height * 60.,
        0.,
    )?;
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::PRIMARY,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default()))?;
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("C42 shared scene device"),
        required_features: wgpu::Features::TIMESTAMP_QUERY,
        ..Default::default()
    }))?;
    let mut scene = ScenePass::new(&device, &queue, 1280, 900)?;
    scene.set_props(&props)?;
    let mut fire = cpu::FireLight::default();
    fire.update(&p.brushes, p.world_height, p.light_gain, 8.)?;
    scene.update(camera, p.light_direction, fire)?;
    let queries = device.create_query_set(&wgpu::QuerySetDescriptor {
        label: Some("C42 scene campaign"),
        ty: wgpu::QueryType::Timestamp,
        count: frames * 2,
    });
    for f in 0..120 + frames {
        fire.update(
            &p.brushes,
            p.world_height,
            p.light_gain,
            8. + f64::from(f) / 60.,
        )?;
        scene.update(camera, p.light_direction, fire)?;
        let mut encoder = device.create_command_encoder(&Default::default());
        scene.encode(
            &mut encoder,
            if f < 120 {
                None
            } else {
                Some(wgpu::RenderPassTimestampWrites {
                    query_set: &queries,
                    beginning_of_pass_write_index: Some((f - 120) * 2),
                    end_of_pass_write_index: Some((f - 120) * 2 + 1),
                })
            },
        )?;
        queue.submit([encoder.finish()]);
        wait(&device)?; // one frame in flight, no field reads
    }
    let size = u64::from(frames * 2) * 8;
    let resolve = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("C42 timestamp resolve"),
        size,
        usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("C42 timestamp read after window"),
        size,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.resolve_query_set(&queries, 0..frames * 2, &resolve, 0);
    encoder.copy_buffer_to_buffer(&resolve, 0, &readback, 0, size);
    queue.submit([encoder.finish()]);
    let bytes = read(&device, &readback)?;
    let ticks: Vec<_> = bytes
        .as_chunks::<8>()
        .0
        .iter()
        .map(|v| u64::from_le_bytes(*v))
        .collect();
    let mut rows = vec![];
    for t in ticks.as_chunks::<2>().0 {
        if t[0] == 0 || t[1] < t[0] {
            return Err("Timestamp invalide".into());
        }
        rows.push((t[1] - t[0]) as f64 * f64::from(queue.get_timestamp_period()) / 1e6);
    }
    let mut sorted = rows.clone();
    sorted.sort_by(f64::total_cmp);
    let report = json!({"schema":1,"recipe":id,"decor":decor,"adapter":format!("{:?}",adapter.get_info()),"wgpu":"30.0.2","resolution":[1280,900],"warmup":120,"frames":frames,"singleInFlight":true,"medianMs":sorted[sorted.len()/2],"p95Ms":sorted[(sorted.len() as f64*0.95).ceil() as usize-1],"rowsMs":rows,"ticks":ticks.iter().map(ToString::to_string).collect::<Vec<_>>(),"timestampPeriodNs":queue.get_timestamp_period(),"meshCount":scene.mesh_count(),"readback":"after campaign only","timeImage":8});
    fs::write(
        out.join("measurements.json"),
        serde_json::to_string_pretty(&report)?,
    )?;
    fire.update(&p.brushes, p.world_height, p.light_gain, 8.)?;
    scene.update(camera, p.light_direction, fire)?;
    let output = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("C42 ACES control"),
        size: wgpu::Extent3d {
            width: 1280,
            height: 900,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("C42 ACES"),
        source: wgpu::ShaderSource::Wgsl(DISPLAY_SHADER.into()),
    });
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("C42 control only"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &module,
            entry_point: Some("fullscreen"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        fragment: Some(wgpu::FragmentState {
            module: &module,
            entry_point: Some("display"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::TextureFormat::Rgba8Unorm.into())],
        }),
        multiview_mask: None,
        cache: None,
    });
    let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("C42 scene display"),
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(scene.color_view()),
        }],
    });
    let view = output.create_view(&Default::default());
    let mut encoder = device.create_command_encoder(&Default::default());
    scene.encode(&mut encoder, None)?;
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("C42 display"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.draw(0..3, 0..1);
    }
    queue.submit([encoder.finish()]);
    let rgba = copy(&device, &queue, &output, 4)?;
    let mut png = png::Encoder::new(fs::File::create(out.join("scene.png"))?, 1280, 900);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.write_header()?.write_image_data(&rgba)?;
    fs::write(
        out.join("scene.rgba16f"),
        copy(&device, &queue, scene.color_texture(), 8)?,
    )?;
    fs::write(
        out.join("scene.depth32f"),
        copy(&device, &queue, scene.depth_texture(), 4)?,
    )?;
    println!(
        "{} {:?}: {} meshes, median {} ms, p95 {} ms",
        id,
        decor,
        scene.mesh_count(),
        report["medianMs"],
        report["p95Ms"]
    );
    scene.dispose();
    scene.dispose();
    Ok(())
}
