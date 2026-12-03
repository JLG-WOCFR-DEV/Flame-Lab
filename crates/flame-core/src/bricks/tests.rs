use super::*;
use crate::{
    cpu::bricks::{BrickList, classify},
    grid::Tier,
    recipe::{self, Brush, Shape},
};

struct Domain {
    grid: Grid,
    field: Vec<[f32; 4]>,
    wall: Vec<u8>,
    sources: Vec<Brush>,
    age: Vec<u32>,
}

impl Domain {
    fn new(dims: [u32; 3]) -> Self {
        let grid = Grid::with_dims(Tier::S, f64::from(dims[1]), dims).unwrap();
        Self {
            field: vec![[0.; 4]; grid.cell_count],
            wall: vec![0; grid.cell_count],
            sources: Vec::new(),
            age: vec![0; dims.map(|d| d.div_ceil(8) as usize).iter().product()],
            grid,
        }
    }
    fn source(&mut self, cell: [f64; 3]) {
        let mut b = recipe::get("torche").unwrap().brushes.remove(0);
        b.shape = Shape::Sphere;
        b.a = std::array::from_fn(|i| self.grid.origin()[i] + cell[i]);
        b.enabled = true;
        b.radius = 0.1;
        b.softness = 0.1;
        self.sources.push(b);
    }
    fn build(&mut self, capacity: usize) -> BrickList {
        classify(
            &self.grid,
            &self.field,
            &self.wall,
            &self.sources,
            &mut self.age,
            capacity,
        )
    }
}

#[test]
fn source_in_empty_domain_and_release() {
    let mut domain = Domain::new([65, 8, 8]);
    assert!(domain.build(9).ids.is_empty());
    domain.source([28., 4., 4.]);
    assert_eq!(domain.build(9).ids, [2, 3, 4]);
    domain.sources[0].enabled = false;
    for _ in 0..2 {
        assert_eq!(domain.build(9).ids, [2, 3, 4]);
    }
    assert!(domain.build(9).ids.is_empty());
}

#[test]
fn crossing_front_keeps_previous_halo() {
    let mut domain = Domain::new([65, 8, 8]);
    domain.field[23][2] = THRESHOLD;
    assert!(domain.build(9).ids.is_empty());
    domain.field[23][2] = 1.;
    assert_eq!(domain.build(9).ids, [1, 2, 3]);
    domain.field[23][2] = 0.;
    domain.field[24][2] = 1.;
    assert_eq!(domain.build(9).ids, [1, 2, 3, 4]);
    domain.build(9);
    assert_eq!(domain.build(9).ids, [2, 3, 4]);
}

#[test]
fn thin_wall_and_diagonal_neighbours() {
    let mut domain = Domain::new([41, 40, 40]);
    // A one-cell-thick wall in the central brick, including both faces.
    for z in 16..24 {
        for y in 16..24 {
            domain.wall[23 + 41 * (y + 40 * z)] = 1;
        }
    }
    let list = domain.build(150);
    assert_eq!(list.total, 27);
    for z in 1..=3 {
        for y in 1..=3 {
            for x in 1..=3 {
                assert!(list.ids.contains(&(x + 6 * (y + 5 * z))));
            }
        }
    }
}

#[test]
fn nearly_full_list_saturates_and_recovers() {
    let mut domain = Domain::new([65, 8, 8]);
    domain.field.fill([1.; 4]);
    domain.field[0] = [0.; 4];
    let full = domain.build(9);
    assert_eq!(full.ids, (0..9).collect::<Vec<_>>());
    assert!(!full.dense);
    let limited = domain.build(8);
    assert_eq!(
        (limited.total, limited.ids.len(), limited.dense),
        (9, 8, true)
    );
    domain.field.fill([0.; 4]);
    for _ in 0..HOLD {
        domain.build(8);
    }
    assert!(!domain.build(8).dense);
    domain.field[64][0] = 1.;
    assert_eq!(domain.build(8).ids, [7, 8]);
}

