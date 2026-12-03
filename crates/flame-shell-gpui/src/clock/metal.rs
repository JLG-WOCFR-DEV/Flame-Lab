use super::*;
use flame_core::{
    context,
    field::Field,
    recipe,
    session::{Command, TimedCommand, Timeline},
    sim::Core,
};

// The qualification reads the two fields once, after the last step. The studio
// transport owns no GPU resources and never maps a field.
fn bytes(core: &Core, field: &Field) -> Vec<u8> {
    let copy = field.copy_to_buffer(&core.device, &core.queue, 8);
    let slice = copy.buffer.slice(..);
    let (done, ready) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |result| {
        done.send(result).unwrap()
    });
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    ready.recv().unwrap().unwrap();
    let data = copy.unpad(&slice.get_mapped_range().unwrap());
    copy.buffer.unmap();
    data
}

#[test]
#[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
fn fixed_ticks_reproduce_c37_fields_and_detect_a_late_command() {
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let run = |speed, date| {
        let recipe = recipe::native("bois").unwrap();
        let grid = recipe.grid(Tier::S);
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            crate::native::FORMAT,
            recipe,
            grid,
        )
        .unwrap();
        let timeline = Timeline::new(vec![TimedCommand {
            frame: date,
            command: Command::PlaybackWind {
                wind: Some([0.7, 0.02, -0.5]),
            },
        }]);
        let mut clock = Clock::default();
        clock.set_speed(speed, Tier::S);
        let mut frames = 0;
        while core.simulation_step() < 24 {
            for _ in 0..clock.advance(SIMULATION_DT) {
                for timed in timeline.at(core.simulation_step()) {
                    core.apply_commands(std::slice::from_ref(&timed.command))
                        .unwrap();
                }
                core.step();
            }
            frames += 1;
            assert!(frames <= 1200);
        }
        let fields = [bytes(&core, &core.velocity), bytes(&core, &core.scalars)];
        core.dispose();
        core.dispose();
        (frames, fields)
    };
    let (frames, reference) = run(1., 9);
    assert_eq!(frames, 24);
    for (rate, expected_frames) in [(0.02, 1200), (1., 24), (4., 6)] {
        let (frames, fields) = run(rate, 9);
        assert_eq!(frames, expected_frames);
        for (field, expected) in fields.iter().zip(&reference) {
            assert!(field == expected, "Bois S {rate}×");
        }
        eprintln!(
            "Bois S {rate}×: {frames} frames, 24 ticks, identical velocity/scalars ({}/{} bytes)",
            fields[0].len(),
            fields[1].len()
        );
    }
    let (_, shifted) = run(4., 10);
    for (field, expected) in shifted.iter().zip(reference) {
        assert!(
            field != &expected,
            "une commande retardée doit modifier le champ"
        );
    }
}
