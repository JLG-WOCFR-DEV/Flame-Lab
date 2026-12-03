//! macOS viewport: a sibling NSView BELOW GPUI's transparent view, with its own
//! CAMetalLayer. C39 proved the layer path with a synthetic scene; C131 renders
//! the real Flame Core (Bois) in it. Both views use the exact same retained
//! MTLDevice; wgpu owns its own queue. No image crosses the CPU: the core's
//! composite pass writes straight into the drawable.
//! This is deliberately not described as the unavailable gpui_wgpu callback.
use crate::bench::{Bench, Clock, Trace};
use flame_core::session::{Playback, Score, Session};
use flame_core::{
    grid::Tier, recipe::DocumentRecipe, render::CameraPose, scene::CoreScene, sim::Core,
};
use gpui::Window;
use objc2::{ClassType, MainThreadMarker, MainThreadOnly, rc::Retained};
use objc2_app_kit::{NSApplication, NSView, NSWindowOrderingMode};
use objc2_foundation::NSObjectProtocol;
use objc2_metal::MTLDevice;
use objc2_quartz_core::CAMetalLayer;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::sync::{
    Arc,
    atomic::{AtomicU32, Ordering},
};
use web_time::Instant;

pub const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Bgra8Unorm;

/// Orbit around the recipe's own target; the initial pose is the core's.
#[derive(Clone, Copy, Debug)]
pub struct Orbit {
    pub yaw: f64,
    pub pitch: f64,
    pub distance: f64,
}

pub struct NativeViewport {
    // Field order matters for Drop: the core and its GPU resources go before
    // the surface, the surface before the layer and view it renders into.
    pub core: Core,
    festival: Option<Session>,
    surface: wgpu::Surface<'static>,
    view: Retained<NSView>,
    layer: Retained<CAMetalLayer>,
    config: wgpu::SurfaceConfiguration,
    pub tier: Tier,
    pub paused: bool,
    pub clock: Clock,
    pub bench: Bench,
    trace: Option<Trace>,
    home: CameraPose,
    pub orbit: Orbit,
    pub lost: Arc<AtomicU32>,
    pub errors: Arc<AtomicU32>,
    pub adapter_name: String,
    pub same_metal_device: bool,
    pub skipped: u64,
    pub skip_status: std::collections::BTreeMap<String, u64>,
    pub presented: u64,
    pub last_present: Instant,
    pub frames: u64,
    pub active_frames: u64,
    pub first_fire_reported: bool,
    last: Option<Instant>,
}

fn orbit_of(pose: &CameraPose) -> Orbit {
    let d = [0, 1, 2].map(|i| pose.position[i] - pose.target[i]);
    let distance = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    Orbit {
        yaw: d[0].atan2(d[2]),
        pitch: (d[1] / distance).clamp(-1., 1.).asin(),
        distance,
    }
}

fn festival(id: &str) -> Result<Option<Session>, String> {
    (id == "festival")
        .then(|| Score::festival().map(|score| Session::new(score, Playback::Once)))
        .transpose()
}

fn build_core(
    device: wgpu::Device,
    queue: wgpu::Queue,
    plan: DocumentRecipe,
    size: [u32; 2],
) -> Result<Core, String> {
    let mut core = Core::with_native_grid(device, queue, FORMAT, plan.recipe, plan.grid)?;
    core.volumetric_mut()?.scene = Some(CoreScene::new(
        &core.device,
        &core.queue,
        core.recipe_id(),
        core.render.size(),
    )?);
    core.bind_scene()?;
    use flame_core::render::decor_light::DecorLightMode;
    let mode = match std::env::var("FLAME_DECOR_LIGHT").as_deref() {
        Ok("point") => Some(DecorLightMode::Point),
        Ok("field") => Some(DecorLightMode::Field),
        Err(std::env::VarError::NotPresent) if core.recipe_id() == "festival" => None,
        Err(std::env::VarError::NotPresent) => Some(DecorLightMode::Field),
        _ => return Err("FLAME_DECOR_LIGHT doit valoir point ou field".into()),
    };
    if let Some(mode) = mode {
        core.set_decor_light(mode)?;
    }
    core.resize(size[0], size[1])?;
    let profile =
        std::env::var("FLAME_NATIVE_HEAT_HAZE_PROFILE").unwrap_or_else(|_| "balanced".into());
    let mode = std::env::var("FLAME_NATIVE_HEAT_HAZE").ok();
    core.set_heat_haze_profile(
        &profile,
        mode.as_deref(),
        objc2_app_kit::NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion(),
    )?;
    core.reset();
    Ok(core)
}

