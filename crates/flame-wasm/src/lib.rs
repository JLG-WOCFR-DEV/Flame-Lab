//! Development-only browser binding. One surface and one device per instance.
#[cfg(target_arch = "wasm32")]
mod web {
    use flame_core::gpu::{Core, request_device};
    use std::sync::{Arc, Mutex};
    use wasm_bindgen::prelude::*;
    pub(super) fn error(e: impl std::fmt::Display) -> JsValue {
        JsValue::from_str(&e.to_string())
    }
    pub(super) async fn done(queue: &wgpu::Queue) -> Result<(), JsValue> {
        let promise = js_sys::Promise::new(&mut |resolve, _reject| {
            let resolve = Arc::new(Mutex::new(resolve.clone()));
            queue.on_submitted_work_done(move || {
                let _ = resolve.lock().unwrap().call0(&JsValue::NULL);
            });
        });
        wasm_bindgen_futures::JsFuture::from(promise).await?;
        Ok(())
    }
    pub(super) async fn read(buffer: &wgpu::Buffer, size: u64) -> Result<Vec<u8>, JsValue> {
        let promise = js_sys::Promise::new(&mut |resolve, reject| {
            let functions = Arc::new(Mutex::new((resolve.clone(), reject.clone())));
            buffer
                .slice(..size)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let (resolve, reject) = &*functions.lock().unwrap();
                    match result {
                        Ok(()) => {
                            let _ = resolve.call0(&JsValue::NULL);
                        }
                        Err(e) => {
                            let _ = reject.call1(&JsValue::NULL, &error(e));
                        }
                    }
                });
        });
        wasm_bindgen_futures::JsFuture::from(promise).await?;
        let bytes = buffer
            .slice(..size)
            .get_mapped_range()
            .map_err(error)?
            .to_vec();
        buffer.unmap();
        Ok(bytes)
    }
    #[wasm_bindgen]
    pub struct Bench {
        core: Option<Core>,
        surface: wgpu::Surface<'static>,
        startup_ms: f64,
    }
    #[wasm_bindgen]
    impl Bench {
        pub fn startup_ms(&self) -> f64 {
            self.startup_ms
        }
        pub fn frame(&mut self, sample: i32, step: bool, freeze: bool) -> Result<(), JsValue> {
            let core = self.core.as_mut().ok_or_else(|| error("disposed"))?;
            let texture = match self.surface.get_current_texture() {
                wgpu::CurrentSurfaceTexture::Success(t) => t,
                other => return Err(error(format!("surface: {other:?}"))),
            };
            let view = texture.texture.create_view(&Default::default());
            core.frame(
                (sample >= 0).then_some(sample as u32),
                step,
                freeze,
                Some(&view),
            );
            core.queue.present(texture);
            Ok(())
        }
        pub fn reset(&mut self) -> Result<(), JsValue> {
            self.core.as_mut().ok_or_else(|| error("disposed"))?.reset();
            Ok(())
        }
        pub async fn finish(&self) -> Result<(), JsValue> {
            done(&self.core.as_ref().ok_or_else(|| error("disposed"))?.queue).await
        }
        pub async fn timestamps(&self, frames: u32) -> Result<String, JsValue> {
            let core = self.core.as_ref().ok_or_else(|| error("disposed"))?;
            done(&core.queue).await?; // Explicit campaign boundary.
            core.resolve_timestamps(frames);
            let bytes = read(
                &core.timestamps.query_read,
                u64::from(frames * flame_core::context::TIMESTAMP_STRIDE) * 8,
            )
            .await?;
            let ticks: Vec<String> = bytes
                .chunks_exact(8)
                .map(|b| u64::from_le_bytes(b.try_into().unwrap()).to_string())
                .collect();
            serde_json::to_string(&serde_json::json!({"timestampStride":flame_core::context::TIMESTAMP_STRIDE,"sections":flame_core::gpu::SECTIONS,"rowsMs":core.timestamp_rows(&bytes),"ticks":ticks,"timestampPeriodNs":core.queue.get_timestamp_period()})).map_err(error)
        }
        pub fn restore_scalars(&mut self, bytes: &[u8], steps: u32) -> Result<(), JsValue> {
            let core = self.core.as_mut().ok_or_else(|| error("disposed"))?;
            core.upload_scalars(bytes).map_err(error)?;
            core.step_count = steps;
            Ok(())
        }
        pub fn dispose(&mut self) {
            if let Some(mut core) = self.core.take() {
                core.dispose();
            }
        }
    }
    #[wasm_bindgen]
    pub async fn create(
        canvas: web_sys::HtmlCanvasElement,
        signal: Option<web_sys::AbortSignal>,
    ) -> Result<Bench, JsValue> {
        let cancelled = || signal.as_ref().is_some_and(web_sys::AbortSignal::aborted);
        if cancelled() {
            return Err(error("initialization cancelled"));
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
            return Err(error("initialization cancelled"));
        }
        let clock = web_sys::window().unwrap().performance().unwrap();
        let start = clock.now();
        let (device, queue) = request_device(&adapter).await.map_err(error)?;
        if cancelled() {
            device.destroy();
            return Err(error("initialization cancelled"));
        }
        let mut config = surface
            .get_default_config(&adapter, 1280, 900)
            .ok_or_else(|| error("surface unavailable"))?;
        config.format = wgpu::TextureFormat::Bgra8Unorm;
        surface.configure(&device, &config);
        let core = Core::new(device, queue, config.format);
        let mut bench = Bench {
            core: Some(core),
            surface,
            startup_ms: 0.0,
        };
        bench.reset()?;
        bench.frame(-1, true, false)?;
        bench.finish().await?;
        if cancelled() {
            bench.dispose();
            return Err(error("initialization cancelled"));
        }
        bench.startup_ms = clock.now() - start;
        Ok(bench)
    }
}
#[cfg(target_arch = "wasm32")]
pub use web::*;

#[cfg(target_arch = "wasm32")]
mod engine;
#[cfg(target_arch = "wasm32")]
pub use engine::*;
