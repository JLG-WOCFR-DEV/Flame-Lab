//! Surface Metal wgpu attachée à la vue native `gpui-fast` et pilotant `flame_core::sim::Core`.
//! Intègre les 3 packs : Cinéma (AgX + Halation), Variété (Tornade/Chalumeau/Explosion + Poudre),
//! et Écrins/Météo (Lune/Pierre/Forge + Pluie).

use crate::audio::FireAudio;
use crate::cinema::{Ambience, CinemaPass};
use crate::recipes_extra;
use flame_core::{
    bar::PaddleShape,
    grid::Tier,
    render::{CameraPose, decor_light::DecorLightMode},
    scene::CoreScene,
    session::{Command, Playback, Score, Session, SpellAim, SpellId},
    sim::{Core, export_photo},
    species::Palette,
};
use serde::Serialize;
use serde_json::{Value, json};
use std::{fs::File, io::BufWriter, path::Path, time::Instant};

pub const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Bgra8Unorm;
const FIXED_DT: f64 = 1.0 / 60.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum ToolMode {
    #[default]
    Orbit,
    Water,
    Bellows,
    Paddle,
    Powder,
}

impl ToolMode {
    pub fn from_str(id: &str) -> Self {
        match id {
            "water" => Self::Water,
            "bellows" => Self::Bellows,
            "paddle" => Self::Paddle,
            "powder" => Self::Powder,
            _ => Self::Orbit,
        }
    }
}

pub fn parse_tier(id: &str) -> Tier {
    match id {
        "S" | "s" => Tier::S,
        "L" | "l" => Tier::L,
        _ => Tier::M,
    }
}

pub fn parse_palette(id: &str) -> Palette {
    match id {
        "copper" => Palette::Copper,
        "strontium" => Palette::Strontium,
        "potassium" => Palette::Potassium,
        "sodium" => Palette::Sodium,
        "magnesium" => Palette::Magnesium,
        "lycopodium" => Palette::Lycopodium,
        _ => Palette::Neutral,
    }
}

pub fn parse_spell(id: &str) -> Option<SpellId> {
    match id {
        "boule" => Some(SpellId::Boule),
        "mur" => Some(SpellId::Mur),
        "cercle" => Some(SpellId::Cercle),
        "tourbillon" => Some(SpellId::Tourbillon),
        "souffle" => Some(SpellId::Souffle),
        "etouffement" => Some(SpellId::Etouffement),
        _ => None,
    }
}

fn festival_session(id: &str) -> Option<Session> {
    (id == "festival")
        .then(|| Score::festival().ok().map(|s| Session::new(s, Playback::Loop)))
        .flatten()
}

#[derive(Clone, Copy, Debug)]
struct Orbit {
    yaw: f64,
    pitch: f64,
    distance: f64,
    target: [f64; 3],
    fov: f64,
}

impl Orbit {
    fn from_pose(pose: &CameraPose) -> Self {
        let d = [0, 1, 2].map(|i| pose.position[i] - pose.target[i]);
        let distance = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(0.25);
        Self {
            yaw: d[0].atan2(d[2]),
            pitch: (d[1] / distance).clamp(-1.0, 1.0).asin(),
            distance,
            target: pose.target,
            fov: pose.fov,
        }
    }

    fn to_pose(self) -> CameraPose {
        let cp = self.pitch.cos();
        CameraPose {
            position: [
                self.target[0] + self.distance * cp * self.yaw.sin(),
                self.target[1] + self.distance * self.pitch.sin(),
                self.target[2] + self.distance * cp * self.yaw.cos(),
            ],
            target: self.target,
            fov: self.fov,
        }
    }

    fn forward(self) -> [f64; 3] {
        let pose = self.to_pose();
        let d = [0, 1, 2].map(|i| pose.target[i] - pose.position[i]);
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-6);
        [d[0] / len, d[1] / len, d[2] / len]
    }
}

