//! Single-device requirements and explicit campaign timestamps.
pub const SECTIONS: [&str; 6] = [
    "simulation",
    "occupancy-reduce",
    "occupancy-dilate",
    "light-volume",
    "raymarch",
    "composite",
];
pub const QUERIES_PER_FRAME: u32 = 12;
pub const MAX_FRAMES: u32 = 600;
pub async fn request_device(
    adapter: &wgpu::Adapter,
) -> Result<(wgpu::Device, wgpu::Queue), String> {
    let required = wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::FLOAT32_FILTERABLE;
    if !adapter.features().contains(required) {
        return Err("timestamp-query and float32-filterable are required by S1".into());
    }
    adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("Flame S1 single device"),
            required_features: required,
            required_limits: wgpu::Limits::default(),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())
}

/// Timestamp reads are explicitly requested after a campaign, never by frame().
pub struct Timestamps {
    pub queries: Vec<wgpu::QuerySet>,
    pub query_resolve: wgpu::Buffer,
    pub query_read: wgpu::Buffer,
}
impl Timestamps {
    pub fn new(device: &wgpu::Device) -> Self {
        let queries = (0..2)
            .map(|_| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("explicit S1 campaign"),
                    ty: wgpu::QueryType::Timestamp,
                    count: 3840,
                })
            })
            .collect();
        let qb = |name, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(name),
                size: u64::from(MAX_FRAMES * 32) * 8,
                usage,
                mapped_at_creation: false,
            })
        };
        let query_resolve = qb(
            "timestamp resolve",
            wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        );
        let query_read = qb(
            "timestamp readback",
            wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        );
        Self {
            queries,
            query_resolve,
            query_read,
        }
    }
    pub fn resolve(&self, device: &wgpu::Device, queue: &wgpu::Queue, frames: u32) {
        assert!((1..=MAX_FRAMES).contains(&frames));
        let count = frames * 32;
        let mut encoder = device.create_command_encoder(&Default::default());
        for f in 0..frames {
            encoder.resolve_query_set(
                &self.queries[(f / 320) as usize],
                (f % 320) * 12..(f % 320) * 12 + 12,
                &self.query_resolve,
                u64::from(f) * 256,
            );
        }
        encoder.copy_buffer_to_buffer(
            &self.query_resolve,
            0,
            &self.query_read,
            0,
            u64::from(count) * 8,
        );
        queue.submit([encoder.finish()]);
    }
    pub fn rows(&self, queue: &wgpu::Queue, bytes: &[u8]) -> Vec<[f64; 6]> {
        let ticks: Vec<u64> = bytes
            .chunks_exact(8)
            .map(|b| u64::from_le_bytes(b.try_into().unwrap()))
            .collect();
        let period = f64::from(queue.get_timestamp_period());
        ticks
            .chunks_exact(32)
            .map(|t| {
                std::array::from_fn(|s| {
                    assert!(
                        t[s * 2] > 0 && t[s * 2 + 1] >= t[s * 2],
                        "invalid GPU timestamp: section {s}, start {}, end {}",
                        t[s * 2],
                        t[s * 2 + 1]
                    );
                    (t[s * 2 + 1] - t[s * 2]) as f64 * period / 1e6
                })
            })
            .collect()
    }
    pub fn dispose(&self) {
        self.query_read.destroy();
        self.query_resolve.destroy();
        for q in &self.queries {
            q.destroy();
        }
    }
}

/// Direct native invocations take the same lock as browser campaigns. The JS
/// runner acquires acquireCampaignLock before building and holds it until exit.
#[cfg(not(target_arch = "wasm32"))]
pub fn campaign_lock() -> Result<Option<std::net::TcpListener>, String> {
    if std::env::var("FLAME_GPU_LOCK_HELD").as_deref() == Ok("1") {
        return Ok(None);
    }
    std::net::TcpListener::bind(("127.0.0.1", 47391))
        .map(Some)
        .map_err(|e| format!("GPU campaign lock unavailable: {e}"))
}
