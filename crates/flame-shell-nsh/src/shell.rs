//! Fenêtre native `gpui-fast` : vue Metal/Vulkan `FlameViewport` sur la couche de base,
//! et interface TSX `ui/App.tsx` (Native Shell 0.8) en `deferred` au-dessus.
//!
//! IMPORTANT : aucun gestionnaire souris sur `root` afin de ne jamais bloquer le hit-testing
//! de `AppView` (`deferred`). Les gestes 3D (orbite, zoom, outils) transitent par la couche
//! scène de `ui/App.tsx` via `viewportRef.command(...)`.

use crate::nsh_host::{self, SharedSlot};
use crate::viewport::{FlameViewport, ToolMode};
use gpui_kit::*;
use nsh_platform_gpui::AppView;
use std::{
    cell::RefCell,
    path::PathBuf,
    rc::Rc,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

pub struct FlameNshHost {
    pub(crate) slot: SharedSlot,
    pub(crate) ui: Option<Entity<AppView>>,
    pub(crate) ui_error: Option<String>,
    pub(crate) backdrop: Option<u32>,
    status: String,
    notice: Option<(String, Instant)>,
    fps: f64,
    last_render: Option<Instant>,
    last_stats: Option<Instant>,
    // Ordre de Drop : `viewport` (wgpu::Surface) avant `native_surface` (sous-surface OS).
    viewport: Rc<RefCell<Option<FlameViewport>>>,
    native_surface: Option<WindowCompositionSurface>,
}

impl FlameNshHost {
    pub fn new(window: &mut Window, cx: &mut Context<Self>, attach_gpu: bool) -> Self {
        let mut native_surface = None;
        let viewport = Rc::new(RefCell::new(None));
        let mut status = "sans GPU".to_string();
        if attach_gpu {
            match window
                .enable_window_composition()
                .and_then(|comp| comp.create_native_surface())
            {
                Ok(surface) => {
                    #[cfg(target_os = "macos")]
                    {
                        if let Ok(attachment) = surface.platform_surface()
                            && let Ok(raw) = attachment.platform_handle()
                            && let Some(&ns_view_ptr) = raw.downcast_ref::<usize>()
                        {
                            // SAFETY: `ns_view_ptr` vient de `MacNativeSurface` et vit
                            // tant que `native_surface` appartient à la fenêtre.
                            match unsafe { FlameViewport::attach_ns_view(ns_view_ptr, 1280, 800) } {
                                Ok(vp) => {
                                    status =
                                        format!("natif · {} · {}", vp.adapter_name, vp.backend_name);
                                    *viewport.borrow_mut() = Some(vp);
                                }
                                Err(e) => status = format!("échec wgpu : {e}"),
                            }
                        }
                    }
                    #[cfg(not(target_os = "macos"))]
                    {
                        use raw_window_handle::{HasDisplayHandle, RawWindowHandle};
                        if let Ok(attachment) = surface.platform_surface()
                            && let Ok(raw) = attachment.platform_handle()
                            && let Some(&raw_window) = raw.downcast_ref::<RawWindowHandle>()
                            && let Ok(dh) = window.display_handle()
                        {
                            match unsafe {
                                FlameViewport::attach_raw_handles(dh.as_raw(), raw_window, 1280, 800)
                            } {
                                Ok(vp) => {
                                    status =
                                        format!("natif · {} · {}", vp.adapter_name, vp.backend_name);
                                    *viewport.borrow_mut() = Some(vp);
                                }
                                Err(e) => status = format!("échec wgpu : {e}"),
                            }
                        } else {
                            status = "sous-surface native Linux indisponible".into();
                        }
                    }
                    native_surface = Some(surface);
                }
                Err(e) => status = format!("composition indisponible : {e}"),
            }
        }
        let slot = SharedSlot::default();
        let (ui, ui_error) = match nsh_host::open_ui(&nsh_host::bundle_path(), slot.clone(), window, cx)
        {
            Ok(view) => {
                window.focus(&view.focus_handle(cx), cx);
                (Some(view), None)
            }
            Err(e) => (None, Some(e)),
        };
        Self {
            slot,
            ui,
            ui_error,
            backdrop: None,
            status,
            notice: None,
            fps: 0.0,
            last_render: None,
            last_stats: None,
            viewport,
            native_surface,
        }
    }

    fn set_notice(&mut self, msg: impl Into<String>) {
        self.notice = Some((msg.into(), Instant::now()));
    }
}

fn default_photo_path(recipe: &str) -> PathBuf {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let base = std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join("Desktop"))
        .unwrap_or_else(std::env::temp_dir);
    base.join(format!("FlameLab-{recipe}-{ts}.png"))
}

