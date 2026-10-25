//! Studio binding: all simulation/render work stays in Core; no frame readback.
use crate::web::{done, error};
use flame_core::{grid::Tier, sim::Core};
use std::sync::{Arc, Mutex};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Engine {
    core: Option<Core>,
    surface: Option<wgpu::Surface<'static>>,
    config: wgpu::SurfaceConfiguration,
    failure: Arc<Mutex<Option<String>>>,
    failure_event: js_sys::Promise,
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
        self.core_mut()?.step();
        Ok(())
    }
    pub fn reset(&mut self) -> Result<(), JsValue> {
        self.core_mut()?.reset();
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
        core.frame(None, false, freeze, Some(&view));
        core.queue.present(texture);
        Ok(())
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
    config.format = wgpu::TextureFormat::Bgra8Unorm;
    surface.configure(&device, &config);
    let core = match Core::for_recipe(device.clone(), queue, config.format, &preset, tier) {
        Ok(core) => core,
        Err(e) => {
            device.destroy();
            return Err(error(e));
        }
    };
    Ok(Engine {
        core: Some(core),
        surface: Some(surface),
        config,
        failure,
        failure_event,
    })
}