pub struct FlameViewport {
    // Ordre de Drop : `core` et `cinema_pass` avant `surface`.
    pub core: Core,
    cinema_pass: CinemaPass,
    surface: wgpu::Surface<'static>,
    adapter: wgpu::Adapter,
    config: wgpu::SurfaceConfiguration,
    pub adapter_name: String,
    pub backend_name: String,
    pub playing: bool,
    pub step_once: bool,
    pub speed: f64,
    pub profile: String,
    pub recipe_key: String,
    pub tool: ToolMode,
    pub palette: Palette,
    pub ambience: Ambience,
    pub cinema_enabled: bool,
    pub rain_enabled: bool,
    pub tier: Tier,
    pub last_frame_ms: f64,
    decor_light: DecorLightMode,
    festival: Option<Session>,
    audio: FireAudio,
    paddle_active: bool,
    powder_active: bool,
    detonation_ticks: u32,
    rain_rng: u64,
    started_at: Instant,
    accumulator: f64,
    last_tick: Option<Instant>,
    home: CameraPose,
    orbit: Orbit,
}

impl FlameViewport {
    /// Attache `wgpu::Surface` à la `NSView` fournie par `WindowCompositionSurface` (gpui-fast).
    ///
    /// # Safety
    /// `ns_view_ptr` doit provenir de `MacNativeSurface` et rester vivant tant que `FlameViewport` existe.
    #[cfg(target_os = "macos")]
    pub unsafe fn attach_ns_view(
        ns_view_ptr: usize,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        use raw_window_handle::{
            AppKitDisplayHandle, AppKitWindowHandle, RawDisplayHandle, RawWindowHandle,
        };
        use std::{ffi::c_void, ptr::NonNull};

        let ns_view = NonNull::new(ns_view_ptr as *mut c_void)
            .ok_or_else(|| "handle NSView nul".to_string())?;
        let raw_window_handle = RawWindowHandle::AppKit(AppKitWindowHandle::new(ns_view));
        let raw_display_handle = RawDisplayHandle::AppKit(AppKitDisplayHandle::new());
        unsafe { Self::attach_raw_handles(raw_display_handle, raw_window_handle, width, height) }
    }

