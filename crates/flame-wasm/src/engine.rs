//! Studio binding: all simulation/render work stays in Core; no frame readback.
use crate::web::{done, error, read};
use flame_core::context::{MAX_FRAMES, SECTIONS, TIMESTAMP_STRIDE};
use flame_core::{grid::Tier, sim::Core};
use std::sync::{Arc, Mutex};
use wasm_bindgen::prelude::*;

/// No Core borrow across await: the copy is submitted now, the future owns its buffer.
fn readback(core: &Core, field: &flame_core::field::Field, bytes: u32) -> js_sys::Promise {
    let copy = field.copy_to_buffer(&core.device, &core.queue, bytes);
    wasm_bindgen_futures::future_to_promise(async move {
        let padded = read(&copy.buffer, copy.buffer.size()).await?;
        copy.buffer.destroy();
        Ok(js_sys::Uint8Array::from(copy.unpad(&padded).as_slice()).into())
    })
}
#[wasm_bindgen]
pub struct Engine {
    core: Option<Core>,
    surface: Option<wgpu::Surface<'static>>,
    config: wgpu::SurfaceConfiguration,
    failure: Arc<Mutex<Option<String>>>,
    failure_event: js_sys::Promise,
    trace: Option<Trace>,
}
impl Engine {
    fn core(&self) -> Result<&Core, JsValue> {
        if let Some(message) = &*self.failure.lock().unwrap() {
            return Err(error(message));
        }
        self.core.as_ref().ok_or_else(|| error("Moteur détruit"))
    }
    fn core_mut(&mut self) -> Result<&mut Core, JsValue> {
        self.core()?;
        Ok(self.core.as_mut().unwrap())
    }
}
#[wasm_bindgen]
impl Engine {
    /// Resolves independently of rAF, including while the host has stopped it.
    pub fn device_lost(&self) -> js_sys::Promise {
        self.failure_event.clone()
    }
    pub fn settings(&self) -> Result<String, JsValue> {
        Ok(self.core()?.settings().to_string())
    }
    pub fn simulation_time(&self) -> Result<f64, JsValue> {
        Ok(f64::from(self.core()?.step_count) * flame_core::sim::SIMULATION_DT)
    }
    pub fn dispatches(&self) -> Result<usize, JsValue> {
        Ok(self.core()?.dispatches_per_step())
    }
    pub fn step(&mut self) -> Result<(), JsValue> {
        self.core()?;
        let writes = self.trace.as_mut().and_then(|t| {
            let index = t.active?;
            let frame = &mut t.frames[index as usize];
            assert!(frame.steps < 2, "trace substep budget");
            let q = MAX_FRAMES * 2 + index * 4 + frame.steps * 2;
            frame.steps += 1;
            Some(wgpu::ComputePassTimestampWrites {
                query_set: &t.queries,
                beginning_of_pass_write_index: Some(q),
                end_of_pass_write_index: Some(q + 1),
            })
        });
        self.core.as_mut().unwrap().step_with_timestamps(writes);
        Ok(())
    }
    pub fn reset(&mut self) -> Result<(), JsValue> {
        self.core_mut()?.reset();
        Ok(())
    }
    /// C56 bench-only submission boundaries; the studio keeps `base`.
    pub fn set_submit_mode(&mut self, mode: &str) -> Result<(), JsValue> {
        let mode = flame_core::sim::SubmitMode::parse(mode).map_err(error)?;
        self.core_mut()?.submit_mode = mode;
        Ok(())
    }
    /// C57 bench field exchange, outside any trace window: RGBA16F scalars, rows unpadded.
    pub fn read_scalars(&self) -> Result<js_sys::Promise, JsValue> {
        let core = self.core()?;
        Ok(readback(core, &core.scalars, 8))
    }
    /// C57: dilated r32float occupancy of the last rendered frame.
    pub fn read_occupancy(&self) -> Result<js_sys::Promise, JsValue> {
        let core = self.core()?;
        Ok(readback(core, core.render.occupancy_field(), 4))
    }
    /// C57: held RGBA16F field and its step count; the caller keeps the simulation paused.
    pub fn restore_scalars(&mut self, bytes: &[u8], steps: u32) -> Result<(), JsValue> {
        let core = self.core_mut()?;
        core.upload_scalars(bytes).map_err(error)?;
        core.step_count = steps;
        Ok(())
    }
    pub fn set_pressure_cycles(&mut self, cycles: u32) -> Result<(), JsValue> {
        self.core_mut()?.set_pressure_cycles(cycles).map_err(error)
    }
    pub fn reconfigure(&mut self, preset: &str, tier: &str) -> Result<(), JsValue> {
        let tier = tier.parse::<Tier>().map_err(error)?;
        self.core_mut()?.reconfigure(preset, tier).map_err(error)
    }
    pub fn set_render_params(&mut self, json: &str) -> Result<(), JsValue> {
        let patch = serde_json::from_str(json).map_err(error)?;
        self.core_mut()?.set_render_params(&patch).map_err(error)
    }
    pub fn set_simulation_params(&mut self, json: &str) -> Result<(), JsValue> {
        let patch = serde_json::from_str(json).map_err(error)?;
        self.core_mut()?
            .set_simulation_params(&patch)
            .map_err(error)
    }
    pub fn set_tool_brushes(&mut self, json: &str) -> Result<(), JsValue> {
        let brushes: Vec<flame_core::recipe::Brush> = serde_json::from_str(json).map_err(error)?;
        self.core_mut()?.set_tool_brushes(&brushes).map_err(error)
    }
    pub fn set_obstacle_mask(&mut self, mask: &[u8]) -> Result<(), JsValue> {
        self.core_mut()?.set_obstacle_mask(mask).map_err(error)
    }
    pub fn set_props(&mut self, json: &str) -> Result<(), JsValue> {
        let props =
            serde_json::from_str::<Vec<flame_core::scene::PropMesh>>(json).map_err(error)?;
        self.core_mut()?.set_props(&props).map_err(error)
    }
    pub fn set_view(&mut self, values: &[f64]) -> Result<(), JsValue> {
        if values.len() != 12 {
            return Err(error("Vue invalide"));
        }
        let core = self.core_mut()?;
        core.set_camera_pose(flame_core::render::CameraPose {
            position: values[0..3].try_into().unwrap(),
            target: values[3..6].try_into().unwrap(),
            fov: values[6],
        })
        .map_err(error)?;
        core.set_framing_offset(values[7]);
        core.set_fire_light(flame_core::scene::cpu::FireLight {
            position: values[8..11].try_into().unwrap(),
            intensity: values[11],
        })
        .map_err(error)
    }
    pub fn resize(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        if self.config.width == width && self.config.height == height {
            return Ok(());
        }
        self.core_mut()?.resize(width, height).map_err(error)?;
        self.config.width = width;
        self.config.height = height;
        self.surface
            .as_ref()
            .unwrap()
            .configure(&self.core()?.device, &self.config);
        Ok(())
    }
    pub fn render(&mut self, freeze: bool) -> Result<(), JsValue> {
        self.core()?;
        let surface = self
            .surface
            .as_ref()
            .ok_or_else(|| error("Surface détruite"))?;
        let texture = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            other => return Err(error(format!("Surface WebGPU : {other:?}"))),
        };
        let view = texture.texture.create_view(&Default::default());
        let core = self.core.as_mut().unwrap();
        let sample = self.trace.as_ref().and_then(|t| t.active);
        if let Some(index) = sample {
            let frame = &mut self.trace.as_mut().unwrap().frames[index as usize];
            frame.temporal = !freeze && core.render.params().temporal_blend > 0.;
            frame.occupancy = core.render.params().skip();
            frame.scene = core.scene.is_some();
            frame.rendered = true;
        }
        core.frame(sample, false, freeze, Some(&view));
        core.queue.present(texture);
        Ok(())
    }
    pub fn trace_supported(&self) -> Result<bool, JsValue> {
        Ok(self
            .core()?
            .device
            .features()
            .contains(wgpu::Features::TIMESTAMP_QUERY))
    }
    pub fn trace_reset(&mut self) -> Result<(), JsValue> {
        self.trace_end_frame()?;
        self.trace = if self.trace_supported()? {
            Some(Trace::new(&self.core()?.device))
        } else {
            None
        };
        Ok(())
    }
    pub fn trace_begin_frame(&mut self, index: u32) -> Result<(), JsValue> {
        self.core()?;
        let trace = self
            .trace
            .as_mut()
            .ok_or_else(|| error("Fenêtre de trace absente"))?;
        if index >= MAX_FRAMES || index as usize != trace.frames.len() || trace.active.is_some() {
            return Err(error("Indice de trace invalide"));
        }
        trace.frames.push(TraceFrame::default());
        trace.active = Some(index);
        if let Some(scene) = &mut self.core.as_mut().unwrap().scene {
            scene.queries = Some(trace.queries.clone());
        }
        Ok(())
    }
    pub fn trace_end_frame(&mut self) -> Result<(), JsValue> {
        if let Some(trace) = &mut self.trace {
            trace.active = None;
        }
        if let Some(scene) = &mut self.core_mut()?.scene {
            scene.queries = None;
        }
        Ok(())
    }
    pub fn trace_cancel(&mut self) -> Result<(), JsValue> {
        self.trace_end_frame()?;
        self.trace = None;
        Ok(())
    }
    pub fn trace_read(&mut self) -> Result<js_sys::Promise, JsValue> {
        self.trace_end_frame()?;
        let trace = self.trace.take();
        let core = self.core()?;
        let device = core.device.clone();
        let queue = core.queue.clone();
        let timestamps = core.timestamps.clone();
        // No self/Core borrow across await; dispose and resize remain callable.
        Ok(wasm_bindgen_futures::future_to_promise(async move {
            let Some(trace) = trace else {
                return Ok(JsValue::from_str("[]"));
            };
            let frames = trace.frames.len() as u32;
            if frames == 0 {
                return Ok(JsValue::from_str("[]"));
            }
            done(&queue).await?;
            timestamps.resolve(&device, &queue, frames);
            let mut encoder = device.create_command_encoder(&Default::default());
            encoder.resolve_query_set(&trace.queries, 0..MAX_FRAMES * 6, &trace.resolve, 0);
            encoder.copy_buffer_to_buffer(
                &trace.resolve,
                0,
                &trace.read,
                0,
                u64::from(MAX_FRAMES * 6 * 8),
            );
            queue.submit([encoder.finish()]);
            let volume = read(
                &timestamps.query_read,
                u64::from(frames * TIMESTAMP_STRIDE * 8),
            )
            .await?;
            let extra = read(&trace.read, u64::from(MAX_FRAMES * 6 * 8)).await?;
            let ranges = trace
                .ranges(&volume, &extra, queue.get_timestamp_period())
                .map_err(error)?;
            Ok(JsValue::from_str(&ranges.to_string()))
        }))
    }
    pub fn finish(&self) -> Result<js_sys::Promise, JsValue> {
        // Never keep a wasm-bindgen borrow across await: ResizeObserver can run
        // while the queue fence is pending. The future owns only cloned handles.
        let queue = self.core()?.queue.clone();
        let failure = self.failure.clone();
        Ok(wasm_bindgen_futures::future_to_promise(async move {
            done(&queue).await?;
            if let Some(message) = &*failure.lock().unwrap() {
                return Err(error(message));
            }
            Ok(JsValue::UNDEFINED)
        }))
    }
    pub fn dispose(&mut self) {
        self.trace.take();
        if let Some(mut core) = self.core.take() {
            core.dispose();
            core.device.destroy();
        }
        self.surface.take();
    }
}
impl Drop for Engine {
    fn drop(&mut self) {
        self.dispose();
    }
}

