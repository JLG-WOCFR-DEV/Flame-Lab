use gpui::{prelude::*, *};
#[cfg(target_os = "macos")]
use web_time::Instant;
#[cfg(target_os = "macos")]
mod native;

#[cfg(target_os = "macos")]
const UI_FONT: &str = ".AppleSystemUIFont";
#[cfg(not(target_os = "macos"))]
const UI_FONT: &str = "IBM Plex Sans";

const RECIPES: [&str; 6] = ["Bougie", "Bois", "Torche", "Brasier", "Lance", "Fumée"];
struct Shell {
    recipe: usize,
    drawer: bool,
    steps: f32,
    exposure: f32,
    distance: f32,
    yaw: f32,
    pitch: f32,
    focus: FocusHandle,
    #[cfg(target_os = "macos")]
    start: Instant,
    last_pointer: Option<Point<Pixels>>,
    #[cfg(target_os = "macos")]
    viewport: Option<native::NativeViewport>,
}
impl Shell {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let focus = cx.focus_handle();
        window.focus(&focus, cx);
        #[cfg(target_os = "macos")]
        let viewport = (std::env::var_os("C39_GPUI_UI_ONLY").is_none())
            .then(|| native::NativeViewport::new(window));
        #[cfg(target_os = "macos")]
        let steps = viewport.as_ref().map(|v| v.campaign.steps).unwrap_or(256.);
        #[cfg(not(target_os = "macos"))]
        let steps = 256.;
        Self {
            recipe: 1,
            drawer: true,
            steps,
            exposure: 1.6,
            distance: 3.8,
            yaw: 0.35,
            pitch: 0.12,
            focus,
            #[cfg(target_os = "macos")]
            start: Instant::now(),
            last_pointer: None,
            #[cfg(target_os = "macos")]
            viewport,
        }
    }
    fn input(&mut self, cx: &mut Context<Self>) {
        #[cfg(target_os = "macos")]
        if let Some(viewport) = &mut self.viewport {
            viewport.campaign.input();
        }
        cx.notify();
    }
    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let key = event
            .keystroke
            .key_char
            .as_deref()
            .filter(|key| matches!(*key, "1" | "2" | "3" | "4" | "5" | "6" | "7"))
            .unwrap_or(event.keystroke.key.as_str());
        match key {
            "1" | "2" | "3" | "4" | "5" | "6" => self.recipe = key.parse::<usize>().unwrap() - 1,
            "7" => self.drawer = !self.drawer,
            "tab" => {
                if event.keystroke.modifiers.shift {
                    window.focus_prev(cx);
                } else {
                    window.focus_next(cx);
                }
            }
            "escape" => {
                window.focus(&self.focus, cx);
                self.drawer = false;
            }
            _ => return,
        }
        self.input(cx);
        window.prevent_default();
        cx.stop_propagation();
    }
    fn slider(
        &self,
        index: usize,
        label: &'static str,
        value: f32,
        min: f32,
        max: f32,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        let fraction = ((value - min) / (max - min)).clamp(0., 1.);
        div()
            .flex()
            .flex_col()
            .gap_2()
            .child(format!("{label}   {value:.1}"))
            .child(
                div()
                    .id(("slider", index))
                    .tab_index(index as isize + 8)
                    .tab_stop(true)
                    .w(px(220.))
                    .h(px(26.))
                    .bg(rgb(0x33343a))
                    .rounded(px(3.))
                    .border_2()
                    .border_color(rgb(0x33343a))
                    .focus(|s| s.border_color(rgb(0xffc077)))
                    .child(div().h_full().w(relative(fraction)).bg(rgb(0xc77338)))
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, event: &MouseDownEvent, window, cx| {
                            let left = f32::from(window.viewport_size().width) - 268.;
                            let f = ((f32::from(event.position.x) - left) / 220.).clamp(0., 1.);
                            this.set_value(index, min + (max - min) * f);
                            this.input(cx);
                        }),
                    )
                    .on_mouse_move(
                        cx.listener(move |this, event: &MouseMoveEvent, window, cx| {
                            if event.pressed_button == Some(MouseButton::Left) {
                                let left = f32::from(window.viewport_size().width) - 268.;
                                let f = ((f32::from(event.position.x) - left) / 220.).clamp(0., 1.);
                                this.set_value(index, min + (max - min) * f);
                                this.input(cx);
                            }
                        }),
                    )
                    .on_key_down(cx.listener(move |this, event: &KeyDownEvent, _, cx| {
                        let delta = match event.keystroke.key.as_str() {
                            "left" | "down" => -1.,
                            "right" | "up" => 1.,
                            _ => return,
                        };
                        this.set_value(index, (value + delta * (max - min) / 100.).clamp(min, max));
                        this.input(cx);
                        cx.stop_propagation();
                    })),
            )
    }
    fn set_value(&mut self, index: usize, value: f32) {
        match index {
            0 => self.steps = value.round(),
            1 => self.exposure = value,
            _ => self.distance = value,
        }
    }
}
impl Render for Shell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        #[cfg(target_os = "macos")]
        if let Some(viewport) = &mut self.viewport {
            if viewport.campaign.due() {
                viewport.finish(serde_json::json!({"recipe":self.recipe,"drawer":self.drawer,
                    "yaw":self.yaw,"pitch":self.pitch,"distance":self.distance,"steps":self.steps,"exposure":self.exposure}));
                cx.quit();
            } else {
                viewport.render(
                    window,
                    flame_shell_egui::scene::Params {
                        time: self.start.elapsed().as_secs_f32(),
                        yaw: self.yaw,
                        pitch: self.pitch,
                        distance: self.distance,
                        steps: self.steps,
                        exposure: self.exposure,
                        recipe: self.recipe as f32,
                        aspect: 1.6,
                    },
                );
            }
        }
        window.request_animation_frame();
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
                                this.yaw += f32::from(event.position.x - last.x) * 0.008;
                                this.pitch = (this.pitch
                                    + f32::from(event.position.y - last.y) * 0.006)
                                    .clamp(-1.1, 1.1);
                                this.input(cx);
                            }
                            this.last_pointer = Some(event.position);
                        }
                    }))
                    .on_scroll(cx.listener(|this, event: &ScrollEvent, _, cx| {
                        this.distance = (this.distance
                            - f32::from(event.delta.pixel_delta(px(20.)).y) * 0.006)
                            .clamp(2., 7.);
                        this.input(cx);
                    })),
            )
            .child(
                div()
                    .absolute()
                    .top(px(24.))
                    .left(px(28.))
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(div().text_size(px(24.)).child("Flame Lab · S2"))
                    .child("GPUI — effet visuel")
                    .child(
                        div()
                            .id("drawer-toggle")
                            .tab_index(7)
                            .tab_stop(true)
                            .px_3()
                            .py_2()
                            .bg(rgb(0x25262c))
                            .border_2()
                            .border_color(rgb(0x25262c))
                            .focus(|s| s.border_color(rgb(0xffc077)))
                            .child("Réglages · 7")
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.drawer = !this.drawer;
                                this.input(cx);
                            }))
                            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                                if e.keystroke.key == "enter" || e.keystroke.key == "space" {
                                    this.drawer = !this.drawer;
                                    this.input(cx);
                                    cx.stop_propagation();
                                }
                            })),
                    ),
            )
            .child(
                div()
                    .absolute()
                    .bottom(px(24.))
                    .left(px(28.))
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(div().flex().gap_2().p_3().bg(rgb(0x202127)).children(
                        RECIPES.iter().enumerate().map(|(i, label)| {
                            div()
                                .id(("recipe", i))
                                .tab_index(i as isize + 1)
                                .tab_stop(true)
                                .px_3()
                                .py_2()
                                .bg(rgb(if i == self.recipe { 0x874b27 } else { 0x2d2e34 }))
                                .border_2()
                                .border_color(rgb(0x2d2e34))
                                .focus(|s| s.border_color(rgb(0xffc077)))
                                .child(format!("{}  {label}", i + 1))
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.recipe = i;
                                    this.input(cx);
                                }))
                                .on_key_down(cx.listener(move |this, e: &KeyDownEvent, _, cx| {
                                    if e.keystroke.key == "enter" || e.keystroke.key == "space" {
                                        this.recipe = i;
                                        this.input(cx);
                                        cx.stop_propagation();
                                    }
                                }))
                        }),
                    ))
                    .child("Glisser : orbite · Molette : zoom · Tab : focus · 1–6 : recettes"),
            );
        if self.drawer {
            root = root.child(
                div()
                    .absolute()
                    .right(px(28.))
                    .top(px(24.))
                    .w(px(260.))
                    .p(px(20.))
                    .bg(rgb(0x202127))
                    .flex()
                    .flex_col()
                    .gap_4()
                    .child(div().text_size(px(22.)).child("Réglages"))
                    .child("Scène factice · bruit 3D animé")
                    .child(self.slider(0, "Pas", self.steps, 32., 2048., cx))
                    .child(self.slider(1, "Éclat", self.exposure, 0.2, 3., cx))
                    .child(self.slider(2, "Distance", self.distance, 2., 7., cx))
                    .child("64 × 128 × 64")
                    .child("Viewport 1024 × 640 px"),
            );
        }
        #[cfg(target_family = "wasm")]
        {
            root=root.bg(rgb(0x13151b)).child(div().absolute().top(relative(0.4)).left(px(40.))
            .w(px(660.)).child("Interface GPUI web active. Viewport wgpu non intégré : le contexte GPU du WebPlatform est privé dans le commit épinglé."));
        }
        #[cfg(target_os = "macos")]
        if self.viewport.is_none() {
            root = root.bg(rgb(0x13151b));
        }
        root
    }
}
pub fn run() {
    #[cfg(target_family = "wasm")]
    let application = gpui_platform::single_threaded_web();
    #[cfg(not(target_family = "wasm"))]
    let application = gpui_platform::application();
    application.run(|cx: &mut App| {
        #[cfg(target_os = "macos")]
        {
            // NoopTextSystem silently accepts fonts but exposes no families.
            // Fail before allocating our viewport if the Apple backend is absent.
            let font_count = cx.text_system().all_font_names().len();
            assert!(
                font_count > 0,
                "C39: enable gpui_platform/font-kit; native text system has no fonts"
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
        let bounds = Bounds::new(point(px(80.), px(80.)), size(px(1280.), px(800.)));
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                window_background: WindowBackgroundAppearance::Transparent,
                titlebar: Some(TitlebarOptions {
                    title: Some("C39 · GPUI".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
            |window, cx| cx.new(|cx| Shell::new(window, cx)),
        )
        .expect("C39 window");
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        cx.activate(true);
    });
}
#[cfg(target_family = "wasm")]
#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn start() {
    gpui_platform::web_init();
    run();
}
