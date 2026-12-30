//! macOS viewport: a sibling NSView BELOW GPUI's transparent view, with its own
//! CAMetalLayer. C39 proved the layer path with a synthetic scene; C131 renders
//! the real Flame Core (Bois) in it. Both views use the exact same retained
//! MTLDevice; wgpu owns its own queue. No image crosses the CPU: the core's
//! composite pass writes straight into the drawable.
//! This is deliberately not described as the unavailable gpui_wgpu callback.
use crate::input::ManualTools;
use crate::{
    audio::Audio,
    bench::{Bench, Trace},
    clock::Clock,
    spectacle,
};
use flame_core::session::{Command, Playback, Score, Session};
use flame_core::{grid::Tier, recipe::DocumentRecipe, render::CameraPose, sim::Core};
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

/// The export worker borrows the frozen scene while its viewport is parked.
pub(crate) struct LiveCore(pub Arc<Core>);
impl std::ops::Deref for LiveCore {
    type Target = Core;
    fn deref(&self) -> &Core {
        &self.0
    }
}
impl std::ops::DerefMut for LiveCore {
    fn deref_mut(&mut self) -> &mut Core {
        Arc::get_mut(&mut self.0).expect("viewport parked during export")
    }
}

struct Presentation {
    surface: wgpu::Surface<'static>,
    adapter: wgpu::Adapter,
    layer: Retained<CAMetalLayer>,
    view: Retained<NSView>,
}