impl NativeViewport {
    pub fn new(window: &Window, plan: DocumentRecipe, bench: Bench) -> Self {
        let tier = plan.grid.tier;
        let RawWindowHandle::AppKit(handle) = HasWindowHandle::window_handle(window)
            .expect("window handle")
            .as_raw()
        else {
            panic!("C131 native viewport requires macOS");
        };
        // SAFETY: GPUI supplies its live NSView, on the AppKit main thread. We
        // only borrow it during construction; the retained sibling owns our layer.
        let gpui_view = unsafe { &*handle.ns_view.as_ptr().cast::<NSView>() };
        // SAFETY: the live GPUI hierarchy is accessed only on the AppKit thread.
        let parent = unsafe { gpui_view.superview() }.expect("GPUI parent view");
        let gpui_layer = gpui_view.layer().expect("GPUI Metal layer");
        // This pin's GPUIView makeBackingLayer returns its MetalRenderer layer.
        // Check the class before sending the Metal-specific device selector.
        assert!(gpui_layer.isKindOfClass(CAMetalLayer::class()));
        let gpui_layer: &CAMetalLayer =
            unsafe { &*(&*gpui_layer as *const _ as *const CAMetalLayer) };
        let metal_device = gpui_layer.device().expect("GPUI MTLDevice");
        let mtm = MainThreadMarker::new().expect("AppKit main thread");
        let view = NSView::initWithFrame(NSView::alloc(mtm), gpui_view.frame());
        let layer = CAMetalLayer::new();
        layer.setDevice(Some(&metal_device));
        layer.setOpaque(true);
        view.setWantsLayer(true);
        view.setLayer(Some(&layer));
        parent.addSubview_positioned_relativeTo(
            &view,
            NSWindowOrderingMode::Below,
            Some(gpui_view),
        );
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        // SAFETY: retained layer outlives surface and all submissions, including
        // cancellation/close. It is exclusively rendered by this wgpu surface.
        let surface = unsafe {
            instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(
                Retained::as_ptr(&layer) as *mut _,
            ))
        }
        .expect("Metal surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        }))
        .expect("Metal adapter");
        // Same requirements as flame_core::context::request_device: filterable
        // float32 is mandatory; timestamps only when the adapter offers them.
        let required = wgpu::Features::FLOAT32_FILTERABLE;
        assert!(
            adapter.features().contains(required),
            "float32-filterable is required"
        );
        let features = required | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY);
        let desc = wgpu::DeviceDescriptor {
            label: Some("C131 GPUI borrowed MTLDevice"),
            required_features: features,
            required_limits: wgpu::Limits::default(),
            ..Default::default()
        };
        // SAFETY: verify adapter identity before wrapping GPUI's device. No new
        // MTLDevice is allocated. Queue created on exactly this MTLDevice.
        let raw_adapter = unsafe { adapter.as_hal::<wgpu::hal::api::Metal>() }.unwrap();
        assert_eq!(
            raw_adapter.raw_device().registryID(),
            metal_device.registryID()
        );
        assert!(
            std::ptr::eq(raw_adapter.raw_device(), &*metal_device),
            "GPUI and adapter must expose the same MTLDevice object"
        );
        drop(raw_adapter);
        let hal_device = unsafe {
            wgpu::hal::metal::Device::device_from_raw(
                metal_device.clone(),
                features,
                &desc.required_limits,
            )
        };
        let hal_queue = unsafe {
            wgpu::hal::metal::Queue::queue_from_raw(
                metal_device.newCommandQueue().expect("Metal queue"),
                1.0,
            )
        };
        let (device, queue) = unsafe {
            adapter.create_device_from_hal::<wgpu::hal::api::Metal>(
                wgpu::hal::OpenDevice {
                    device: hal_device,
                    queue: hal_queue,
                },
                &desc,
            )
        }
        .expect("wrap GPUI Metal device");
        let same_metal_device = unsafe { device.as_hal::<wgpu::hal::api::Metal>() }
            .map(|hal| Retained::as_ptr(hal.raw_device()) == Retained::as_ptr(&metal_device))
            .unwrap_or(false);
        assert!(same_metal_device);
        let lost = Arc::new(AtomicU32::new(0));
        let errors = Arc::new(AtomicU32::new(0));
        {
            let lost = lost.clone();
            device.set_device_lost_callback(move |reason, message| {
                lost.fetch_add(1, Ordering::SeqCst);
                eprintln!("C131_DEVICE_LOST {reason:?} {message}");
            });
            let errors = errors.clone();
            device.on_uncaptured_error(Arc::new(move |error| {
                errors.fetch_add(1, Ordering::SeqCst);
                eprintln!("C131_GPU_ERROR {error}");
            }));
        }
        let size = window.viewport_size();
        let scale = window.scale_factor();
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: FORMAT,
            width: ((f32::from(size.width) * scale) as u32).max(1),
            height: ((f32::from(size.height) * scale) as u32).max(1),
            present_mode: wgpu::PresentMode::Fifo,
            // One image in flight: the next acquisition waits for the drawable.
            desired_maximum_frame_latency: 1,
            alpha_mode: wgpu::CompositeAlphaMode::Opaque,
            view_formats: vec![],
            color_space: wgpu::SurfaceColorSpace::Auto,
        };
        surface.configure(&device, &config);
        let core = build_core(device, queue, plan, [config.width, config.height])
            .expect("validated native scene");
        let home = core.get_camera_pose();
        let orbit = orbit_of(&home);
        Self {
            festival: festival(core.recipe_id()).expect("partition Festival versionnée"),
            core,
            surface,
            view,
            layer,
            config,
            tier,
            paused: false,
            clock: Clock::default(),
            bench,
            trace: None,
            home,
            orbit,
            lost,
            errors,
            adapter_name: adapter.get_info().name,
            same_metal_device,
            skipped: 0,
            skip_status: Default::default(),
            presented: 0,
            last_present: Instant::now(),
            frames: 0,
            active_frames: 0,
            first_fire_reported: false,
            last: None,
        }
    }
    pub fn set_orbit(
        &mut self,
        document: &flame_core::document::SceneDocument,
        orbit: Orbit,
    ) -> Result<(), String> {
        let orbit = Orbit {
            yaw: orbit.yaw,
            pitch: orbit.pitch.clamp(-1.2, 1.2),
            distance: orbit.distance.clamp(0.3, 20.),
        };
        let t = self.home.target;
        let (cp, sp) = (orbit.pitch.cos(), orbit.pitch.sin());
        let pose = CameraPose {
            position: [
                t[0] + orbit.distance * cp * orbit.yaw.sin(),
                t[1] + orbit.distance * sp,
                t[2] + orbit.distance * cp * orbit.yaw.cos(),
            ],
            target: t,
            fov: self.home.fov,
        };
        document
            .with_view(self.tier, &pose)
            .map_err(|e| e.to_string())?;
        self.core.set_camera_pose(pose)?;
        self.orbit = orbit;
        Ok(())
    }
    pub fn home_pose(&self) -> CameraPose {
        self.home.clone()
    }
    pub fn restore_pose(&mut self, pose: CameraPose) -> Result<(), String> {
        self.core.set_camera_pose(pose.clone())?;
        self.orbit = orbit_of(&pose);
        Ok(())
    }
    pub fn home(&mut self) {
        let home = self.home.clone();
        self.core.set_camera_pose(home).expect("home pose");
        self.orbit = orbit_of(&self.home);
    }
    pub fn reset(&mut self) {
        self.core.reset();
        self.festival = festival(self.core.recipe_id()).expect("partition Festival versionnée");
        self.clock = Clock::default();
    }
    /// Reuse the current device and surface, swap only after the new core is ready.
    pub fn apply(&mut self, plan: DocumentRecipe) -> Result<(), String> {
        let next = build_core(
            self.core.device.clone(),
            self.core.queue.clone(),
            plan,
            [self.config.width, self.config.height],
        )?;
        self.festival = festival(next.recipe_id())?;
        self.tier = next.grid.tier;
        self.home = next.get_camera_pose();
        self.orbit = orbit_of(&self.home);
        self.core = next;
        self.clock = Clock::default();
        self.last = None;
        Ok(())
    }
    pub fn render(&mut self, window: &Window) {
        let entry = Instant::now();
        let interval = self.last.map(|last| (entry - last).as_secs_f64());
        self.last = Some(entry);
        self.frames += 1;
        // SAFETY: GPUI calls render on the AppKit main thread.
        let mtm = MainThreadMarker::new().expect("AppKit main thread");
        let app_active = NSApplication::sharedApplication(mtm).isActive();
        if app_active {
            self.active_frames += 1;
        }
        let size = window.viewport_size();
        let width = f32::from(size.width).max(1.);
        let height = f32::from(size.height).max(1.);
        let scale = window.scale_factor();
        let w = ((width * scale) as u32).max(1);
        let h = ((height * scale) as u32).max(1);
        if w != self.config.width || h != self.config.height {
            self.view
                .setFrameSize(objc2_foundation::NSSize::new(width as f64, height as f64));
            self.layer.setContentsScale(scale as f64);
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.core.device, &self.config);
            self.core.resize(w, h).expect("resize");
        }
        // Fixed 1/60 s steps from the measured interval (FlameCore.ts clock).
        let steps = if self.paused {
            0
        } else {
            self.clock.advance(interval.unwrap_or(0.))
        };
        let tracing = self.bench.tracing();
        if tracing && self.trace.is_none() {
            self.trace = Some(Trace::new(&self.core.device));
        }
        let sample = if tracing {
            self.trace.as_mut().unwrap().begin(&mut self.core)
        } else {
            None
        };
        let encode_start = Instant::now();
        for s in 0..steps {
            let writes = sample.map(|index| self.trace.as_ref().unwrap().step_writes(index, s));
            if let Some(session) = &mut self.festival
                && let Some(timed) = session.tick(self.core.simulation_step())
                && let Err(error) = self.core.apply_commands(&[timed.command])
            {
                eprintln!("Festival : {error}");
                self.festival = None;
            }
            self.core.step_with_timestamps(writes);
        }
        let acquire_start = Instant::now();
        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame)
            | wgpu::CurrentSurfaceTexture::Suboptimal(frame) => frame,
            status => {
                let name = format!("{status:?}");
                if matches!(
                    status,
                    wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated
                ) {
                    self.surface.configure(&self.core.device, &self.config);
                }
                if !self.skip_status.contains_key(&name) {
                    eprintln!("C131 surface skipped: {name}");
                }
                *self.skip_status.entry(name).or_default() += 1;
                self.skipped += 1;
                self.end_trace_frame(sample);
                return;
            }
        };
        let acquire = acquire_start.elapsed().as_secs_f64() * 1000.;
        let view = frame.texture.create_view(&Default::default());
        if let Some(index) = sample {
            self.trace.as_mut().unwrap().mark(index, steps, &self.core);
        }
        self.core.frame(sample, false, false, Some(&view));
        self.core.queue.present(frame);
        self.presented += 1;
        self.last_present = Instant::now();
        self.end_trace_frame(sample);
        if tracing && self.trace.as_ref().is_some_and(Trace::full) {
            self.bench.trace_complete();
        }
        let end = Instant::now();
        let cpu = (end - encode_start).as_secs_f64() * 1000. - acquire;
        if steps > 0 && !self.first_fire_reported {
            self.first_fire_reported = true;
            self.bench.first_fire();
        }
        self.bench.frame(
            entry,
            interval,
            steps,
            cpu,
            acquire,
            app_active,
            self.clock.dropped(),
        );
    }
    fn end_trace_frame(&mut self, sample: Option<u32>) {
        if sample.is_some() {
            self.trace.as_mut().unwrap().end(&mut self.core);
        }
    }
    /// Watchdog report when no image could be presented (occluded window,
    /// locked session, sleeping display): no measurement, an explicit reason.
    pub fn blocked(&mut self, reason: String, host: serde_json::Value) {
        self.trace = None;
        self.bench.block(reason);
        self.finish_with(None, host);
    }
    pub fn finish(&mut self, host: serde_json::Value) {
        let trace = self.trace.take().map(|t| t.read(&self.core));
        self.finish_with(trace, host);
    }
    fn finish_with(
        &mut self,
        trace: Option<Result<serde_json::Value, String>>,
        host: serde_json::Value,
    ) {
        self.bench.write(
            trace,
            serde_json::json!({
                "host": host,
                "adapter": self.adapter_name,
                "same_metal_device_pointer": self.same_metal_device,
                "same_queue": false,
                "composition": "GPUI Metal overlay + sibling wgpu CAMetalLayer",
                "surface_skips": self.skipped,
                "surface_skip_status": self.skip_status,
                "frames_presented": self.presented,
                "surface_pixels": [self.config.width, self.config.height],
                "present_mode": "Fifo",
                "desired_maximum_frame_latency": 1,
                "device_lost": self.lost.load(Ordering::SeqCst),
                "uncaptured_errors": self.errors.load(Ordering::SeqCst),
                "frames_total": self.frames,
                "frames_with_app_active": self.active_frames,
                "tier": format!("{:?}", self.tier),
                "grid": self.core.grid,
                "settings": self.core.settings(),
                "camera": self.core.get_camera_pose(),
                "recipe": self.core.recipe_id(),
                "per_frame_cpu_copies": 0,
                "per_frame_readbacks": 0,
            }),
        );
    }
}
impl Drop for NativeViewport {
    fn drop(&mut self) {
        // Idempotent: Core::dispose and removeFromSuperview tolerate repeats.
        self.core.dispose();
        self.view.removeFromSuperview();
    }
}