#[wasm_bindgen]
pub async fn create_engine(
    canvas: web_sys::HtmlCanvasElement,
    preset: String,
    tier: String,
    signal: Option<web_sys::AbortSignal>,
) -> Result<Engine, JsValue> {
    // Admit CPU options before adapter/device allocation; scene documents are validated by the studio.
    flame_core::recipe::get(&preset).map_err(error)?;
    let tier = tier.parse::<Tier>().map_err(error)?;
    let cancelled = || signal.as_ref().is_some_and(web_sys::AbortSignal::aborted);
    if cancelled() {
        return Err(error("Initialisation annulée"));
    }
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
        .map_err(error)?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        })
        .await
        .map_err(error)?;
    if cancelled() {
        return Err(error("Initialisation annulée"));
    }
    let (device, queue) = flame_core::context::request_device(&adapter)
        .await
        .map_err(error)?;
    if cancelled() {
        device.destroy();
        return Err(error("Initialisation annulée"));
    }
    let failure = Arc::new(Mutex::new(None));
    let failure_event = js_sys::Promise::new(&mut |resolve, _reject| {
        let notify = Arc::new(Mutex::new(resolve.clone()));
        let lost_notify = notify.clone();
        let lost = failure.clone();
        device.set_device_lost_callback(move |_reason, message| {
            let message = format!("Device WebGPU perdu : {message}");
            *lost.lock().unwrap() = Some(message.clone());
            let _ = lost_notify
                .lock()
                .unwrap()
                .call1(&JsValue::NULL, &JsValue::from_str(&message));
        });
        let errors = failure.clone();
        device.on_uncaptured_error(Arc::new(move |e| {
            let message = format!("WebGPU : {e}");
            *errors.lock().unwrap() = Some(message.clone());
            let _ = notify
                .lock()
                .unwrap()
                .call1(&JsValue::NULL, &JsValue::from_str(&message));
        }));
    });
    let mut config = surface.get_default_config(&adapter, 1, 1).ok_or_else(|| {
        device.destroy();
        error("Surface indisponible")
    })?;
    let hdr = flame_core::context::negotiate_hdr_surface(
        &surface,
        &adapter,
        wgpu::TextureFormat::Bgra8Unorm,
    );
    config.format = hdr.format;
    config.color_space = hdr.color_space;
    surface.configure(&device, &config);
    let mut core = match Core::for_recipe(device.clone(), queue, config.format, &preset, tier) {
        Ok(core) => core,
        Err(e) => {
            device.destroy();
            return Err(error(e));
        }
    };
    core.set_hdr_headroom(hdr.headroom);
    Ok(Engine {
        core: Some(core),
        surface: Some(surface),
        config,
        failure,
        failure_event,
        trace: None,
    })
}