pub struct NativeViewport {
    // Field order matters for Drop: the core and its GPU resources go before
    // the surface, the surface before the layer and view it renders into.
    pub core: LiveCore,
    pub tools: ManualTools,
    pub audio: Audio,
    pub playback: Option<(spectacle::Playback, ManualTools)>,
    festival: Option<Session>,
    presentation: Option<Presentation>,
    config: wgpu::SurfaceConfiguration,
    hdr_headroom: f32,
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
    format: wgpu::TextureFormat,
    hdr_headroom: f32,
    plan: DocumentRecipe,
    size: [u32; 2],
    reference_bench: bool,
) -> Result<Core, String> {
    let mut core = Core::with_document_plan(device, queue, format, plan, None)?;
    core.set_hdr_headroom(hdr_headroom);
    use flame_core::render::decor_light::DecorLightMode;
    let mode = match std::env::var("FLAME_DECOR_LIGHT").as_deref() {
        Ok("point") => Some(DecorLightMode::Point),
        Ok("field") => Some(DecorLightMode::Field),
        Err(std::env::VarError::NotPresent)
            if reference_bench && core.recipe_id() != "festival" =>
        {
            Some(DecorLightMode::Field)
        }
        Err(std::env::VarError::NotPresent) => None,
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
    pub fn new(window: &Window, plan: DocumentRecipe, bench: Bench) -> Result<Self, String> {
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
        let hdr = flame_core::context::negotiate_hdr_surface(&surface, &adapter, FORMAT);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: hdr.format,
            width: ((f32::from(size.width) * scale) as u32).max(1),
            height: ((f32::from(size.height) * scale) as u32).max(1),
            present_mode: wgpu::PresentMode::Fifo,
            // One image in flight: the next acquisition waits for the drawable.
            desired_maximum_frame_latency: 1,
            alpha_mode: wgpu::CompositeAlphaMode::Opaque,
            view_formats: vec![],
            color_space: hdr.color_space,
        };
        surface.configure(&device, &config);
        let core = build_core(
            device,
            queue,
            hdr.format,
            hdr.headroom,
            plan,
            [config.width, config.height],
            bench.enabled(),
        )
        .inspect_err(|_| {
            view.removeFromSuperview();
        })?;
        let mut viewport = Self::with_core(
            core,
            Some(Presentation {
                surface,
                adapter: adapter.clone(),
                layer,
                view,
            }),
            config,
            tier,
            bench,
        )?;
        viewport.lost = lost;
        viewport.errors = errors;
        viewport.hdr_headroom = hdr.headroom;
        viewport.adapter_name = adapter.get_info().name;
        viewport.same_metal_device = same_metal_device;
        Ok(viewport)
    }

    fn with_core(
        core: Core,
        presentation: Option<Presentation>,
        config: wgpu::SurfaceConfiguration,
        tier: Tier,
        bench: Bench,
    ) -> Result<Self, String> {
        let home = core.get_camera_pose();
        let orbit = orbit_of(&home);
        Ok(Self {
            festival: festival(core.recipe_id()).inspect_err(|_| {
                if let Some(presentation) = &presentation {
                    presentation.view.removeFromSuperview();
                }
            })?,
            core: LiveCore(Arc::new(core)),
            tools: ManualTools::default(),
            audio: Audio::default(),
            playback: None,
            presentation,
            config,
            hdr_headroom: 1.0,
            tier,
            paused: false,
            clock: Clock::default(),
            bench,
            trace: None,
            home,
            orbit,
            lost: Arc::default(),
            errors: Arc::default(),
            adapter_name: String::new(),
            same_metal_device: false,
            skipped: 0,
            skip_status: Default::default(),
            presented: 0,
            last_present: Instant::now(),
            frames: 0,
            active_frames: 0,
            first_fire_reported: false,
            last: None,
        })
    }
    #[cfg(test)]
    pub(crate) fn offscreen(core: Core) -> Self {
        let size = core.render.size();
        let tier = core.active_grid().unwrap().tier;
        Self::with_core(
            core,
            None,
            wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format: FORMAT,
                width: size[0],
                height: size[1],
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 1,
                alpha_mode: wgpu::CompositeAlphaMode::Opaque,
                view_formats: vec![],
                color_space: wgpu::SurfaceColorSpace::Auto,
            },
            tier,
            Bench::from_env(),
        )
        .unwrap()
    }

    pub fn begin_export(
        &mut self,
        kind: crate::exports::Kind,
        options: crate::exports::Options,
        studio: &crate::session::Studio,
    ) -> crate::exports::Request {
        crate::exports::Request {
            kind,
            options,
            size: [self.config.width, self.config.height],
            profile: studio.profile,
            document: studio.document().clone(),
            paused: self.paused,
            playhead: crate::exports::Playhead {
                tools: self.tools.clone(),
                festival: self.festival.clone(),
                playback: self.playback.clone(),
                observation: self.audio.pause_for_export(),
            },
        }
    }
    pub fn resume_after_export(&mut self) {
        self.last = None;
        self.audio.resume_after_export();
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
        self.core.apply_commands(&[Command::Camera { pose }])?;
        self.orbit = orbit;
        Ok(())
    }
    pub fn home(&mut self) -> Result<(), String> {
        self.core.apply_commands(&[Command::Camera {
            pose: self.home.clone(),
        }])?;
        self.orbit = orbit_of(&self.home);
        self.tools.reset_corridor_view();
        Ok(())
    }
    pub fn reset(&mut self) -> Result<(), String> {
        self.stop_playback()?;
        self.audio.set_paused(self.paused);
        self.tools.reset(&mut self.core)?;
        self.core.reset();
        self.festival = festival(self.core.recipe_id()).expect("partition Festival versionnée");
        self.clock.restart(self.tier);
        self.last = None;
        Ok(())
    }

    pub fn set_speed(&mut self, speed: f64) {
        // C131 reserves timestamps for exactly two substeps per drawable.
        if self.bench.enabled() {
            return;
        }
        let since_frame = if self.paused {
            0.
        } else {
            self.last.map_or(0., |last| last.elapsed().as_secs_f64())
        };
        self.clock.set_speed_at(speed, self.tier, since_frame);
        self.audio.set_variable_speed(self.clock.speed() != 1.);
    }

    pub fn pause_clock(&mut self) {
        self.clock.suspend();
        if self.clock.speed() != 1. {
            self.last = None;
        }
        self.audio.set_paused(self.paused);
    }

    pub fn start_playback(&mut self, playback: spectacle::Playback) -> Result<(), String> {
        self.stop_playback()?;
        self.tools.suspend(&mut self.core)?;
        self.playback = Some((playback, ManualTools::default()));
        Ok(())
    }

    pub fn stop_playback(&mut self) -> Result<(), String> {
        if let Some((playback, mut tools)) = self.playback.take() {
            playback.release(&mut self.core, &mut tools)?;
            self.tools.resume();
        }
        Ok(())
    }
    /// Reuse the current device and surface, swap only after the new core is ready.
    pub fn apply(&mut self, plan: DocumentRecipe, profile: &[Command]) -> Result<(), String> {
        let mut next = build_core(
            self.core.device.clone(),
            self.core.queue.clone(),
            self.config.format,
            self.hdr_headroom,
            plan,
            [self.config.width, self.config.height],
            self.bench.enabled(),
        )?;
        next.apply_commands(profile)?;
        self.festival = festival(next.recipe_id())?;
        self.tier = next.active_grid().expect("scène préparée").tier;
        self.home = next.get_camera_pose();
        self.orbit = orbit_of(&self.home);
        self.core = LiveCore(Arc::new(next));
        self.tools = ManualTools::default();
        self.clock.restart(self.tier);
        self.last = None;
        Ok(())
    }
    pub fn apply_studio_commands(&mut self, commands: &[Command]) -> Result<(), String> {
        let selection = match commands.first() {
            Some(Command::RecipeDocument { document, .. } | Command::Decor { document, .. }) => {
                Some(document)
            }
            _ => None,
        };
        let rebuilt = selection.is_some() || matches!(commands.first(), Some(Command::Grid { .. }));
        let home = selection
            .map(|document| match commands.first() {
                Some(Command::Decor { id, .. }) => flame_core::scene::studio_decors()
                    .iter()
                    .find(|decor| decor.id == *id)
                    .map(|decor| decor.camera.clone())
                    .ok_or_else(|| format!("Décor inconnu : {id}")),
                _ => {
                    let preset = document["preset"].as_str().ok_or("Recette requise")?;
                    let camera = flame_core::recipe::native(preset)?.camera;
                    serde_json::from_value(camera).map_err(|error| error.to_string())
                }
            })
            .transpose()?;
        let was_basic = self.core.is_basic();
        self.core.apply_commands(commands)?;
        self.tier = self.core.active_grid().ok_or("Scène active requise")?.tier;
        if let Some(home) = home {
            self.home = home;
        }
        if rebuilt {
            self.tools = ManualTools::default();
        } else if was_basic != self.core.is_basic() {
            self.tools.reset(&mut self.core)?;
        } else if commands
            .iter()
            .any(|command| matches!(command, Command::PlacePaddle { .. } | Command::RemovePaddle))
        {
            self.tools.paddle_target = None;
        }
        if commands
            .iter()
            .any(|command| matches!(command, Command::Camera { .. }))
        {
            self.orbit = orbit_of(&self.core.get_camera_pose());
            self.tools.reset_corridor_view();
        }
        if rebuilt || was_basic != self.core.is_basic() {
            self.festival = festival(self.core.recipe_id())?;
            self.orbit = orbit_of(&self.core.get_camera_pose());
            self.clock.restart(self.tier);
            self.last = None;
            if self.core.is_basic() {
                self.trace = None;
            }
        }
        Ok(())
    }
    pub fn render(
        &mut self,
        window: &Window,
        document: &flame_core::document::SceneDocument,
    ) -> Option<String> {
        #[cfg(test)]
        if self.presentation.is_none() {
            return None;
        }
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
            let presentation = self.presentation.as_ref().expect("native surface");
            presentation
                .view
                .setFrameSize(objc2_foundation::NSSize::new(width as f64, height as f64));
            presentation.layer.setContentsScale(scale as f64);
            self.config.width = w;
            self.config.height = h;
            presentation
                .surface
                .configure(&self.core.device, &self.config);
            self.core.resize(w, h).expect("resize");
        }
        // Fixed 1/60 s steps from the measured interval (FlameCore.ts clock).
        let steps = if self.paused {
            0
        } else {
            self.clock.advance(interval.unwrap_or(0.))
        };
        if self.bench.tracing() && self.core.is_basic() {
            self.trace = None;
            self.bench
                .block("Les horodatages du volume sont indisponibles en Basique".into());
        }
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
        let mut tool_error = if !self.bench.enabled() && document.preset() == "couloir" {
            self.tools
                .walk_in_corridor(&mut self.core, interval.unwrap_or(0.).clamp(0., 0.1))
                .err()
        } else {
            None
        };
        for s in 0..steps {
            if let Some(session) = &mut self.festival
                && let Some(timed) = session.tick(self.core.simulation_step())
                && let Err(error) = self.core.apply_commands(&[timed.command])
            {
                eprintln!("Festival : {error}");
                self.festival = None;
            }
            if !self.bench.enabled()
                && let Err(error) = self.step_studio(document)
            {
                tool_error = Some(error);
                let _ = self.stop_playback();
                let _ = self.tools.reset(&mut self.core);
                self.audio.stop();
            }
            let writes = sample.map(|index| self.trace.as_ref().unwrap().step_writes(index, s));
            self.core.step_with_timestamps(writes);
        }
        let acquire_start = Instant::now();
        let surface = &self.presentation.as_ref().expect("native surface").surface;
        let frame = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame)
            | wgpu::CurrentSurfaceTexture::Suboptimal(frame) => frame,
            status => {
                let name = format!("{status:?}");
                if matches!(
                    status,
                    wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated
                ) {
                    surface.configure(&self.core.device, &self.config);
                }
                if !self.skip_status.contains_key(&name) {
                    eprintln!("C131 surface skipped: {name}");
                }
                *self.skip_status.entry(name).or_default() += 1;
                self.skipped += 1;
                self.end_trace_frame(sample);
                return tool_error;
            }
        };
        let acquire = acquire_start.elapsed().as_secs_f64() * 1000.;
        let view = frame.texture.create_view(&Default::default());
        if let Some(index) = sample {
            self.trace.as_mut().unwrap().mark(index, steps, &self.core);
        }
        if self.config.format == wgpu::TextureFormat::Rgba16Float {
            let shown = self.presentation.as_ref().expect("native surface");
            let info = shown.surface.display_hdr_info(&shown.adapter);
            self.hdr_headroom = flame_core::context::display_headroom(&info).1;
            self.core.set_hdr_headroom(self.hdr_headroom);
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
        tool_error
    }

    fn step_studio(
        &mut self,
        document: &flame_core::document::SceneDocument,
    ) -> Result<(), String> {
        if let Some((playback, tools)) = &mut self.playback
            && !playback.step(&mut self.core, tools, self.audio.latest())?
        {
            self.stop_playback()?;
        }
        let scripted_tools = self.playback.as_mut().map(|(_, tools)| tools);
        let boom = scripted_tools
            .as_deref()
            .unwrap_or(&self.tools)
            .explosion_pending();
        let jet = self.tools.step(&mut self.core, document, scripted_tools)?;
        if self.audio.enabled() {
            let fire = self
                .core
                .simulation_step()
                .is_multiple_of(6)
                .then(|| self.core.studio_fire_activity());
            self.audio.publish(fire, jet, boom);
        }
        Ok(())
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
                "grid": benchmark_grid(&self.core),
                "settings": self.core.settings(),
                "camera": self.core.get_camera_pose(),
                "recipe": self.core.recipe_id(),
                "per_frame_cpu_copies": 0,
                "per_frame_readbacks": 0,
            }),
        );
    }
}
fn benchmark_grid(core: &Core) -> Option<&flame_core::grid::Grid> {
    core.volumetric().map(|volume| &volume.grid)
}