    /// Attache `wgpu::Surface` aux handles bruts (Wayland/X11/AppKit).
    ///
    /// # Safety
    /// Les handles doivent rester valides tant que `FlameViewport` existe.
    pub unsafe fn attach_raw_handles(
        raw_display_handle: raw_window_handle::RawDisplayHandle,
        raw_window_handle: raw_window_handle::RawWindowHandle,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let surface = unsafe {
            instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::RawHandle {
                raw_display_handle: Some(raw_display_handle),
                raw_window_handle,
            })
        }
        .map_err(|e| format!("create_surface_unsafe : {e}"))?;

        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            ..Default::default()
        }))
        .map_err(|e| format!("request_adapter : {e}"))?;

        let info = adapter.get_info();
        let required_features =
            wgpu::Features::FLOAT32_FILTERABLE | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY);
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("flame-nsh-viewport"),
            required_features,
            required_limits: adapter.limits(),
            memory_hints: wgpu::MemoryHints::Performance,
            trace: wgpu::Trace::Off,
            experimental_features: wgpu::ExperimentalFeatures::disabled(),
        }))
        .map_err(|e| format!("request_device : {e}"))?;

        let caps = surface.get_capabilities(&adapter);
        let hdr = flame_core::context::negotiate_hdr_surface(&surface, &adapter, FORMAT);
        let format = hdr.format;
        let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::Mailbox) {
            wgpu::PresentMode::Mailbox
        } else {
            wgpu::PresentMode::Fifo
        };
        let w = width.max(1);
        let h = height.max(1);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: w,
            height: h,
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode: wgpu::CompositeAlphaMode::Opaque,
            view_formats: vec![],
            color_space: hdr.color_space,
        };
        surface.configure(&device, &config);

        let cinema_pass = CinemaPass::new(&device, format, w, h);
        let initial = recipes_extra::load_recipe("bois")?;
        let grid = initial.grid(Tier::M);
        let mut core = Core::with_native_grid(device, queue, format, initial, grid)?;
        core.set_hdr_headroom(hdr.headroom);
        Self::attach_scene(&mut core)?;
        let _ = core.set_decor_light(DecorLightMode::Field);
        core.resize(w, h)?;
        let _ = core.set_render_profile("balanced");
        let _ = core.set_heat_haze_profile("balanced", None, false);
        let _ = core.set_render_params(&json!({ "sharpen": 0.45 }));

        let home = core.get_camera_pose();
        let orbit = Orbit::from_pose(&home);

        Ok(Self {
            core,
            cinema_pass,
            surface,
            adapter,
            config,
            adapter_name: info.name,
            backend_name: format!("{:?}", info.backend),
            playing: true,
            step_once: false,
            speed: 1.0,
            profile: "balanced".into(),
            recipe_key: "bois".into(),
            tool: ToolMode::Orbit,
            palette: Palette::Neutral,
            ambience: Ambience::Studio,
            cinema_enabled: true,
            rain_enabled: false,
            tier: Tier::M,
            last_frame_ms: 0.0,
            decor_light: DecorLightMode::Field,
            festival: None,
            audio: FireAudio::new(),
            paddle_active: false,
            powder_active: false,
            detonation_ticks: 0,
            rain_rng: 0x1234_5678_9abc_def0,
            started_at: Instant::now(),
            accumulator: 0.0,
            last_tick: None,
            home,
            orbit,
        })
    }

    fn attach_scene(core: &mut Core) -> Result<(), String> {
        if let Ok(v) = core.volumetric_mut() {
            v.scene = Some(CoreScene::new(
                &v.device,
                &v.queue,
                v.recipe_id(),
                v.render.size(),
            )?);
            v.bind_scene()?;
        }
        Ok(())
    }

    fn rebuild_core(&mut self, recipe_id: &str, tier: Tier) {
        self.release_tools();
        let Ok(next_recipe) = recipes_extra::load_recipe(recipe_id) else {
            return;
        };
        let grid = next_recipe.grid(tier);
        let device = self.core.device.clone();
        let queue = self.core.queue.clone();
        let format = self.config.format;
        if let Ok(mut next) = Core::with_native_grid(device, queue, format, next_recipe, grid) {
            let _ = Self::attach_scene(&mut next);
            let _ = next.set_decor_light(self.decor_light);
            let _ = next.resize(self.config.width, self.config.height);
            let _ = next.set_render_profile(&self.profile);
            let _ = next.set_heat_haze_profile(&self.profile, None, false);
            if recipe_id == "tornade" {
                let _ = next.set_ember_rate(2.4);
            }
            if self.cinema_enabled {
                let _ = next.set_render_params(&json!({ "sharpen": 0.45 }));
            }
            let pose = next.get_camera_pose();
            self.core.dispose();
            self.core = next;
            self.tier = tier;
            self.recipe_key = recipe_id.to_owned();
            self.festival = festival_session(recipe_id);
            self.detonation_ticks = if recipe_id == "explosion" { 18 } else { 0 };
            self.home = pose.clone();
            self.orbit = Orbit::from_pose(&pose);
            self.accumulator = 0.0;
            self.apply_palette_to_sources(self.palette);
        }
    }

    pub fn set_recipe(&mut self, id: &str) {
        if self.recipe_key == id {
            return;
        }
        self.rebuild_core(id, self.tier);
    }

    pub fn set_tier(&mut self, id: &str) {
        let next = parse_tier(id);
        if self.tier == next {
            return;
        }
        let recipe_id = self.recipe_key.clone();
        self.rebuild_core(&recipe_id, next);
    }

    pub fn set_profile(&mut self, id: &str) {
        if self.profile == id {
            return;
        }
        if self.core.set_render_profile(id).is_ok() {
            self.profile = id.to_owned();
            let _ = self.core.set_heat_haze_profile(id, None, false);
        }
    }

    pub fn set_tool(&mut self, id: &str) {
        let next = ToolMode::from_str(id);
        if self.tool == next {
            return;
        }
        self.release_tools();
        self.tool = next;
    }

    pub fn set_palette(&mut self, id: &str) {
        let next = parse_palette(id);
        self.palette = next;
        if self.tool != ToolMode::Powder {
            self.apply_palette_to_sources(next);
        }
    }

    pub fn set_ambience(&mut self, id: &str) {
        self.ambience = Ambience::from_str(id);
    }

    pub fn detonate(&mut self) {
        self.detonation_ticks = 18;
    }

    fn apply_palette_to_sources(&mut self, palette: Palette) {
        let ids: Vec<String> = self
            .core
            .volumetric()
            .map(|v| v.source_palettes().map(|(id, _)| id.to_owned()).collect())
            .unwrap_or_default();
        if ids.is_empty() {
            return;
        }
        let commands: Vec<Command> = ids
            .into_iter()
            .map(|id| Command::SourcePalette { id, palette })
            .collect();
        let _ = self.core.apply_commands(&commands);
    }

    pub fn cast_spell(&mut self, id: &str) -> Result<(), String> {
        let spell = parse_spell(id).ok_or_else(|| format!("sort inconnu : {id}"))?;
        let pose = self.orbit.to_pose();
        let aim = SpellAim {
            origin: pose.position,
            point: pose.target,
        };
        self.core
            .apply_commands(&[Command::CastSpell { id: spell, aim }])
    }

    pub fn apply_tool_ndc(&mut self, ndc: [f64; 2]) {
        let Some(point) = self.core.pick_world(ndc) else {
            return;
        };
        match self.tool {
            ToolMode::Orbit => {}
            ToolMode::Water => {
                let _ = self.core.water_at(Some(point));
            }
            ToolMode::Bellows => {
                let _ = self.core.blow_at(Some(point), self.orbit.forward());
            }
            ToolMode::Paddle => {
                let angle = self.orbit.yaw;
                if self.paddle_active {
                    let _ = self.core.move_paddle(point, angle);
                } else if self
                    .core
                    .place_paddle(PaddleShape::Paddle, point, angle)
                    .is_ok()
                {
                    self.paddle_active = true;
                }
            }
            ToolMode::Powder => {
                if let Some(brush) = recipes_extra::chemical_brush(point) {
                    let palette = if self.palette == Palette::Neutral {
                        Palette::Copper
                    } else {
                        self.palette
                    };
                    if self.core.set_tool_brushes(&[brush]).is_ok() {
                        self.powder_active = true;
                        let _ = self.core.apply_commands(&[Command::SourcePalette {
                            id: "poudre-chimique".into(),
                            palette,
                        }]);
                    }
                }
            }
        }
    }

    pub fn release_tools(&mut self) {
        let _ = self.core.water_at(None);
        let _ = self.core.blow_at(None, self.orbit.forward());
        if self.paddle_active {
            let _ = self.core.remove_paddle();
            self.paddle_active = false;
        }
        if self.powder_active {
            let _ = self.core.set_tool_brushes(&[]);
            self.powder_active = false;
        }
    }

    pub fn apply_settings_json(&mut self, raw: &str) {
        let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) else {
            return;
        };
        let wind_x = map.get("windX").and_then(Value::as_f64);
        let wind_z = map.get("windZ").and_then(Value::as_f64);
        if wind_x.is_some() || wind_z.is_some() {
            let mut sim_patch = serde_json::Map::new();
            sim_patch.insert(
                "wind".into(),
                json!([wind_x.unwrap_or(0.0), 0.0, wind_z.unwrap_or(0.0)]),
            );
            let _ = self.core.set_simulation_params(&Value::Object(sim_patch));
        }

        let mut render_patch = serde_json::Map::new();
        if let Some(v) = map.get("exposure").and_then(Value::as_f64) {
            render_patch.insert("exposure".into(), json!(v));
        }
        if let Some(v) = map.get("multiScatter").and_then(Value::as_f64) {
            render_patch.insert("multiScatter".into(), json!(v));
        }
        if let Some(v) = map.get("detailStrength").and_then(Value::as_f64) {
            render_patch.insert("detailStrength".into(), json!(v));
        }
        if let Some(v) = map.get("sharpen").and_then(Value::as_f64) {
            render_patch.insert("sharpen".into(), json!(v));
        }
        if !render_patch.is_empty() {
            let _ = self.core.set_render_params(&Value::Object(render_patch));
        }
        if let Some(rate) = map.get("emberRate").and_then(Value::as_f64) {
            let _ = self.core.set_ember_rate(rate);
        }

        if let Some(haze) = map.get("heatHaze").and_then(Value::as_bool) {
            let mode = if haze { None } else { Some("off") };
            let _ = self.core.set_heat_haze_profile(&self.profile, mode, false);
        }

        if let Some(mode_str) = map.get("decorLight").and_then(Value::as_str) {
            let mode = match mode_str {
                "point" => DecorLightMode::Point,
                _ => DecorLightMode::Field,
            };
            if self.decor_light != mode {
                self.decor_light = mode;
                let _ = self.core.set_decor_light(mode);
            }
        }

        if let Some(enabled) = map.get("audioEnabled").and_then(Value::as_bool) {
            self.audio.set_enabled(enabled);
        }
        if let Some(vol) = map.get("audioVolume").and_then(Value::as_f64) {
            self.audio.set_volume(vol as f32);
        }
    }

    pub fn orbit(&mut self, dx: f32, dy: f32) {
        self.orbit.yaw -= f64::from(dx) * 0.0065;
        self.orbit.pitch = (self.orbit.pitch + f64::from(dy) * 0.0055).clamp(-1.35, 1.35);
        let _ = self.core.set_camera_pose(self.orbit.to_pose());
    }

    pub fn zoom(&mut self, delta: f32) {
        let factor = (1.0 + f64::from(delta) * 0.0018).clamp(0.75, 1.35);
        self.orbit.distance = (self.orbit.distance * factor).clamp(0.45, 24.0);
        let _ = self.core.set_camera_pose(self.orbit.to_pose());
    }

    pub fn reset_camera(&mut self) {
        self.orbit = Orbit::from_pose(&self.home);
        let _ = self.core.set_camera_pose(self.home.clone());
    }

    pub fn reset(&mut self) {
        self.release_tools();
        self.core.reset();
        self.festival = festival_session(&self.recipe_key);
        self.detonation_ticks = if self.recipe_key == "explosion" { 18 } else { 0 };
        self.accumulator = 0.0;
    }

    /// Exporte l’image courante (volumique ou Basique) en PNG RGBA sur disque.
    pub fn export_photo_png(&self, path: &Path) -> Result<String, String> {
        let (size, readback) = export_photo(&self.core)?;
        write_readback_png(&self.core.device, size, readback, path)?;
        Ok(path.display().to_string())
    }

    fn tick_dynamic_fx(&mut self) {
        // 1. Partition Festival (C124)
        if let Some(session) = self.festival.as_mut() {
            let step = self.core.simulation_step();
            if let Some(timed) = session.tick(step) {
                let _ = self.core.apply_commands(&[timed.command]);
            }
        }
        // 2. Impulsion Détonation (Pack 2)
        if self.detonation_ticks > 0 {
            let phase = (18 - self.detonation_ticks) as f64 / 18.0;
            let brushes = recipes_extra::detonation_brushes(phase);
            let _ = self.core.apply_commands(&[Command::ShowBrushes { brushes }]);
            self.detonation_ticks -= 1;
            if self.detonation_ticks == 0 {
                let _ = self
                    .core
                    .apply_commands(&[Command::ShowBrushes { brushes: Vec::new() }]);
            }
        }
        // 3. Pluie physique sur Brasier (vapeur de trempe intermittente)
        if self.rain_enabled && self.core.recipe_id() == "brasier" && self.tool != ToolMode::Water {
            let mut x = self.rain_rng;
            x ^= x >> 12;
            x ^= x << 25;
            x ^= x >> 27;
            self.rain_rng = x;
            if (x & 7) == 0 {
                let rx = (((x >> 8) & 0xff) as f64 / 255.0 - 0.5) * 0.7;
                let rz = (((x >> 16) & 0xff) as f64 / 255.0 - 0.5) * 0.7;
                let _ = self.core.water_at(Some([rx, 0.12, rz]));
            } else {
                let _ = self.core.water_at(None);
            }
        }
    }

    pub fn resize_and_draw(&mut self, width: u32, height: u32) {
        let w = width.max(1);
        let h = height.max(1);
        if self.config.width != w || self.config.height != h {
            self.config.width = w;
            self.config.height = h;
            if let Ok(v) = self.core.volumetric_mut() {
                self.surface.configure(&v.device, &self.config);
            } else {
                self.surface.configure(&self.core.device, &self.config);
            }
            self.cinema_pass.ensure_size(&self.core.device, w, h);
            let _ = self.core.resize(w, h);
        }

        let t0 = Instant::now();
        let dt = self
            .last_tick
            .replace(t0)
            .map_or(FIXED_DT, |prev| t0.duration_since(prev).as_secs_f64().min(0.1));

        let mut steps_to_run = 0u32;
        if self.step_once {
            self.step_once = false;
            steps_to_run = 1;
        } else if self.playing {
            let speed = self.speed.clamp(0.02, 4.0);
            self.accumulator = (self.accumulator + dt * speed).min(FIXED_DT * 4.0);
            while self.accumulator >= FIXED_DT && steps_to_run < 4 {
                self.accumulator -= FIXED_DT;
                steps_to_run += 1;
            }
        }

        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(f)
            | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
            wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.core.device, &self.config);
                return;
            }
            _ => return,
        };
        let swap_view = frame.texture.create_view(&Default::default());
        let use_post =
            self.cinema_enabled || self.ambience != Ambience::Studio || self.rain_enabled;

        if steps_to_run > 0 {
            for _ in 0..(steps_to_run - 1) {
                self.tick_dynamic_fx();
                self.core.step();
            }
            self.tick_dynamic_fx();
        }

        let target_view: &wgpu::TextureView = if use_post {
            self.cinema_pass.input_view()
        } else {
            &swap_view
        };
        if self.config.format == wgpu::TextureFormat::Rgba16Float {
            let info = self.surface.display_hdr_info(&self.adapter);
            self.core
                .set_hdr_headroom(flame_core::context::display_headroom(&info).1);
        }
        self.core
            .frame(None, steps_to_run > 0, false, Some(target_view));

        if use_post {
            let elapsed = self.started_at.elapsed().as_secs_f32();
            self.cinema_pass.render(
                &self.core.device,
                &self.core.queue,
                &swap_view,
                elapsed,
                if self.cinema_enabled { 0.85 } else { 0.0 },
                if self.cinema_enabled { 0.75 } else { 0.0 },
                self.ambience,
                if self.rain_enabled { 1.0 } else { 0.0 },
            );
        }

        self.core.queue.present(frame);
        self.audio
            .update(self.playing, self.speed, self.core.studio_fire_activity());
        self.last_frame_ms = t0.elapsed().as_secs_f64() * 1000.0;
    }
}

