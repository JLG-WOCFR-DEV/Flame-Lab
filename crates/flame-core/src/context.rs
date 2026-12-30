//! Single-device requirements and explicit campaign timestamps.
pub const SECTIONS: [&str; 19] = [
    "simulation",
    "occupancy-reduce",
    "occupancy-dilate",
    "light-volume",
    "raymarch",
    "temporal",
    "bloom-high-pass",
    "bloom-h0",
    "bloom-v0",
    "bloom-h1",
    "bloom-v1",
    "bloom-h2",
    "bloom-v2",
    "bloom-h3",
    "bloom-v3",
    "bloom-h4",
    "bloom-v4",
    "bloom-composite",
    "composite",
];
pub const QUERIES_PER_FRAME: u32 = (SECTIONS.len() * 2) as u32;

/// Negotiated surface format, color space and display headroom for HDR/EDR presentation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HdrSurfaceConfig {
    pub format: wgpu::TextureFormat,
    pub color_space: wgpu::SurfaceColorSpace,
    pub headroom: f32,
    pub hdr_active: bool,
}

/// Default web headroom assumed when the browser reports `(dynamic-range: high)` without
/// exposing exact screen nits.
pub const WEB_HDR_DEFAULT_HEADROOM: f32 = 2.0;

/// Whether the display can present HDR, and the headroom usable right now.
///
/// macOS keeps the current EDR headroom at 1.0 until some layer requests EDR, so capability
/// comes from the potential headroom; the current one must then be polled while presenting.
pub fn display_headroom(info: &wgpu::DisplayHdrInfo) -> (bool, f32) {
    let current = match info.tone_map_headroom() {
        Some(h) if h.is_finite() => h.clamp(1.0, 8.0),
        _ if info.coarse.and_then(|c| c.high_dynamic_range) == Some(true) => {
            WEB_HDR_DEFAULT_HEADROOM
        }
        _ => 1.0,
    };
    let potential = info.headroom.and_then(|h| h.potential).unwrap_or(1.0);
    (current > 1.01 || potential > 1.01, current)
}

/// Negotiates `Rgba16Float` + `ExtendedSrgb` when the surface and display support HDR/EDR,
/// falling back cleanly to `fallback_sdr` + `SurfaceColorSpace::Auto` on SDR screens.
pub fn negotiate_hdr_surface(
    surface: &wgpu::Surface<'_>,
    adapter: &wgpu::Adapter,
    fallback_sdr: wgpu::TextureFormat,
) -> HdrSurfaceConfig {
    let caps = surface.get_capabilities(adapter);
    let sdr_format = caps
        .formats
        .iter()
        .copied()
        .find(|f| *f == fallback_sdr)
        .or_else(|| caps.formats.first().copied())
        .unwrap_or(fallback_sdr);

    let supports_ext_hdr = caps.formats.contains(&wgpu::TextureFormat::Rgba16Float)
        && caps
            .color_spaces(wgpu::TextureFormat::Rgba16Float)
            .contains(wgpu::SurfaceColorSpaces::EXTENDED_SRGB);

    let (capable, headroom) = display_headroom(&surface.display_hdr_info(adapter));

    if supports_ext_hdr && capable {
        HdrSurfaceConfig {
            format: wgpu::TextureFormat::Rgba16Float,
            color_space: wgpu::SurfaceColorSpace::ExtendedSrgb,
            headroom,
            hdr_active: true,
        }
    } else {
        HdrSurfaceConfig {
            format: sdr_format,
            color_space: wgpu::SurfaceColorSpace::Auto,
            headroom: 1.0,
            hdr_active: false,
        }
    }
}
pub const TIMESTAMP_STRIDE: u32 = 64; // 512 bytes, resolve offsets aligned to 256.
pub const FRAMES_PER_QUERY_SET: u32 = 100;
pub const MAX_FRAMES: u32 = 600;
pub async fn request_device(
    adapter: &wgpu::Adapter,
) -> Result<(wgpu::Device, wgpu::Queue), String> {
    let required = wgpu::Features::FLOAT32_FILTERABLE;
    if !adapter.features().contains(required) {
        return Err("float32-filterable is required".into());
    }
    adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("Flame S1 single device"),
            required_features: required | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY),
            required_limits: wgpu::Limits::default(),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())
}