impl Drop for NativeViewport {
    fn drop(&mut self) {
        // Idempotent: Core::dispose and removeFromSuperview tolerate repeats.
        if let Some(core) = Arc::get_mut(&mut self.core.0) {
            core.dispose();
        }
        if let Some(presentation) = &self.presentation {
            presentation.view.removeFromSuperview();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{DocumentRecipe, FORMAT, ManualTools, benchmark_grid};
    use flame_core::{
        context,
        grid::Tier,
        recipe,
        session::{Command, StudioView},
        sim::Core,
    };
    use serde_json::json;

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn basic_viewport_report_omits_the_volumetric_grid() {
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let recipe = recipe::native("bois").unwrap();
        let grid = recipe.grid(Tier::S);
        let document = json!({
            "version": 1, "preset": "bois", "tier": "S", "camera": recipe.camera,
            "combustion": {}, "flow": {}, "render": {}
        });
        let mut core = Core::with_native_grid(device, queue, FORMAT, recipe, grid).unwrap();
        core.apply_commands(&[Command::RecipeDocument {
            document,
            profile: "fluid".into(),
        }])
        .unwrap();
        assert_eq!(benchmark_grid(&core).unwrap().tier, Tier::S);
        core.apply_commands(&[Command::Profile { id: "basic".into() }])
            .unwrap();
        core.frame(None, true, true, None);
        assert!(core.is_basic());
        assert_eq!(json!(benchmark_grid(&core)), serde_json::Value::Null);
        assert_eq!(core.active_grid().unwrap().tier, Tier::S);
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn c145b_studio_wind_and_tools_metal() {
        use crate::{
            controls,
            input::{Metal, Piece, Tool, aim},
            wind::{Change, Preset, Wind},
        };
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let initial = controls::default_document("brasier", Tier::S, None).unwrap();
        let plan = DocumentRecipe::prepare(&initial).unwrap();
        let mut core =
            Core::with_native_grid(device, queue, FORMAT, plan.recipe, plan.grid).unwrap();
        core.resize(192, 144).unwrap();
        core.apply_commands(&[Command::RecipeDocument {
            document: initial.value().clone(),
            profile: "fluid".into(),
        }])
        .unwrap();
        let (storm, wind) = Wind::read(&initial, None)
            .change(Change::Preset(Preset::Storm), &initial)
            .unwrap();
        let apply_wind = |core: &mut Core, document: &flame_core::document::SceneDocument| {
            core.apply_commands(&[Command::Wind {
                document: document.value().clone(),
            }])
            .unwrap();
        };
        apply_wind(&mut core, &storm);
        let steady = core.effective_studio_wind().unwrap();
        assert_eq!(
            steady,
            serde_json::from_value::<[f64; 3]>(storm.value()["flow"]["wind"].clone()).unwrap()
        );
        for _ in 0..15 {
            core.step();
        }
        assert_ne!(core.effective_studio_wind().unwrap(), steady);
        let (calm, _) = wind.change(Change::Preset(Preset::Calm), &storm).unwrap();
        apply_wind(&mut core, &calm);
        assert_eq!(core.effective_studio_wind(), Some([0.; 3]));

        let part = Piece {
            metal: Metal::Bar,
            target: [0., 0.6, 0.],
            angle: 0.,
        };
        core.apply_commands(&[part.place()]).unwrap();
        let (start, _) = core.studio_paddle_pose().unwrap();
        let camera = core.studio_camera().unwrap();
        let direction = flame_core::render::camera::normalize(flame_core::render::camera::sub(
            start,
            camera.pose.position,
        ));
        assert!(core.studio_paddle_hit(direction, true).is_some());
        assert!(
            core.apply_commands(&[Command::Profile { id: "basic".into() }])
                .is_err()
        );
        let target = [start[0] + 0.005, start[1], start[2]];
        let mut tools = ManualTools::default();
        tools.paddle_target = Some(Piece { target, ..part });
        let aim = aim(&core, [0., 0.], Tool::Water, &initial).unwrap();
        tools.press(Tool::Water, aim);
        for _ in 0..16 {
            tools.step(&mut core, &initial, None).unwrap();
            core.step();
        }
        assert!(core.studio_paddle_at(target, part.angle));
        assert!(tools.paddle_target.is_none());
        tools.release(false);
        for _ in 0..12 {
            tools.step(&mut core, &initial, None).unwrap();
            core.step();
        }
        core.apply_commands(&[Command::RemovePaddle]).unwrap();
        assert!(core.studio_paddle_pose().is_none());
        core.reset();
        core.apply_commands(&[Command::Profile { id: "basic".into() }])
            .unwrap();
        apply_wind(&mut core, &storm);
        for _ in 0..15 {
            core.step();
        }
        assert_ne!(core.effective_studio_wind().unwrap(), steady);
        apply_wind(&mut core, &calm);
        assert_eq!(core.effective_studio_wind(), Some([0.; 3]));
        core.device
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
    }
}