#[derive(Serialize)]
pub struct BenchRow {
    pub recipe: String,
    pub profile: String,
    pub width: u32,
    pub height: u32,
    pub p50_ms: f64,
    pub p95_ms: f64,
    pub fps_p50: f64,
}

#[derive(Serialize)]
pub struct BenchReport {
    pub adapter: String,
    pub backend: String,
    pub rows: Vec<BenchRow>,
}

/// Mesure hors écran sur Metal (simulation + rendu, zéro readback dans la boucle).
pub fn run_headless_metal_bench() -> Result<BenchReport, String> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .map_err(|e| format!("request_adapter : {e}"))?;
    let info = adapter.get_info();
    let required_features =
        wgpu::Features::FLOAT32_FILTERABLE | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY);
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("flame-nsh-bench"),
        required_features,
        required_limits: adapter.limits(),
        memory_hints: wgpu::MemoryHints::Performance,
        trace: wgpu::Trace::Off,
        experimental_features: wgpu::ExperimentalFeatures::disabled(),
    }))
    .map_err(|e| format!("request_device : {e}"))?;

    let (w, h) = (960u32, 600u32);
    let mut rows = Vec::new();

    for recipe_id in ["bois", "brasier"] {
        let rec = recipes_extra::load_recipe(recipe_id)?;
        let grid = rec.grid(Tier::M);
        let mut core = Core::with_native_grid(device.clone(), queue.clone(), FORMAT, rec, grid)?;
        if let Ok(v) = core.volumetric_mut() {
            v.scene = Some(CoreScene::new(&v.device, &v.queue, v.recipe_id(), [w, h])?);
            v.bind_scene()?;
        }
        core.resize(w, h)?;
        for profile in ["fluid", "balanced", "detailed", "ultra"] {
            let _ = core.set_render_profile(profile)?;
            for _ in 0..15 {
                core.frame(None, true, false, None);
            }
            let _ = device.poll(wgpu::PollType::wait_indefinitely());

            let mut samples = Vec::with_capacity(30);
            for _ in 0..30 {
                let t0 = Instant::now();
                core.frame(None, true, false, None);
                let _ = device.poll(wgpu::PollType::wait_indefinitely());
                samples.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            samples.sort_by(|a, b| a.total_cmp(b));
            let p50 = samples[samples.len() / 2];
            let p95 = samples[(samples.len() * 95 / 100).min(samples.len() - 1)];
            rows.push(BenchRow {
                recipe: recipe_id.into(),
                profile: profile.into(),
                width: w,
                height: h,
                p50_ms: p50,
                p95_ms: p95,
                fps_p50: if p50 > 0.0 { 1000.0 / p50 } else { 0.0 },
            });
        }
        core.dispose();
    }

    Ok(BenchReport {
        adapter: info.name,
        backend: format!("{:?}", info.backend),
        rows,
    })
}

