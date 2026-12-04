//! Fenêtre native `gpui-fast` : vue Metal `FlameViewport` sur la couche de base,
//! et interface TSX `ui/App.tsx` (Native Shell 0.8) en `deferred` au-dessus.

use crate::nsh_host::{self, SharedSlot};
use crate::viewport::FlameViewport;
use gpui_kit::*;
use nsh_platform_gpui::AppView;
use std::{cell::RefCell, rc::Rc, time::Instant};

pub struct FlameNshHost {
    pub(crate) slot: SharedSlot,
    pub(crate) ui: Option<Entity<AppView>>,
    pub(crate) ui_error: Option<String>,
    pub(crate) backdrop: Option<u32>,
    status: String,
    fps: f64,
    last_render: Option<Instant>,
    last_stats: Option<Instant>,
    native_surface: Option<WindowCompositionSurface>,
    viewport: Rc<RefCell<Option<FlameViewport>>>,
    drag_last: Option<Point<Pixels>>,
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
            fps: 0.0,
            last_render: None,
            last_stats: None,
            native_surface,
            viewport,
            drag_last: None,
        }
    }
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

        let (
            placed,
            playing,
            speed,
            recipe_change,
            profile_change,
            settings_patch,
            reset,
            step,
            cam_reset,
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
                patch,
                std::mem::take(&mut slot.reset_requested),
                std::mem::take(&mut slot.step_requested),
                std::mem::take(&mut slot.camera_reset),
                std::mem::take(&mut slot.fresh),
            )
        };

        let mut steps = 0u64;
        let mut frame_ms = 0.0;
        let mut recipe_id = String::from("bois");
        let mut profile_id = String::from("balanced");
        if let Some(vp) = self.viewport.borrow_mut().as_mut() {
            if let Some(playing) = playing {
                vp.playing = playing;
            }
            if let Some(speed) = speed {
                vp.speed = speed;
            }
            if let Some(recipe) = recipe_change {
                vp.set_recipe(&recipe);
            }
            if let Some(profile) = profile_change {
                vp.set_profile(&profile);
            }
            if let Some(raw) = settings_patch {
                vp.apply_settings_json(&raw);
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
            steps = vp.core.simulation_step();
            frame_ms = vp.last_frame_ms;
            recipe_id = vp.core.recipe_id().to_owned();
            profile_id = vp.profile.clone();
        }

        if fresh || self.last_stats.is_none_or(|at| now.duration_since(at).as_millis() >= 250) {
            self.last_stats = Some(now);
            nsh_host::emit_stats(
                &self.slot,
                self.fps,
                frame_ms,
                steps,
                &recipe_id,
                &profile_id,
                &self.status,
            );
        }

        let surface = self.native_surface.clone();
        let vp_ref = self.viewport.clone();
        let viewport = canvas(
            move |bounds, window, _| {
                let target = placed.unwrap_or(bounds);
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
                }),
            )
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _: &MouseUpEvent, _, _| {
                    this.drag_last = None;
                }),
            )
            .on_mouse_move(cx.listener(|this, ev: &MouseMoveEvent, _, _| {
                if ev.pressed_button == Some(MouseButton::Left) {
                    if let Some(prev) = this.drag_last {
                        let dx = f32::from(ev.position.x - prev.x);
                        let dy = f32::from(ev.position.y - prev.y);
                        if let Some(vp) = this.viewport.borrow_mut().as_mut() {
                            vp.orbit(dx, dy);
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