#[derive(Default)]
struct TraceFrame {
    steps: u32,
    rendered: bool,
    temporal: bool,
    occupancy: bool,
    scene: bool,
}
struct Trace {
    queries: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    read: wgpu::Buffer,
    active: Option<u32>,
    frames: Vec<TraceFrame>,
}
impl Trace {
    fn new(device: &wgpu::Device) -> Self {
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("C45 explicit trace"),
                size: u64::from(MAX_FRAMES * 6 * 8),
                usage,
                mapped_at_creation: false,
            })
        };
        Self {
            queries: device.create_query_set(&wgpu::QuerySetDescriptor {
                label: Some("C45 scene and two substeps"),
                ty: wgpu::QueryType::Timestamp,
                count: MAX_FRAMES * 6,
            }),
            resolve: buffer(wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC),
            read: buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
            active: None,
            frames: Vec::with_capacity(MAX_FRAMES as usize),
        }
    }
    fn ranges(
        &self,
        volume: &[u8],
        extra: &[u8],
        period: f32,
    ) -> Result<serde_json::Value, String> {
        let mut ranges = Vec::new();
        for (index, frame) in self.frames.iter().enumerate() {
            if !frame.rendered {
                return Err("Image de trace sans rendu".into());
            }
            let mut add = |bytes: &[u8],
                           offset: usize,
                           section: &str,
                           kind: &str|
             -> Result<(), String> {
                let tick = |i| u64::from_le_bytes(bytes[i * 8..i * 8 + 8].try_into().unwrap());
                let (start, end) = (tick(offset), tick(offset + 1));
                if start == 0 || end < start {
                    return Err(format!("Timestamp invalide : {index}/{section}"));
                }
                ranges.push(serde_json::json!({"frameIndex":index,"uid":format!("{section}:{offset}:f{index}"),
                    "section":section,"kind":kind,"startNs":((start as f64 * f64::from(period)) as u64).to_string(),
                    "endNs":((end as f64 * f64::from(period)) as u64).to_string()}));
                Ok(())
            };
            for step in 0..frame.steps {
                add(
                    extra,
                    MAX_FRAMES as usize * 2 + index * 4 + step as usize * 2,
                    "simulation",
                    "compute",
                )?;
            }
            if frame.scene {
                add(extra, index * 2, "scene", "render")?;
            }
            for (section, name) in SECTIONS.iter().enumerate().skip(1) {
                if (section <= 2 && !frame.occupancy) || (section == 5 && !frame.temporal) {
                    continue;
                }
                let group = match section {
                    1..=3 => "light",
                    4 => "raymarch",
                    5 => "temporal",
                    6..=17 => "bloom",
                    18 => "composition",
                    _ => return Err(format!("Section inconnue : {name}")),
                };
                add(
                    volume,
                    index * TIMESTAMP_STRIDE as usize + section * 2,
                    group,
                    if section <= 3 { "compute" } else { "render" },
                )?;
            }
        }
        Ok(serde_json::Value::Array(ranges))
    }
}
impl Drop for Trace {
    fn drop(&mut self) {
        self.queries.destroy();
        self.resolve.destroy();
        self.read.destroy();
    }
}