pub fn write_readback_png(
    device: &wgpu::Device,
    size: [u32; 2],
    readback: flame_core::field::Readback,
    path: &Path,
) -> Result<(), String> {
    let [width, height] = size;
    let slice = readback.buffer.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv()
        .map_err(|e| format!("recv : {e}"))?
        .map_err(|e| format!("map : {e}"))?;
    let mapped = slice
        .get_mapped_range()
        .map_err(|e| format!("map range : {e}"))?;
    let stride = (((width * 4) + 255) / 256 * 256) as usize;
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height as usize {
        let row = &mapped[y * stride..y * stride + (width * 4) as usize];
        for px in row.chunks_exact(4) {
            rgba.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
        }
    }
    drop(mapped);
    readback.buffer.unmap();

    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let file = File::create(path).map_err(|e| format!("create {} : {e}", path.display()))?;
    let mut encoder = png::Encoder::new(BufWriter::new(file), width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .map_err(|e| format!("png header : {e}"))?
        .write_image_data(&rgba)
        .map_err(|e| format!("png data : {e}"))?;
    Ok(())
}

/// Rendu hors écran sur Metal pour les tests d’intégration natifs.
#[cfg(test)]
pub fn render_flame_offscreen(
    recipe_id: &str,
    width: u32,
    height: u32,
    steps: u32,
) -> Result<Vec<u8>, String> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .map_err(|e| format!("request_adapter : {e}"))?;
    let required_features =
        wgpu::Features::FLOAT32_FILTERABLE | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY);
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("flame-nsh-offscreen"),
        required_features,
        required_limits: adapter.limits(),
        memory_hints: wgpu::MemoryHints::Performance,
        trace: wgpu::Trace::Off,
        experimental_features: wgpu::ExperimentalFeatures::disabled(),
    }))
    .map_err(|e| format!("request_device : {e}"))?;

    let rec = recipes_extra::load_recipe(recipe_id)?;
    let grid = rec.grid(Tier::S);
    let mut core = Core::with_native_grid(device, queue, FORMAT, rec, grid)?;
    if let Ok(v) = core.volumetric_mut() {
        v.scene = Some(CoreScene::new(
            &v.device,
            &v.queue,
            v.recipe_id(),
            [width, height],
        )?);
        v.bind_scene()?;
    }
    core.resize(width, height)?;
    let _ = core.set_render_profile("balanced");
    for _ in 0..steps.saturating_sub(1) {
        core.step();
    }
    core.frame(None, steps > 0, true, None);
    let buf = core.volumetric().ok_or("volume absent")?.copy_image();
    let slice = buf.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    let _ = core.device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv()
        .map_err(|e| format!("recv : {e}"))?
        .map_err(|e| format!("map : {e}"))?;
    let mapped = slice
        .get_mapped_range()
        .map_err(|e| format!("map range : {e}"))?;
    let bytes_per_row = ((width * 4 + 255) / 256) * 256;
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height as usize {
        let row = &mapped
            [y * bytes_per_row as usize..y * bytes_per_row as usize + (width * 4) as usize];
        for px in row.chunks_exact(4) {
            rgba.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
        }
    }
    drop(mapped);
    buf.unmap();
    core.dispose();
    Ok(rgba)
}

