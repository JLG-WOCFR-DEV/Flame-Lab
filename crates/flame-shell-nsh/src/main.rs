//! Point d’entrée natif Flame Lab : Native Shell 0.8 + wgpu 30 + gpui-kit 0.12 (gpui-fast).

mod nsh_host;
mod shell;
mod viewport;

use gpui_kit::{
    component::theme::{Theme, ThemeMode},
    *,
};
use shell::FlameNshHost;

actions!(flame_nsh, [Quit]);

fn main() {
    gpui_kit::application()
        .with_assets(gpui_kit::assets::AllAssets)
        .run(|cx| {
            gpui_kit::init(cx);
            Theme::change(ThemeMode::Dark, None, cx);
            cx.on_action(|_: &Quit, cx| cx.quit());
            cx.bind_keys([KeyBinding::new("cmd-q", Quit, None)]);

            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds::centered(
                    None,
                    size(px(1440.), px(900.)),
                    cx,
                ))),
                titlebar: Some(TitlebarOptions {
                    title: Some("Flame Lab".into()),
                    ..Default::default()
                }),
                ..Default::default()
            };

            gpui_kit::open_window(options, cx, |window, cx| {
                cx.new(|cx| FlameNshHost::new(window, cx, true))
            })
            .expect("impossible d’ouvrir la fenêtre native Flame Lab");
        });
}

#[cfg(test)]
mod tests {
    use super::{FlameNshHost, viewport};
    use gpui_kit::component::theme::{Theme, ThemeMode};
    use gpui_kit::{AppContext as _, HeadlessAppContext, px, size};
    use std::{sync::Arc, time::Duration};

    fn headless_host(w: f32, h: f32) -> (HeadlessAppContext, gpui_kit::WindowHandle<FlameNshHost>) {
        let text = Arc::new(gpui_apple::AppleTextSystem::new());
        let mut cx = HeadlessAppContext::with_platform(
            text,
            Arc::new(gpui_kit::assets::AllAssets),
            gpui_kit::platform::current_headless_renderer,
        );
        cx.update(|cx| {
            gpui_kit::init(cx);
            Theme::change(ThemeMode::Dark, None, cx);
        });
        let window = cx
            .open_window(size(px(w), px(h)), |window, cx| {
                cx.new(|cx| FlameNshHost::new(window, cx, false))
            })
            .unwrap();
        for _ in 0..300 {
            cx.run_until_parked();
            let _ = cx.capture_screenshot(window.into());
            let (ready, bounds) = cx
                .update(|cx| {
                    window
                        .read_with(cx, |h, _| {
                            let s = h.slot.borrow();
                            (s.context.is_some(), s.bounds)
                        })
                        .unwrap()
                });
            if ready && bounds.is_some_and(|b| f32::from(b.size.width) >= w) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        (cx, window)
    }

    #[test]
    fn the_nsh_interface_drives_the_flame_viewport() {
        let (mut cx, window) = headless_host(1440., 900.);
        cx.update(|cx| {
            window
                .read_with(cx, |h, _| {
                    assert!(h.ui_error.is_none(), "{:?}", h.ui_error);
                    let slot = h.slot.borrow();
                    assert!(
                        slot.context.is_some(),
                        "le composant flame/viewport doit être monté"
                    );
                    assert_eq!(slot.recipe.as_deref(), Some("bois"));
                    assert_eq!(slot.profile.as_deref(), Some("balanced"));
                    assert_eq!(slot.playing, Some(true));
                    assert_eq!(slot.speed, Some(1.0));
                    let b = slot.bounds.expect("NSH doit placer le viewport");
                    assert_eq!(
                        (f32::from(b.size.width), f32::from(b.size.height)),
                        (1440., 900.)
                    );
                })
                .unwrap();
        });
    }

    #[test]
    fn metal_offscreen_flame_renders_lit_pixels() {
        let rgba = viewport::render_flame_offscreen("bois", 320, 200, 30)
            .expect("rendu Metal Bois hors écran");
        let lit = rgba
            .chunks_exact(4)
            .filter(|px| px[0] > 40 || px[1] > 30 || px[2] > 20)
            .count();
        assert!(
            lit > 200,
            "trop peu de pixels de flamme allumés sur Bois ({lit})"
        );
    }
}
