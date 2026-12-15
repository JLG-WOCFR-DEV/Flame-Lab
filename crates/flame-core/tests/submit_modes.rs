//! C56 submission boundaries: composed images identical bit for bit in every mode; under 47391.
use flame_core::{
    context::*,
    grid::Tier,
    scene::reference,
    sim::{Core, SubmitMode},
};

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("Adapter: {:?}", adapter.get_info());
    pollster::block_on(request_device(&adapter)).unwrap()
}
fn buffer_read(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |v| tx.send(v).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let bytes = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    bytes
}
/// Bois M with its logs and floor; `studio` mirrors the browser engine (step(), then a
/// frame without a step), otherwise frame() steps itself as on the native bench.
fn images(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    mode: SubmitMode,
    studio: bool,
) -> Vec<Vec<u8>> {
    let mut core = Core::for_recipe(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        "bois",
        Tier::M,
    )
    .unwrap();
    let reference = reference();
    let mut props = vec![reference.floor];
    props.extend(
        reference
            .recipes
            .into_iter()
            .find(|r| r.id == "bois")
            .unwrap()
            .props,
    );
    core.set_props(&props).unwrap();
    core.reset();
    core.volumetric_mut().unwrap().submit_mode = mode;
    let mut out = Vec::new();
    for f in 0..240 {
        if studio {
            core.step();
            core.frame(None, false, false, None);
        } else {
            core.frame(None, true, false, None);
        }
        if f % 60 == 59 {
            out.push(buffer_read(device, &core.copy_image()));
        }
    }
    out
}
#[test]
#[ignore = "C56 GPU submission modes, under 47391"]
fn submission_modes_render_identical_images() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    for studio in [true, false] {
        let base = images(&device, &queue, SubmitMode::Base, studio);
        let last = base.last().unwrap();
        assert!(
            last.as_chunks::<4>().0.iter().any(|p| p[0] > 64),
            "the Bois fire must be lit"
        );
        for mode in [SubmitMode::Uniform, SubmitMode::Split] {
            let images = images(&device, &queue, mode, studio);
            for (index, (a, b)) in base.iter().zip(&images).enumerate() {
                assert!(
                    a == b,
                    "{mode:?} studio={studio} image {index} differs from Base"
                );
            }
            println!(
                "{mode:?} studio={studio}: {} images identical to Base",
                images.len()
            );
        }
    }
    assert_eq!(SubmitMode::parse("split"), Ok(SubmitMode::Split));
    assert!(SubmitMode::parse("other").is_err());
}