/// Vérifie hors écran sur Metal : Pack 1 (CinemaPass), Pack 2 (Tornade/Chalumeau/Explosion + Poudre),
/// Pack 3 (Lune + Pluie), outils Brasier, Festival, Arène et export PNG.
#[cfg(test)]
pub fn exercise_tools_and_export_offscreen(png_path: &Path) -> Result<usize, String> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .map_err(|e| format!("request_adapter : {e}"))?;
    let required_features =
        wgpu::Features::FLOAT32_FILTERABLE | (adapter.features() & wgpu::Features::TIMESTAMP_QUERY);
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("flame-nsh-tools-test"),
        required_features,
        required_limits: adapter.limits(),
        memory_hints: wgpu::MemoryHints::Performance,
        trace: wgpu::Trace::Off,
        experimental_features: wgpu::ExperimentalFeatures::disabled(),
    }))
    .map_err(|e| format!("request_device : {e}"))?;

    // Validation CinemaPass (Pack 1 + Pack 3)
    let cinema = CinemaPass::new(&device, FORMAT, 320, 200);
    let out_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("cinema-test-out"),
        size: wgpu::Extent3d {
            width: 320,
            height: 200,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let out_view = out_tex.create_view(&Default::default());

    let mut core = Core::for_recipe(device.clone(), queue.clone(), FORMAT, "brasier", Tier::S)?;
    if let Ok(v) = core.volumetric_mut() {
        v.scene = Some(CoreScene::new(&v.device, &v.queue, v.recipe_id(), [320, 200])?);
        v.bind_scene()?;
    }
    core.resize(320, 200)?;
    let _ = core.set_render_profile("balanced");

    if let Some(pt) = core.pick_world([0.0, 0.0]) {
        core.water_at(Some(pt))?;
        core.step();
        core.water_at(None)?;
        core.blow_at(Some(pt), [0.0, 0.0, -1.0])?;
        core.step();
        core.blow_at(None, [0.0, 0.0, -1.0])?;
    }
    for _ in 0..8 {
        core.step();
    }
    core.frame(None, true, true, Some(cinema.input_view()));
    cinema.render(&device, &queue, &out_view, 1.5, 0.85, 0.75, Ambience::Moonlight, 1.0);
    let (size, readback) = export_photo(&core)?;
    write_readback_png(&core.device, size, readback, png_path)?;
    let bytes = std::fs::metadata(png_path)
        .map_err(|e| format!("metadata : {e}"))?
        .len() as usize;
    core.dispose();

    // Pack 2 : Tornade, Chalumeau, Explosion + pinceau chimique
    for extra in ["tornade", "chalumeau", "explosion"] {
        let rec = recipes_extra::load_recipe(extra)?;
        let grid = rec.grid(Tier::S);
        let mut c = Core::with_native_grid(device.clone(), queue.clone(), FORMAT, rec, grid)?;
        c.resize(320, 200)?;
        if extra == "explosion" {
            let brushes = recipes_extra::detonation_brushes(0.2);
            c.apply_commands(&[Command::ShowBrushes { brushes }])?;
        }
        if let Some(b) = recipes_extra::chemical_brush([0.0, 0.2, 0.0]) {
            c.set_tool_brushes(&[b])?;
        }
        c.frame(None, true, true, None);
        c.dispose();
    }

    // Partition Festival + Arène sort Boule + profil Basique
    let fest_recipe = recipes_extra::load_recipe("festival")?;
    let fest_grid = fest_recipe.grid(Tier::S);
    let mut core = Core::with_native_grid(device.clone(), queue.clone(), FORMAT, fest_recipe, fest_grid)?;
    if let Some(mut session) = festival_session("festival")
        && let Some(timed) = session.tick(0)
    {
        core.apply_commands(&[timed.command])?;
    }
    core.frame(None, true, true, None);
    core.dispose();

    let arene_recipe = recipes_extra::load_recipe("arene")?;
    let arene_grid = arene_recipe.grid(Tier::S);
    let mut core = Core::with_native_grid(device, queue, FORMAT, arene_recipe, arene_grid)?;
    if let Ok(v) = core.volumetric_mut() {
        v.scene = Some(CoreScene::new(&v.device, &v.queue, v.recipe_id(), [320, 200])?);
        v.bind_scene()?;
    }
    core.resize(320, 200)?;
    let pose = core.get_camera_pose();
    core.apply_commands(&[Command::CastSpell {
        id: SpellId::Boule,
        aim: SpellAim {
            origin: pose.position,
            point: pose.target,
        },
    }])?;
    core.frame(None, true, true, None);

    let _ = core.set_render_profile("basic")?;
    core.frame(None, true, false, None);
    core.dispose();
    Ok(bytes)
}
