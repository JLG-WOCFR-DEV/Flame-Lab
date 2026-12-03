//! C130/C131 measurement protocol for the native arm. Enabled only when
//! C131_REPORT names an output file. Phases: warm-up after the first frame
//! that carries a simulation step, a cadence window on the production path
//! (no timestamp query, no readback), then a separate GPU trace window whose
//! timestamps are resolved and read once, after the last traced frame.
use flame_core::{
    context::{MAX_FRAMES, SECTIONS, TIMESTAMP_STRIDE},
    sim::{Core, MAX_SUBSTEPS, SIMULATION_DT},
};
use serde_json::{Value, json};
use std::{path::PathBuf, time::SystemTime};
use web_time::Instant;

pub fn epoch_ms() -> f64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.)
        .unwrap_or(0.)
}

/// Mirror of `Core::advance` (itself the FlameCore.ts clock): fixed 1/60 s
/// steps, at most two per frame, intervals clamped to 0.1 s, debt above
/// 0.25 s abandoned. Kept here so that each step can carry trace timestamps.
#[derive(Default, Clone, Copy)]
pub struct Clock {
    accumulator: f64,
    dropped: f64,
}
impl Clock {
    pub fn advance(&mut self, seconds: f64) -> u32 {
        if !seconds.is_finite() || seconds < 0. {
            return 0;
        }
        if seconds > 0.25 {
            self.dropped += seconds + self.accumulator;
            self.accumulator = 0.;
            return 0;
        }
        let used = seconds.min(0.1);
        self.dropped += seconds - used;
        self.accumulator += used;
        let mut steps = 0;
        while self.accumulator >= SIMULATION_DT && steps < MAX_SUBSTEPS {
            self.accumulator -= SIMULATION_DT;
            steps += 1;
        }
        if self.accumulator >= SIMULATION_DT {
            let kept = self.accumulator % SIMULATION_DT;
            self.dropped += self.accumulator - kept;
            self.accumulator = kept;
        }
        steps
    }
    /// Wall seconds the clock discarded (clamps, abandoned debt, excess substeps).
    pub fn dropped(&self) -> f64 {
        self.dropped
    }
}

fn process_cpu_ms() -> f64 {
    // SAFETY: getrusage writes into the zeroed struct we own.
    unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();
        if libc::getrusage(libc::RUSAGE_SELF, &mut usage) != 0 {
            return f64::NAN;
        }
        let t = |v: libc::timeval| v.tv_sec as f64 * 1000. + v.tv_usec as f64 / 1000.;
        t(usage.ru_utime) + t(usage.ru_stime)
    }
}
fn max_rss_bytes() -> f64 {
    // SAFETY: as above. macOS reports ru_maxrss in bytes.
    unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();
        libc::getrusage(libc::RUSAGE_SELF, &mut usage);
        usage.ru_maxrss as f64
    }
}

/// Nearest-rank percentiles (C39 convention); the median averages the two
/// central values for an even count.
pub fn stats(values: &[f64]) -> Value {
    if values.is_empty() {
        return json!({"samples": 0});
    }
    let mut v = values.to_vec();
    v.sort_by(f64::total_cmp);
    let n = v.len();
    let rank = |p: f64| v[((n as f64 * p).ceil() as usize).clamp(1, n) - 1];
    let median = if n % 2 == 0 {
        (v[n / 2 - 1] + v[n / 2]) / 2.
    } else {
        v[n / 2]
    };
    json!({"samples": n, "median": median, "p95": rank(0.95), "p99": rank(0.99),
        "min": v[0], "max": v[n - 1], "mean": v.iter().sum::<f64>() / n as f64})
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Off,
    WaitFire,
    Warmup(Instant),
    Cadence(Instant),
    Trace,
    Done,
}