/// Timestamp reads are explicitly requested after a campaign, never by frame().
#[derive(Clone)]
pub struct Timestamps {
    pub queries: Vec<wgpu::QuerySet>,
    pub query_resolve: wgpu::Buffer,
    pub query_read: wgpu::Buffer,
}
impl Timestamps {
    pub fn new(device: &wgpu::Device) -> Self {
        let queries = (0..if device.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            MAX_FRAMES.div_ceil(FRAMES_PER_QUERY_SET)
        } else {
            0
        })
            .map(|_| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("explicit S1 campaign"),
                    ty: wgpu::QueryType::Timestamp,
                    count: FRAMES_PER_QUERY_SET * QUERIES_PER_FRAME,
                })
            })
            .collect();
        let qb = |name, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(name),
                size: u64::from(MAX_FRAMES * TIMESTAMP_STRIDE) * 8,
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
    fn query(&self, q: u32) -> (&wgpu::QuerySet, u32) {
        let frame = q / QUERIES_PER_FRAME;
        (
            &self.queries[(frame / FRAMES_PER_QUERY_SET) as usize],
            (frame % FRAMES_PER_QUERY_SET) * QUERIES_PER_FRAME + q % QUERIES_PER_FRAME,
        )
    }
    pub fn compute_writes(&self, q: u32) -> wgpu::ComputePassTimestampWrites<'_> {
        let (query_set, index) = self.query(q);
        wgpu::ComputePassTimestampWrites {
            query_set,
            beginning_of_pass_write_index: Some(index),
            end_of_pass_write_index: Some(index + 1),
        }
    }
    pub fn render_writes(&self, q: u32) -> wgpu::RenderPassTimestampWrites<'_> {
        let (query_set, index) = self.query(q);
        wgpu::RenderPassTimestampWrites {
            query_set,
            beginning_of_pass_write_index: Some(index),
            end_of_pass_write_index: Some(index + 1),
        }
    }
    pub fn resolve(&self, device: &wgpu::Device, queue: &wgpu::Queue, frames: u32) {
        assert!((1..=MAX_FRAMES).contains(&frames));
        let count = frames * TIMESTAMP_STRIDE;
        let mut encoder = device.create_command_encoder(&Default::default());
        for f in 0..frames {
            encoder.resolve_query_set(
                &self.queries[(f / FRAMES_PER_QUERY_SET) as usize],
                (f % FRAMES_PER_QUERY_SET) * QUERIES_PER_FRAME
                    ..(f % FRAMES_PER_QUERY_SET) * QUERIES_PER_FRAME + QUERIES_PER_FRAME,
                &self.query_resolve,
                u64::from(f * TIMESTAMP_STRIDE) * 8,
            );
        }
        encoder.copy_buffer_to_buffer(
            &self.query_resolve,
            0,
            &self.query_read,
            0,
            u64::from(count) * 8,
        );
        submit_gpu_readback!(queue, encoder);
    }
    pub fn rows(&self, queue: &wgpu::Queue, bytes: &[u8]) -> Vec<[f64; SECTIONS.len()]> {
        let ticks: Vec<u64> = bytes
            .as_chunks::<8>()
            .0
            .iter()
            .map(|b| u64::from_le_bytes(*b))
            .collect();
        let period = f64::from(queue.get_timestamp_period());
        ticks
            .as_chunks::<{ TIMESTAMP_STRIDE as usize }>()
            .0
            .iter()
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

// GPU-to-CPU requests span both the shell and the core. Count copies into
// staging buffers as well as read maps, including requests that fail or cancel.
#[cfg(not(target_arch = "wasm32"))]
static GPU_READBACK_REQUESTS: std::sync::atomic::AtomicUsize =
    std::sync::atomic::AtomicUsize::new(0);

#[cfg(not(target_arch = "wasm32"))]
pub fn gpu_readback_requests() -> usize {
    GPU_READBACK_REQUESTS.load(std::sync::atomic::Ordering::Relaxed)
}

// Keep the frozen wasm submission inline at its original call site.
macro_rules! submit_gpu_readback {
    ($queue:expr, $encoder:expr) => {{
        #[cfg(not(target_arch = "wasm32"))]
        $crate::context::record_gpu_readback();
        $queue.submit([$encoder.finish()]);
    }};
}
pub(crate) use submit_gpu_readback;

#[cfg(not(target_arch = "wasm32"))]
pub fn record_gpu_readback() {
    GPU_READBACK_REQUESTS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
}

#[cfg(not(target_arch = "wasm32"))]
pub fn map_gpu_readback(
    buffer: wgpu::BufferSlice<'_>,
    callback: impl FnOnce(Result<(), wgpu::BufferAsyncError>) + Send + 'static,
) {
    record_gpu_readback();
    buffer.map_async(wgpu::MapMode::Read, callback);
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

#[cfg(test)]
mod hdr_tests {
    use super::display_headroom;

    fn apple(current: f32, potential: f32) -> wgpu::DisplayHdrInfo {
        wgpu::DisplayHdrInfo {
            headroom: Some(wgpu::DisplayHeadroom {
                current: Some(current),
                potential: Some(potential),
                reference: None,
            }),
            coarse: Some(wgpu::DisplayCoarseRange {
                high_dynamic_range: Some(current > 1.0),
                gamut: None,
            }),
            ..Default::default()
        }
    }

    #[test]
    fn idle_edr_display_is_capable_before_any_edr_content() {
        assert_eq!(display_headroom(&apple(1.0, 16.0)), (true, 1.0));
        assert_eq!(display_headroom(&apple(4.0, 16.0)), (true, 4.0));
        assert_eq!(display_headroom(&apple(1.0, 1.0)), (false, 1.0));
        assert_eq!(display_headroom(&Default::default()), (false, 1.0));
    }
}
