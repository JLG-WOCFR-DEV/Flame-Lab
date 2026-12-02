//! C131: GPUI shell around the real (frozen) Flame Core, Bois only. The C39
//! synthetic scene is replaced; the sibling CAMetalLayer path is unchanged.
//! All effects are visual.
use gpui::{prelude::*, *};
#[cfg(target_os = "macos")]
mod bench;
#[cfg(target_os = "macos")]
mod native;
#[cfg(target_os = "macos")]
use flame_core::grid::Tier;

#[cfg(target_os = "macos")]
const UI_FONT: &str = ".AppleSystemUIFont";
#[cfg(not(target_os = "macos"))]
const UI_FONT: &str = "IBM Plex Sans";

#[cfg(target_os = "macos")]
const TIERS: [(Tier, &str); 3] = [(Tier::S, "S"), (Tier::M, "M"), (Tier::L, "L")];

struct Shell {
    focus: FocusHandle,
    last_pointer: Option<Point<Pixels>>,
    message: Option<String>,
    #[cfg(target_os = "macos")]
    viewport: Option<native::NativeViewport>,
}
impl Shell {
    #[cfg(target_os = "macos")]
    fn new(window: &mut Window, cx: &mut Context<Self>, mut bench: bench::Bench) -> Self {
        let focus = cx.focus_handle();
        bench.mark("window_open");
        let tier = match std::env::var("C131_TIER").as_deref() {
            Ok("S") => Tier::S,
            Ok("L") => Tier::L,
            _ => Tier::M,
        };
        let mut viewport = native::NativeViewport::new(window, tier, bench);
        viewport.bench.mark("core_ready");
        if std::env::var_os("C131_ORDER_BACK").is_some() {
            order_back(window);
        }
        if viewport.bench.enabled() {
            // GPUI stops its display link for an occluded window, so render()
            // may never run again: this timer is the only way to report it.
            cx.spawn_in(window, async move |this, cx| {
                loop {
                    cx.background_executor()
                        .timer(std::time::Duration::from_secs(5))
                        .await;
                    let done = this.update_in(cx, |shell, window, cx| {
                        let Some(v) = &mut shell.viewport else {
                            return true;
                        };
                        let idle = v.last_present.elapsed().as_secs_f64();
                        if idle < 30. {
                            return false;
                        }
                        let visible = window_visible(window);
                        v.blocked(
                            format!("no image presented for {idle:.0} s"),
                            serde_json::json!({"pid": std::process::id(),
                                "window_occlusion_visible": visible}),
                        );
                        cx.quit();
                        true
                    });
                    if done.unwrap_or(true) {
                        break;
                    }
                }
            })
            .detach();
        }
        Self {
            focus,
            last_pointer: None,
            message: None,
            viewport: Some(viewport),
        }
    }
    #[cfg(not(target_os = "macos"))]
    fn new(_window: &mut Window, cx: &mut Context<Self>) -> Self {
        Self {
            focus: cx.focus_handle(),
            last_pointer: None,
            message: None,
        }
    }
    fn input(&mut self, cx: &mut Context<Self>) {
        #[cfg(target_os = "macos")]
        if let Some(viewport) = &mut self.viewport {
            viewport.bench.input();
        }
        cx.notify();
    }
    fn toggle_pause(&mut self) {
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            v.paused = !v.paused;
        }
    }
    fn reset(&mut self) {
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            v.reset();
        }
    }
    fn home(&mut self) {
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            v.home();
        }
    }
    #[cfg(target_os = "macos")]
    fn tier(&mut self, tier: Tier) {
        if let Some(v) = &mut self.viewport {
            self.message = v.set_tier(tier).err();
        }
    }
    fn orbit(&mut self, dx: f32, dy: f32, zoom: f32) {
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            let o = v.orbit;
            v.set_orbit(native::Orbit {
                yaw: o.yaw - f64::from(dx) * 0.008,
                pitch: o.pitch + f64::from(dy) * 0.006,
                distance: o.distance * (1. - f64::from(zoom) * 0.004).clamp(0.5, 1.5),
            });
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (dx, dy, zoom);
    }
    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        match event.keystroke.key.as_str() {
            "space" => self.toggle_pause(),
            "r" => self.reset(),
            "h" => self.home(),
            #[cfg(target_os = "macos")]
            "s" => self.tier(Tier::S),
            #[cfg(target_os = "macos")]
            "m" => self.tier(Tier::M),
            #[cfg(target_os = "macos")]
            "l" => self.tier(Tier::L),
            "tab" => {
                if event.keystroke.modifiers.shift {
                    window.focus_prev(cx);
                } else {
                    window.focus_next(cx);
                }
            }
            _ => return,
        }
        self.input(cx);
        window.prevent_default();
        cx.stop_propagation();
    }
    fn button(
        &self,
        id: &'static str,
        index: isize,
        label: String,
        selected: bool,
        cx: &Context<Self>,
        action: fn(&mut Self),
    ) -> impl IntoElement {
        div()
            .id(id)
            .tab_index(index)
            .tab_stop(true)
            .px_3()
            .py_2()
            .bg(rgb(if selected { 0x874b27 } else { 0x2d2e34 }))
            .border_2()
            .border_color(rgb(0x2d2e34))
            .focus(|s| s.border_color(rgb(0xffc077)))
            .child(label)
            .on_click(cx.listener(move |this, _, _, cx| {
                action(this);
                this.input(cx);
            }))
            .on_key_down(cx.listener(move |this, e: &KeyDownEvent, _, cx| {
                if e.keystroke.key == "enter" || e.keystroke.key == "space" {
                    action(this);
                    this.input(cx);
                    cx.stop_propagation();
                }
            }))
    }
}
#[cfg(target_os = "macos")]
fn order_back(window: &Window) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    if let Ok(handle) = HasWindowHandle::window_handle(window)
        && let RawWindowHandle::AppKit(handle) = handle.as_raw()
    {
        // SAFETY: live GPUI view on the AppKit main thread.
        let view = unsafe { &*handle.ns_view.as_ptr().cast::<objc2_app_kit::NSView>() };
        if let Some(native) = view.window() {
            native.orderBack(None);
        }
    }
}
/// NSWindow occlusion state: GPUI renders only while it contains Visible.
#[cfg(target_os = "macos")]
fn window_visible(window: &Window) -> Option<bool> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    let handle = HasWindowHandle::window_handle(window).ok()?;
    let RawWindowHandle::AppKit(handle) = handle.as_raw() else {
        return None;
    };
    // SAFETY: live GPUI view on the AppKit main thread.
    let view = unsafe { &*handle.ns_view.as_ptr().cast::<objc2_app_kit::NSView>() };
    Some(
        view.window()?
            .occlusionState()
            .contains(objc2_app_kit::NSWindowOcclusionState::Visible),
    )
}
impl Render for Shell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        #[allow(unused_mut)]
        let mut status = String::from("Interface seule");
        #[allow(unused_mut)]
        let mut paused = false;
        #[cfg(target_os = "macos")]
        if let Some(viewport) = &mut self.viewport {
            if viewport.bench.due() {
                viewport.finish(serde_json::json!({"pid": std::process::id(),
                    "window_occlusion_visible": window_visible(window)}));
                cx.quit();
            } else {
                viewport.render(window);
            }
            paused = viewport.paused;
            status = format!(
                "Bois · grille {:?} {}×{}×{}{}",
                viewport.tier,
                viewport.core.grid.dims[0],
                viewport.core.grid.dims[1],
                viewport.core.grid.dims[2],
                if viewport.lost.load(std::sync::atomic::Ordering::Relaxed) > 0 {
                    " · GPU perdu"
                } else {
                    ""
                }
            );
        }
        window.request_animation_frame();
        #[allow(unused_mut)]
        let mut tiers = div().flex().gap_2();
        #[cfg(target_os = "macos")]
        {
            let current = self.viewport.as_ref().map(|v| v.tier);
            for (i, (tier, label)) in TIERS.into_iter().enumerate() {
                tiers = tiers.child(
                    div()
                        .id(("tier", i))
                        .tab_index(10 + i as isize)
                        .tab_stop(true)
                        .px_3()
                        .py_2()
                        .bg(rgb(if current == Some(tier) {
                            0x874b27
                        } else {
                            0x2d2e34
                        }))
                        .border_2()
                        .border_color(rgb(0x2d2e34))
                        .focus(|s| s.border_color(rgb(0xffc077)))
                        .child(format!("Grille {label}"))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.tier(tier);
                            this.input(cx);
                        })),
                );
            }
        }
        let mut root = div()
            .id("shell")
            .track_focus(&self.focus)
            .relative()
            .size_full()
            .font_family(UI_FONT)
            .text_color(rgb(0xf0eeeb))
            .text_size(px(15.))
            .capture_key_down(cx.listener(Self::key))
            .child(
                div()
                    .id("viewport-input")
                    .absolute()
                    .size_full()
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, event: &MouseDownEvent, window, cx| {
                            this.last_pointer = Some(event.position);
                            window.focus(&this.focus, cx);
                            this.input(cx);
                        }),
                    )
                    .on_mouse_up(
                        MouseButton::Left,
                        cx.listener(|this, _, _, _| this.last_pointer = None),
                    )
                    .on_mouse_move(cx.listener(|this, event: &MouseMoveEvent, _, cx| {
                        if event.pressed_button == Some(MouseButton::Left) {
                            if let Some(last) = this.last_pointer {
                                this.orbit(
                                    f32::from(event.position.x - last.x),
                                    f32::from(event.position.y - last.y),
                                    0.,
                                );
                                this.input(cx);
                            }
                            this.last_pointer = Some(event.position);
                        }
                    }))
                    .on_scroll(cx.listener(|this, event: &ScrollEvent, _, cx| {
                        this.orbit(0., 0., f32::from(event.delta.pixel_delta(px(20.)).y));
                        this.input(cx);
                    })),
            )
            .child(
                div()
                    .absolute()
                    .top(px(20.))
                    .left(px(24.))
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(div().text_size(px(22.)).child("Flame Lab · natif"))
                    .child("Cœur Rust gelé · effet visuel")
                    .child(status)
                    .children(self.message.clone()),
            )
            .child(
                div()
                    .absolute()
                    .bottom(px(20.))
                    .left(px(24.))
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(
                        div()
                            .flex()
                            .gap_2()
                            .p_2()
                            .bg(rgb(0x202127))
                            .child(self.button(
                                "pause",
                                1,
                                if paused { "Reprendre" } else { "Pause" }.into(),
                                paused,
                                cx,
                                Self::toggle_pause,
                            ))
                            .child(self.button(
                                "reset",
                                2,
                                "Réinitialiser".into(),
                                false,
                                cx,
                                Self::reset,
                            ))
                            .child(self.button(
                                "home",
                                3,
                                "Caméra".into(),
                                false,
                                cx,
                                Self::home,
                            ))
                            .child(tiers),
                    )
                    .child(
                        "Glisser : orbite · Molette : zoom · Espace : pause · R : réinitialiser · H : caméra · S/M/L : grille",
                    ),
            );
        #[cfg(target_family = "wasm")]
        {
            root = root.bg(rgb(0x13151b)).child(
                div().absolute().top(relative(0.4)).left(px(40.)).w(px(660.)).child(
                    "Interface GPUI web. Viewport non intégré : le contexte GPU du WebPlatform est privé dans le commit épinglé.",
                ),
            );
        }
        #[cfg(target_os = "macos")]
        if self.viewport.is_none() {
            root = root.bg(rgb(0x13151b));
        }
        root
    }
}
pub fn run() {
    #[cfg(target_os = "macos")]
    let main_epoch = bench::epoch_ms();
    #[cfg(target_family = "wasm")]
    let application = gpui_platform::single_threaded_web();
    #[cfg(not(target_family = "wasm"))]
    let application = gpui_platform::application();
    application.run(move |cx: &mut App| {
        #[cfg(target_os = "macos")]
        {
            // NoopTextSystem silently accepts fonts but exposes no families.
            let font_count = cx.text_system().all_font_names().len();
            assert!(
                font_count > 0,
                "enable gpui_platform/font-kit; native text system has no fonts"
            );
            if std::env::var_os("C39_GPUI_CHECK_TEXT").is_some() {
                println!("C39_TEXT_SYSTEM fonts={font_count}");
                cx.quit();
                return;
            }
        }
        #[cfg(target_family = "wasm")]
        cx.text_system()
            .add_fonts(vec![std::borrow::Cow::Borrowed(include_bytes!(
                "../assets/IBMPlexSans-Regular.ttf"
            ))])
            .expect("font");
        #[cfg(target_os = "macos")]
        let mut bench = bench::Bench::from_env();
        #[cfg(target_os = "macos")]
        bench.mark_at("main", main_epoch);
        #[cfg(target_os = "macos")]
        let measuring = bench.enabled();
        #[cfg(not(target_os = "macos"))]
        let measuring = false;
        let origin = std::env::var("C131_WINDOW_ORIGIN")
            .ok()
            .and_then(|v| {
                let (x, y) = v.split_once(',')?;
                Some(point(px(x.parse().ok()?), px(y.parse().ok()?)))
            })
            .unwrap_or(point(px(80.), px(80.)));
        let bounds = Bounds::new(origin, size(px(1280.), px(900.)));
        // A measured session never takes the user's focus: no activation, no
        // key window. GPUI caps inactive windows at 30 i/s by default; the
        // bench lifts that cap so the inactive window renders like a focused one.
        let throttle = !measuring || std::env::var_os("C131_KEEP_INACTIVE_THROTTLE").is_some();
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                window_background: WindowBackgroundAppearance::Transparent,
                titlebar: Some(TitlebarOptions {
                    title: Some("Flame Lab · natif".into()),
                    ..Default::default()
                }),
                focus: !measuring,
                kind: if std::env::var_os("C131_FLOAT").is_some() {
                    WindowKind::Floating
                } else {
                    WindowKind::Normal
                },
                inactive_frame_interval: if throttle {
                    Some(std::time::Duration::from_micros(33_333))
                } else {
                    None
                },
                ..Default::default()
            },
            move |window, cx| {
                #[cfg(target_os = "macos")]
                {
                    cx.new(|cx| Shell::new(window, cx, bench))
                }
                #[cfg(not(target_os = "macos"))]
                {
                    cx.new(|cx| Shell::new(window, cx))
                }
            },
        )
        .expect("window");
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        if !measuring {
            cx.activate(true);
        }
    });
}
#[cfg(target_family = "wasm")]
#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn start() {
    gpui_platform::web_init();
    run();
}
