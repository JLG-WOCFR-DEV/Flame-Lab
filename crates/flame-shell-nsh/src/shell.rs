//! Fenêtre native `gpui-fast` : vue Metal `FlameViewport` sur la couche de base,
//! et interface TSX `ui/App.tsx` (Native Shell 0.8) en `deferred` au-dessus.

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
    native_surface: Option<WindowCompositionSurface>,
    viewport: Rc<RefCell<Option<FlameViewport>>>,
    viewport_bounds: Rc<RefCell<Option<Bounds<Pixels>>>>,
    drag_last: Option<Point<Pixels>>,
}

impl FlameNshHost {
    pub fn new(window: &mut Window, cx: &mut Context<Self>, attach_gpu: bool) -> Self {
        let mut native_surface = None;
        let viewport = Rc::new(RefCell::new(None));
        let mut status = "sans GPU".to_string();
        if attach_gpu {
            #[cfg(target_os = "macos")]
            match window
                .enable_window_composition()
                .and_then(|comp| comp.create_native_surface())
            {
                Ok(surface) => {
                    if let Ok(attachment) = surface.platform_surface()
                        && let Ok(raw) = attachment.platform_handle()
                        && let Some(&ns_view_ptr) = raw.downcast_ref::<usize>()
                    {
                        // SAFETY: `ns_view_ptr` vient de `MacNativeSurface` et vit
                        // tant que `native_surface` appartient à la fenêtre.
                        match unsafe { FlameViewport::attach_ns_view(ns_view_ptr, 1280, 800) } {
                            Ok(vp) => {
                                status = format!("natif · {} · {}", vp.adapter_name, vp.backend_name);
                                *viewport.borrow_mut() = Some(vp);
                            }
                            Err(e) => status = format!("échec wgpu : {e}"),
                        }
                    }
                    native_surface = Some(surface);
                }
                Err(e) => status = format!("composition indisponible : {e}"),
            }

            #[cfg(not(target_os = "macos"))]
            {
                use raw_window_handle::{HasDisplayHandle, HasWindowHandle};
                match (window.display_handle(), window.window_handle()) {
                    (Ok(dh), Ok(wh)) => {
                        match unsafe {
                            FlameViewport::attach_raw_handles(dh.as_raw(), wh.as_raw(), 1280, 800)
                        } {
                            Ok(vp) => {
                                status = format!("natif · {} · {}", vp.adapter_name, vp.backend_name);
                                *viewport.borrow_mut() = Some(vp);
                            }
                            Err(e) => status = format!("échec wgpu : {e}"),
                        }
                    }
                    _ => status = "handles fenêtre indisponibles".into(),
                }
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
            native_surface,
            viewport,
            viewport_bounds: Rc::new(RefCell::new(None)),
            drag_last: None,
        }
    }

    fn point_to_ndc(&self, pos: Point<Pixels>) -> Option<[f64; 2]> {
        let b = (*self.viewport_bounds.borrow())?;
        let w = f64::from(f32::from(b.size.width)).max(1.0);
        let h = f64::from(f32::from(b.size.height)).max(1.0);
        let x = (f64::from(f32::from(pos.x - b.origin.x)) / w) * 2.0 - 1.0;
        let y = 1.0 - (f64::from(f32::from(pos.y - b.origin.y)) / h) * 2.0;
        Some([x.clamp(-1.0, 1.0), y.clamp(-1.0, 1.0)])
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
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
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

        let surface = self.native_surface.clone();
        let vp_ref = self.viewport.clone();
        let bounds_ref = self.viewport_bounds.clone();
        let viewport = canvas(
            move |bounds, window, _| {
                let target = placed.unwrap_or(bounds);
                *bounds_ref.borrow_mut() = Some(target);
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
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, ev: &MouseDownEvent, _, _| {
                    this.drag_last = Some(ev.position);
                    let ndc = this.point_to_ndc(ev.position);
                    if let Some(vp) = this.viewport.borrow_mut().as_mut()
                        && vp.tool != ToolMode::Orbit
                        && let Some(ndc) = ndc
                    {
                        vp.apply_tool_ndc(ndc);
                    }
                }),
            )
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _: &MouseUpEvent, _, _| {
                    this.drag_last = None;
                    if let Some(vp) = this.viewport.borrow_mut().as_mut()
                        && matches!(
                            vp.tool,
                            ToolMode::Water | ToolMode::Bellows | ToolMode::Powder
                        )
                    {
                        vp.release_tools();
                    }
                }),
            )
            .on_mouse_move(cx.listener(|this, ev: &MouseMoveEvent, _, _| {
                if ev.pressed_button == Some(MouseButton::Left) {
                    let ndc = this.point_to_ndc(ev.position);
                    if let Some(vp) = this.viewport.borrow_mut().as_mut() {
                        if vp.tool == ToolMode::Orbit {
                            if let Some(prev) = this.drag_last {
                                let dx = f32::from(ev.position.x - prev.x);
                                let dy = f32::from(ev.position.y - prev.y);
                                vp.orbit(dx, dy);
                            }
                        } else if let Some(ndc) = ndc {
                            vp.apply_tool_ndc(ndc);
                        }
                    }
                    this.drag_last = Some(ev.position);
                } else {
                    this.drag_last = None;
                }
            }))
            .on_scroll(cx.listener(|this, ev: &ScrollEvent, _, _| {
                let dy = match ev.delta {
                    ScrollDelta::Lines(p) => p.y * 24.0,
                    ScrollDelta::Pixels(p) => f32::from(p.y),
                };
                if let Some(vp) = this.viewport.borrow_mut().as_mut() {
                    vp.zoom(-dy);
                }
            }))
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