pub struct Bench {
    output: Option<PathBuf>,
    warmup: f64,
    seconds: f64,
    pub trace_frames: u32,
    phase: Phase,
    marks: serde_json::Map<String, Value>,
    intervals: Vec<f64>,
    cpu: Vec<f64>,
    acquire: Vec<f64>,
    steps: u64,
    step_histogram: [u64; 3],
    app_active_frames: u64,
    pub input_events: u64,
    dropped_start: f64,
    dropped_end: f64,
    cpu_start: f64,
    cpu_end: f64,
    window_start: Option<Instant>,
    window_end: Option<Instant>,
    trace_intervals: Vec<f64>,
    trace_steps: u64,
    rss_end: f64,
    blocked: Option<String>,
}
impl Bench {
    pub fn from_env() -> Self {
        let num = |key: &str, default: f64| {
            std::env::var(key)
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
                .filter(|v| v.is_finite() && *v >= 0.)
                .unwrap_or(default)
        };
        let output = std::env::var_os("C131_REPORT").map(PathBuf::from);
        let mut marks = serde_json::Map::new();
        if let Some(launch) = std::env::var("C131_LAUNCH_EPOCH_MS")
            .ok()
            .and_then(|v| v.parse::<f64>().ok())
        {
            marks.insert("launch_epoch_ms".into(), json!(launch));
        }
        Self {
            phase: if output.is_some() {
                Phase::WaitFire
            } else {
                Phase::Off
            },
            output,
            warmup: num("C131_WARMUP", 10.),
            seconds: num("C131_SECONDS", 60.),
            trace_frames: (num("C131_TRACE_FRAMES", 600.) as u32).clamp(1, MAX_FRAMES),
            marks,
            intervals: Vec::with_capacity(8192),
            cpu: Vec::with_capacity(8192),
            acquire: Vec::with_capacity(8192),
            steps: 0,
            step_histogram: [0; 3],
            app_active_frames: 0,
            input_events: 0,
            dropped_start: 0.,
            dropped_end: 0.,
            cpu_start: 0.,
            cpu_end: 0.,
            window_start: None,
            window_end: None,
            trace_intervals: Vec::with_capacity(MAX_FRAMES as usize),
            trace_steps: 0,
            rss_end: 0.,
            blocked: None,
        }
    }
    pub fn enabled(&self) -> bool {
        self.phase != Phase::Off
    }
    pub fn mark(&mut self, name: &str) {
        self.mark_at(name, epoch_ms());
    }
    pub fn mark_at(&mut self, name: &str, epoch: f64) {
        self.marks.insert(format!("{name}_epoch_ms"), json!(epoch));
    }
    pub fn first_fire(&mut self) {
        self.mark("first_step_frame");
        if self.phase == Phase::WaitFire {
            self.phase = Phase::Warmup(Instant::now());
        }
    }
    pub fn tracing(&self) -> bool {
        self.phase == Phase::Trace
    }
    pub fn due(&self) -> bool {
        self.phase == Phase::Done && self.output.is_some()
    }
    pub fn input(&mut self) {
        if matches!(self.phase, Phase::Cadence(_) | Phase::Trace) {
            self.input_events += 1;
        }
    }
    #[allow(clippy::too_many_arguments)]
    pub fn frame(
        &mut self,
        entry: Instant,
        interval: Option<f64>,
        steps: u32,
        cpu_ms: f64,
        acquire_ms: f64,
        app_active: bool,
        dropped: f64,
    ) {
        match self.phase {
            Phase::Warmup(start) if (entry - start).as_secs_f64() >= self.warmup => {
                // This frame opens the window; its own steps pay the interval
                // that precedes the window, so they are not counted.
                self.phase = Phase::Cadence(entry);
                self.window_start = Some(entry);
                self.dropped_start = dropped;
                self.cpu_start = process_cpu_ms();
            }
            Phase::Cadence(start) => {
                if let Some(i) = interval {
                    self.intervals.push(i * 1000.);
                }
                self.cpu.push(cpu_ms);
                self.acquire.push(acquire_ms);
                self.steps += u64::from(steps);
                self.step_histogram[steps.min(2) as usize] += 1;
                if app_active {
                    self.app_active_frames += 1;
                }
                if (entry - start).as_secs_f64() >= self.seconds {
                    self.window_end = Some(entry);
                    self.dropped_end = dropped;
                    self.cpu_end = process_cpu_ms();
                    self.rss_end = max_rss_bytes();
                    self.phase = Phase::Trace;
                }
            }
            Phase::Trace => {
                if let Some(i) = interval {
                    self.trace_intervals.push(i * 1000.);
                }
                self.trace_steps += u64::from(steps);
            }
            _ => {}
        }
    }
    pub fn block(&mut self, reason: String) {
        self.blocked = Some(reason);
        self.phase = Phase::Done;
    }
    pub fn trace_complete(&mut self) {
        if self.phase == Phase::Trace {
            self.phase = Phase::Done;
        }
    }
    pub fn write(&mut self, trace: Option<Result<Value, String>>, info: Value) {
        let Some(path) = self.output.take() else {
            return;
        };
        let wall = match (self.window_start, self.window_end) {
            (Some(a), Some(b)) => (b - a).as_secs_f64(),
            _ => 0.,
        };
        let frames = self.intervals.len();
        let expected_steps = wall / SIMULATION_DT;
        let over = |limit: f64| self.intervals.iter().filter(|v| **v > limit).count();
        let process_cpu = self.cpu_end - self.cpu_start;
        let (trace, trace_error) = match trace {
            Some(Ok(v)) => (v, Value::Null),
            Some(Err(e)) => (Value::Null, json!(e)),
            None => (Value::Null, json!("no trace window")),
        };
        let report = json!({
            "schema": 1, "kind": "C131-native-gpui", "arm": "native", "blocked": self.blocked,
            "protocol": {"warmup_seconds": self.warmup, "cadence_seconds": self.seconds,
                "trace_frames": self.trace_frames, "clock": "fixed 1/60 s, max 2 substeps, clamp 0.1 s, drop > 0.25 s",
                "cadence_window": "production path: no timestamp query, no readback",
                "trace_window": "separate, after the cadence window; resolved and read once at the end"},
            "cadence": {
                "wall_seconds": wall, "frames": frames,
                "fps": if wall > 0. { frames as f64 / wall } else { 0. },
                "interval_ms": stats(&self.intervals),
                "frames_over_33_3_ms": over(1000. / 30.), "frames_over_20_ms": over(20.),
                "frames_over_25_ms": over(25.),
                "cpu_viewport_ms": stats(&self.cpu),
                "cpu_viewport_note": "steps + core.frame encode/submit + present, without drawable acquisition",
                "drawable_acquire_ms": stats(&self.acquire),
                "process_cpu_ms_per_frame": if frames > 0 { process_cpu / frames as f64 } else { 0. },
                "process_cpu_cores": if wall > 0. { process_cpu / 1000. / wall } else { 0. },
                "simulation": {"steps": self.steps, "expected_steps": expected_steps,
                    "ratio": if expected_steps > 0. { self.steps as f64 / expected_steps } else { 0. },
                    "debt_seconds": (expected_steps - self.steps as f64) * SIMULATION_DT,
                    "clock_dropped_seconds": self.dropped_end - self.dropped_start,
                    "frames_by_steps": self.step_histogram},
                "app_active_frames": self.app_active_frames,
                "input_events": self.input_events,
                "max_rss_bytes": self.rss_end,
            },
            "startup": self.marks,
            "trace": trace, "trace_error": trace_error,
            "trace_window_interval_ms": stats(&self.trace_intervals),
            "trace_window_steps": self.trace_steps,
            "raw_interval_ms": self.intervals,
            "info": info,
        });
        std::fs::write(&path, serde_json::to_vec_pretty(&report).unwrap())
            .expect("write C131 report");
        println!(
            "C131_REPORT {}",
            json!({"fps": report["cadence"]["fps"], "interval": report["cadence"]["interval_ms"],
                "gpu": report["trace"]["union_ms"], "sim": report["cadence"]["simulation"]["ratio"]})
        );
    }
}