impl Render for FlameNshHost {
    fn render(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let now = Instant::now();
        if let Some(at) = self.last_render {
            let dt = now.duration_since(at).as_secs_f64();
            if dt > 0.0 && dt < 1.0 {
                self.fps = if self.fps == 0.0 {
                    1.0 / dt
                } else {
                    0.92 * self.fps + 0.08 / dt
                };
            }
        }
        self.last_render = Some(now);
        if self.viewport.borrow().is_some() {
            window.request_animation_frame();
        }
        if let Some((_, at)) = &self.notice
            && now.duration_since(*at).as_secs() >= 4
        {
            self.notice = None;
        }

        let (
            placed,
            playing,
            speed,
            recipe_change,
            profile_change,
            tier_change,
            tool_change,
            palette_change,
            ambience_change,
            cinema,
            rain,
            settings_patch,
            reset,
            step,
            cam_reset,
            orbit_delta,
            zoom_delta,
            tool_pointer,
            tool_release,
            cast_spell,
            detonate,
            export_photo,
            fresh,
        ) = {
            let mut slot = self.slot.borrow_mut();
            let recipe_change = if std::mem::take(&mut slot.recipe_dirty) {
                slot.recipe.clone()
            } else {
                None
            };
            let profile_change = if std::mem::take(&mut slot.profile_dirty) {
                slot.profile.clone()
            } else {
                None
            };
            let tier_change = if std::mem::take(&mut slot.tier_dirty) {
                slot.tier.clone()
            } else {
                None
            };
            let tool_change = if std::mem::take(&mut slot.tool_dirty) {
                slot.tool.clone()
            } else {
                None
            };
            let palette_change = if std::mem::take(&mut slot.palette_dirty) {
                slot.palette.clone()
            } else {
                None
            };
            let ambience_change = if std::mem::take(&mut slot.ambience_dirty) {
                slot.ambience.clone()
            } else {
                None
            };
            let patch = if std::mem::take(&mut slot.settings_dirty) {
                slot.settings.clone()
            } else {
                None
            };
            let tool_pointer = if std::mem::take(&mut slot.tool_pointer_dirty) {
                slot.tool_pointer
            } else {
                None
            };
            (
                slot.bounds,
                slot.playing,
                slot.speed,
                recipe_change,
                profile_change,
                tier_change,
                tool_change,
                palette_change,
                ambience_change,
                slot.cinema,
                slot.rain,
                patch,
                std::mem::take(&mut slot.reset_requested),
                std::mem::take(&mut slot.step_requested),
                std::mem::take(&mut slot.camera_reset),
                std::mem::take(&mut slot.orbit_delta),
                std::mem::take(&mut slot.zoom_delta),
                tool_pointer,
                std::mem::take(&mut slot.tool_release_requested),
                slot.cast_spell.take(),
                std::mem::take(&mut slot.detonate_requested),
                std::mem::take(&mut slot.export_photo_requested),
                std::mem::take(&mut slot.fresh),
            )
        };

        let mut steps = 0u64;
        let mut frame_ms = 0.0;
        let mut recipe_id = String::from("bois");
        let mut profile_id = String::from("balanced");
        let mut pending_notice: Option<String> = None;

        if let Some(vp) = self.viewport.borrow_mut().as_mut() {
            if let Some(playing) = playing {
                vp.playing = playing;
            }
            if let Some(speed) = speed {
                vp.speed = speed;
            }
            if let Some(cinema) = cinema {
                vp.cinema_enabled = cinema;
            }
            if let Some(rain) = rain {
                vp.rain_enabled = rain;
            }
            if let Some(recipe) = recipe_change {
                vp.set_recipe(&recipe);
            }
            if let Some(tier) = tier_change {
                vp.set_tier(&tier);
            }
            if let Some(profile) = profile_change {
                vp.set_profile(&profile);
            }
            if let Some(tool) = tool_change {
                vp.set_tool(&tool);
            }
            if let Some(palette) = palette_change {
                vp.set_palette(&palette);
            }
            if let Some(ambience) = ambience_change {
                vp.set_ambience(&ambience);
            }
            if let Some(raw) = settings_patch {
                vp.apply_settings_json(&raw);
            }
            if orbit_delta.0 != 0.0 || orbit_delta.1 != 0.0 {
                vp.orbit(orbit_delta.0, orbit_delta.1);
            }
            if zoom_delta != 0.0 {
                vp.zoom(-zoom_delta);
            }
            if let Some(ndc) = tool_pointer {
                vp.apply_tool_ndc(ndc);
            }
            if tool_release
                && matches!(
                    vp.tool,
                    ToolMode::Water | ToolMode::Bellows | ToolMode::Powder
                )
            {
                vp.release_tools();
            }
            if let Some(spell) = cast_spell {
                match vp.cast_spell(&spell) {
                    Ok(()) => pending_notice = Some(format!("Sort lancé : {spell}")),
                    Err(e) => pending_notice = Some(format!("Sort refusé : {e}")),
                }
            }
            if detonate {
                vp.detonate();
                pending_notice = Some("Déflagration déclenchée !".into());
            }
            if cam_reset {
                vp.reset_camera();
            }
            if step {
                vp.step_once = true;
            }
            if reset {
                vp.reset();
            }
            if export_photo {
                let path = default_photo_path(&vp.recipe_key);
                match vp.export_photo_png(&path) {
                    Ok(_) => {
                        pending_notice = Some(format!(
                            "PNG enregistré : {}",
                            path.file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or("photo.png")
                        ))
                    }
                    Err(e) => pending_notice = Some(format!("Export PNG : {e}")),
                }
            }
            steps = vp.core.simulation_step();
            frame_ms = vp.last_frame_ms;
            recipe_id = vp.recipe_key.clone();
            profile_id = vp.profile.clone();
        }
        if let Some(msg) = pending_notice {
            self.set_notice(msg);
        }

        if fresh
            || self.notice.is_some()
            || self
                .last_stats
                .is_none_or(|at| now.duration_since(at).as_millis() >= 250)
        {
            self.last_stats = Some(now);
            nsh_host::emit_stats(
                &self.slot,
                self.fps,
                frame_ms,
                steps,
                &recipe_id,
                &profile_id,
                &self.status,
                self.notice.as_ref().map(|(m, _)| m.as_str()),
            );
        }

        // Couche de base : la vue Metal/Vulkan plein écran (quand `<Viewport>` NSH est à 0×0).
        let surface = self.native_surface.clone();
        let vp_ref = self.viewport.clone();
        let viewport = canvas(
            move |bounds, window, _| {
                let target = placed
                    .filter(|b| f32::from(b.size.width) > 0.0 && f32::from(b.size.height) > 0.0)
                    .unwrap_or(bounds);
                let dev = target.to_device_pixels(window.scale_factor());
                if let Some(surface) = surface.as_ref()
                    && let Ok(attachment) = surface.platform_surface()
                {
                    let _ = attachment.set_bounds(dev);
                }
                if let Some(vp) = vp_ref.borrow_mut().as_mut() {
                    vp.resize_and_draw(
                        dev.size.width.0.max(1) as u32,
                        dev.size.height.0.max(1) as u32,
                    );
                }
            },
            |_, _, _, _| {},
        )
        .size_full();

        let root = div()
            .relative()
            .size_full()
            .bg(rgb(self.backdrop.unwrap_or(0x06080c)))
            .child(div().absolute().inset_0().child(viewport));

        match (&self.ui, &self.ui_error) {
            (Some(ui), _) => root.child(deferred(div().absolute().inset_0().child(ui.clone()))),
            (None, error) => root.child(deferred(
                div()
                    .absolute()
                    .left(px(20.))
                    .top(px(20.))
                    .p(px(12.))
                    .rounded(px(9.))
                    .bg(rgba(0x14151bea))
                    .text_color(rgb(0xf7f5f0))
                    .text_size(px(13.))
                    .child(format!(
                        "Interface NSH absente : {}. Construire le bundle dans ui/ (`nsh build -o .nsh/bundle`).",
                        error.as_deref().unwrap_or("?")
                    )),
            )),
        }
    }
}