#[test]
#[ignore = "Metal hors écran, verrou TCP 47391"]
fn gpu_list_matches_cpu() {
    use wgpu::util::DeviceExt;
    let _lock = crate::context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(crate::context::request_device(&adapter)).unwrap();
    let mut domain = Domain::new([65, 17, 17]);
    let texture = |label, format| {
        Field::new(
            &device,
            label,
            domain.grid.dims,
            format,
            wgpu::TextureDimension::D3,
            false,
        )
    };
    let scalars = texture("brick test scalars", wgpu::TextureFormat::Rgba16Float);
    let solids = texture("brick test solids", wgpu::TextureFormat::R8Unorm);
    let config = recipe::get("torche").unwrap();
    let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("brick test sources"),
        contents: bytemuck::cast_slice(&recipe::uniforms(&config, &domain.grid)),
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
    });
    let capacity = 40;
    let bricks =
        Bricks::with_capacity(&device, &domain.grid, &scalars, &solids, &uniform, capacity);
    let snapshot = |b: &wgpu::Buffer| {
        let read = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: b.size(),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(b, 0, &read, 0, b.size());
        queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        read.slice(..)
            .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        rx.recv().unwrap().unwrap();
        let data =
            bytemuck::cast_slice::<u8, u32>(&read.slice(..).get_mapped_range().unwrap()).to_vec();
        read.unmap();
        data
    };
    domain.source([28., 4., 4.]);
    for frame in 0..12 {
        match frame {
            1 => {
                domain.sources.clear();
                domain.field[23][2] = 1.;
            }
            2 => {
                domain.field[23][2] = 0.;
                domain.field[24][2] = 1.;
            }
            3 => {
                domain.field.fill([0.; 4]);
                for wall in domain.wall[32..].iter_mut().step_by(65) {
                    *wall = 1;
                }
            }
            4 => {
                domain.wall.fill(0);
                domain.field.fill([1.; 4]);
                domain.field[0] = [0.; 4];
            }
            5 => domain.field.fill([0.; 4]),
            8 => {
                domain.field[64][3] = 1.;
            }
            9 => {
                domain.age.fill(0);
                domain.field.fill([0.; 4]);
                let mut encoder = device.create_command_encoder(&Default::default());
                bricks.reset(&mut encoder);
                queue.submit([encoder.finish()]);
            }
            _ => {}
        }
        let bytes: Vec<u16> = domain
            .field
            .iter()
            .flatten()
            .map(|x| half::f16::from_f32(*x).to_bits())
            .collect();
        scalars.upload(&queue, bytemuck::cast_slice(&bytes), 8);
        solids.upload(&queue, &domain.wall, 1);
        let packed = crate::cpu::brushes::pack(&domain.sources, crate::sim::SIMULATION_DT).unwrap();
        queue.write_buffer(&uniform, 22 * 16, bytemuck::cast_slice(&packed));
        let expected = domain.build(capacity as usize);
        let mut encoder = device.create_command_encoder(&Default::default());
        bricks.encode(&mut encoder);
        queue.submit([encoder.finish()]);
        let list = snapshot(&bricks.list);
        assert_eq!(
            &list[..2],
            &[expected.total as u32, u32::from(expected.dense)],
            "header {frame}"
        );
        assert_eq!(snapshot(&bricks.lifetime), domain.age, "membership {frame}");
        let mut ids = list[2..2 + expected.ids.len()].to_vec();
        ids.sort_unstable();
        assert!(ids.windows(2).all(|pair| pair[0] < pair[1]));
        if expected.dense {
            assert!(ids.iter().all(|id| domain.age[*id as usize] > 0));
        } else {
            assert_eq!(ids, expected.ids, "list {frame}");
        }
        if frame == 4 {
            assert!(expected.dense);
        }
        if frame >= 9 {
            assert!(expected.ids.is_empty());
        }
    }
    let recipe = recipe::native("torche").unwrap();
    let grid = recipe.grid(Tier::S);
    let enabled = std::env::var("FLAME_NATIVE_BRICKS").as_deref() == Ok("on");
    for native in [false, true] {
        let create = if native {
            crate::sim::VolumetricCore::with_native_grid
        } else {
            crate::sim::VolumetricCore::with_grid
        };
        let mut core = create(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe.clone(),
            grid.clone(),
        )
        .unwrap();
        core.resize(32, 32).unwrap();
        core.reset();
        core.frame(None, false, true, None);
        assert_eq!(core.active_bricks().is_some(), native && enabled);
        if native && enabled {
            let list = snapshot(&core.active_bricks().unwrap().list);
            assert!(
                list[0] > 0 && list[1] == 0,
                "source in an empty native frame"
            );
            core.reset();
            assert_eq!(snapshot(&core.active_bricks().unwrap().list)[..2], [0, 0]);
        }
        core.dispose();
        core.dispose();
        assert!(core.active_bricks().is_none());
    }
}