#[derive(Default, Clone, Copy)]
struct TraceFrame {
    steps: u32,
    rendered: bool,
    temporal: bool,
    occupancy: bool,
    scene: bool,
}
/// Native port of the wasm façade trace (crates/flame-wasm/src/engine.rs):
/// the core's volume timestamps, plus the scene pass and up to two steps.
pub struct Trace {
    queries: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    read: wgpu::Buffer,
    active: Option<u32>,
    frames: Vec<TraceFrame>,
    limit: u32,
}
impl Trace {
    pub fn new(device: &wgpu::Device) -> Self {
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("C131 explicit trace"),
                size: u64::from(MAX_FRAMES * 6 * 8),
                usage,
                mapped_at_creation: false,
            })
        };
        let limit = std::env::var("C131_TRACE_FRAMES")
            .ok()
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(MAX_FRAMES)
            .clamp(1, MAX_FRAMES);
        Self {
            queries: device.create_query_set(&wgpu::QuerySetDescriptor {
                label: Some("C131 scene and two substeps"),
                ty: wgpu::QueryType::Timestamp,
                count: MAX_FRAMES * 6,
            }),
            resolve: buffer(wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC),
            read: buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
            active: None,
            frames: Vec::with_capacity(MAX_FRAMES as usize),
            limit,
        }
    }
    pub fn full(&self) -> bool {
        self.frames.len() as u32 >= self.limit
    }
    pub fn begin(&mut self, core: &mut Core) -> Option<u32> {
        if self.full() {
            return None;
        }
        let index = self.frames.len() as u32;
        self.frames.push(TraceFrame::default());
        self.active = Some(index);
        if let Some(scene) = core
            .volumetric_mut()
            .ok()
            .and_then(|volume| volume.scene.as_mut())
        {
            scene.queries = Some(self.queries.clone());
        }
        Some(index)
    }
    pub fn step_writes(&self, index: u32, step: u32) -> wgpu::ComputePassTimestampWrites<'_> {
        assert!(step < 2, "trace substep budget");
        let q = MAX_FRAMES * 2 + index * 4 + step * 2;
        wgpu::ComputePassTimestampWrites {
            query_set: &self.queries,
            beginning_of_pass_write_index: Some(q),
            end_of_pass_write_index: Some(q + 1),
        }
    }
    pub fn mark(&mut self, index: u32, steps: u32, core: &Core) {
        let frame = &mut self.frames[index as usize];
        frame.steps = steps;
        frame.temporal = core.render.params().temporal_blend > 0.;
        frame.occupancy = core.render.params().skip();
        frame.scene = core.scene.is_some();
        frame.rendered = true;
    }
    pub fn end(&mut self, core: &mut Core) {
        self.active = None;
        if let Some(scene) = core
            .volumetric_mut()
            .ok()
            .and_then(|volume| volume.scene.as_mut())
        {
            scene.queries = None;
        }
    }
    /// Explicit, after the trace window: one wait, one resolve, one read.
    pub fn read(self, core: &Core) -> Result<Value, String> {
        let frames = self.frames.len() as u32;
        if frames == 0 {
            return Err("empty trace".into());
        }
        let device = &core.device;
        let queue = &core.queue;
        device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| e.to_string())?;
        core.resolve_timestamps(frames);
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.resolve_query_set(&self.queries, 0..MAX_FRAMES * 6, &self.resolve, 0);
        encoder.copy_buffer_to_buffer(
            &self.resolve,
            0,
            &self.read,
            0,
            u64::from(MAX_FRAMES * 6 * 8),
        );
        flame_core::context::record_gpu_readback();
        queue.submit([encoder.finish()]);
        let map = |buffer: &wgpu::Buffer, size: u64| -> Result<Vec<u8>, String> {
            let (tx, rx) = std::sync::mpsc::channel();
            flame_core::context::map_gpu_readback(buffer.slice(..size), move |r| {
                let _ = tx.send(r);
            });
            device
                .poll(wgpu::PollType::wait_indefinitely())
                .map_err(|e| e.to_string())?;
            rx.recv()
                .map_err(|e| e.to_string())?
                .map_err(|e| e.to_string())?;
            let data = buffer
                .slice(..size)
                .get_mapped_range()
                .map_err(|e| format!("{e:?}"))?
                .to_vec();
            buffer.unmap();
            Ok(data)
        };
        let volume = map(
            &core.timestamps.query_read,
            u64::from(frames * TIMESTAMP_STRIDE * 8),
        )?;
        let extra = map(&self.read, u64::from(MAX_FRAMES * 6 * 8))?;
        let period = f64::from(queue.get_timestamp_period());
        let tick = |bytes: &[u8], i: usize| {
            u64::from_le_bytes(bytes[i * 8..i * 8 + 8].try_into().unwrap())
        };
        const GROUPS: [&str; 7] = [
            "simulation",
            "scene",
            "light",
            "raymarch",
            "temporal",
            "bloom",
            "composition",
        ];
        let mut totals = Vec::new();
        let mut groups: Vec<Vec<f64>> = vec![Vec::new(); GROUPS.len()];
        let mut skipped = 0;
        let mut overlaps = 0;
        let mut previous_end = 0.;
        for (index, frame) in self.frames.iter().enumerate() {
            if !frame.rendered {
                skipped += 1;
                continue;
            }
            let mut ranges: Vec<(usize, f64, f64)> = Vec::new();
            let mut add = |bytes: &[u8], offset: usize, group: usize| -> Result<(), String> {
                let (a, b) = (tick(bytes, offset), tick(bytes, offset + 1));
                if a == 0 || b < a {
                    return Err(format!("invalid timestamp {index}/{}", GROUPS[group]));
                }
                ranges.push((group, a as f64 * period, b as f64 * period));
                Ok(())
            };
            for step in 0..frame.steps as usize {
                add(&extra, MAX_FRAMES as usize * 2 + index * 4 + step * 2, 0)?;
            }
            if frame.scene {
                add(&extra, index * 2, 1)?;
            }
            for section in 1..SECTIONS.len() {
                if (section <= 2 && !frame.occupancy) || (section == 5 && !frame.temporal) {
                    continue;
                }
                let group = match section {
                    1..=3 => 2,
                    4 => 3,
                    5 => 4,
                    6..=17 => 5,
                    _ => 6,
                };
                add(
                    &volume,
                    index * TIMESTAMP_STRIDE as usize + section * 2,
                    group,
                )?;
            }
            let union = |mut r: Vec<(f64, f64)>| {
                r.sort_by(|x, y| x.0.total_cmp(&y.0));
                let (mut end, mut total) = (0f64, 0f64);
                for (a, b) in r {
                    if b > end {
                        total += b - a.max(end);
                        end = b;
                    }
                }
                total / 1e6
            };
            let start = ranges.iter().map(|r| r.1).fold(f64::INFINITY, f64::min);
            let end = ranges.iter().map(|r| r.2).fold(0., f64::max);
            if start < previous_end {
                overlaps += 1;
            }
            previous_end = end;
            totals.push(union(ranges.iter().map(|r| (r.1, r.2)).collect()));
            for (g, values) in groups.iter_mut().enumerate() {
                let r: Vec<_> = ranges
                    .iter()
                    .filter(|r| r.0 == g)
                    .map(|r| (r.1, r.2))
                    .collect();
                if !r.is_empty() {
                    values.push(union(r));
                }
            }
        }
        self.queries.destroy();
        self.resolve.destroy();
        self.read.destroy();
        Ok(json!({
            "method": "per frame, union of pass intervals (scene, steps, light, raymarch, temporal, bloom, composition), as the wasm façade trace",
            "frames": frames, "skipped_without_render": skipped, "inter_frame_overlaps": overlaps,
            "timestamp_period_ns": period,
            "union_ms": stats(&totals),
            "groups_ms": GROUPS.iter().zip(&groups).map(|(n, v)| (n.to_string(), stats(v))).collect::<serde_json::Map<_, _>>(),
            "raw_union_ms": totals,
        }))
    }
}
