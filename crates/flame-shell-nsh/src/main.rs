//! Point d’entrée natif Flame Lab : Native Shell 0.9 + wgpu 30 + gpui-kit 0.13 (gpui-fast).

mod audio;
mod cinema;
mod nsh_host;
mod recipes_extra;
mod shell;
mod viewport;

use gpui_kit::{
    component::theme::{Theme, ThemeMode},
    *,
};
use shell::FlameNshHost;
use std::{env, fs, path::Path, process};

actions!(flame_nsh, [Quit]);

fn main() {
    // Active par défaut espèces chimiques (C152), régimes bleu/suie (C153) et irradiance fumée (C151)
    // avant le démarrage des threads GPUI/wgpu, sauf surcharge explicite.
    for key in [
        "FLAME_NATIVE_SPECIES",
        "FLAME_NATIVE_FLAME_REGIMES",
        "FLAME_NATIVE_SMOKE_IRRADIANCE",
    ] {
        if env::var_os(key).is_none() {
            // SAFETY: appelé sur le thread principal avant la création de tout thread.
            unsafe { env::set_var(key, "on") };
        }
    }

    let args: Vec<String> = env::args().collect();
    if args.iter().any(|a| a == "--bench-headless") {
        let out_path = args
            .iter()
            .position(|a| a == "--bench-headless")
            .and_then(|i| args.get(i + 1))
            .map(String::as_str);

        let report = viewport::run_headless_metal_bench().unwrap_or_else(|e| {
            eprintln!("Bench Metal hors écran échoué : {e}");
            process::exit(1);
        });
        println!("Adaptateur : {} ({})", report.adapter, report.backend);
        for r in &report.rows {
            println!(
                "  {:<8} {:<10} {}x{} | p50={:>5.2} ms  p95={:>5.2} ms  (~{:>5.1} i/s)",
                r.recipe, r.profile, r.width, r.height, r.p50_ms, r.p95_ms, r.fps_p50
            );
        }
        if let Some(path) = out_path {
            if let Some(parent) = Path::new(path).parent() {
                let _ = fs::create_dir_all(parent);
            }
            fs::write(path, serde_json::to_string_pretty(&report).unwrap())
                .expect("écriture rapport bench");
        }
        return;
    }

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

            // gpui-kit 0.13 : `open_window` est asynchrone (tâche à attendre ou détacher).
            let opened = gpui_kit::open_window(options, cx, |window, cx| {
                cx.new(|cx| FlameNshHost::new(window, cx, true))
            });
            cx.spawn(async move |_| {
                opened
                    .await
                    .expect("impossible d’ouvrir la fenêtre native Flame Lab");
            })
            .detach();
        });
}

#[cfg(test)]
mod tests {
    use super::{FlameNshHost, viewport};
    use gpui_kit::component::theme::{Theme, ThemeMode};
    use gpui_kit::{AppContext as _, HeadlessAppContext, px, size};
    use std::{sync::Arc, time::Duration};

    #[cfg(target_os = "macos")]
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
            let ready = cx.update(|cx| {
                window
                    .read_with(cx, |h, _| h.slot.borrow().context.is_some())
                    .unwrap()
            });
            if ready {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        (cx, window)
    }

    #[cfg(target_os = "macos")]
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
                    assert_eq!(slot.tier.as_deref(), Some("M"));
                    assert_eq!(slot.tool.as_deref(), Some("orbit"));
                    assert_eq!(slot.palette.as_deref(), Some("neutral"));
                    assert_eq!(slot.ambience.as_deref(), Some("studio"));
                    assert_eq!(slot.cinema, Some(true));
                    assert_eq!(slot.rain, Some(false));
                    assert_eq!(slot.playing, Some(true));
                    assert_eq!(slot.speed, Some(1.0));
                })
                .unwrap();
        });

        let dispatch = |cx: &mut HeadlessAppContext, ev: gpui_kit::PlatformInput| {
            let _ = cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(ev, cx)
            });
        };

        // Preuve réelle de clic souris sur le bouton "Pause" en bas à gauche du dock
        // (p-4 = 16px, dock px-2.5 py-1.5, bouton Pause ≈ x=52, y=866).
        let pause_pt = gpui_kit::point(px(52.), px(866.));
        dispatch(
            &mut cx,
            gpui_kit::PlatformInput::MouseDown(gpui_kit::MouseDownEvent {
                button: gpui_kit::MouseButton::Left,
                position: pause_pt,
                modifiers: Default::default(),
                click_count: 1,
                first_mouse: false,
            }),
        );
        dispatch(
            &mut cx,
            gpui_kit::PlatformInput::MouseUp(gpui_kit::MouseUpEvent {
                button: gpui_kit::MouseButton::Left,
                position: pause_pt,
                modifiers: Default::default(),
                click_count: 1,
            }),
        );
        for _ in 0..80 {
            cx.run_until_parked();
            let _ = cx.capture_screenshot(window.into());
            let paused = cx.update(|cx| {
                window
                    .read_with(cx, |h, _| h.slot.borrow().playing == Some(false))
                    .unwrap()
            });
            if paused {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        cx.update(|cx| {
            window
                .read_with(cx, |h, _| {
                    assert_eq!(
                        h.slot.borrow().playing,
                        Some(false),
                        "le clic souris sur le bouton Pause doit passer playing à false"
                    );
                })
                .unwrap();
        });

        // Preuve réelle de glisser-déposer caméra au centre de la scène (720, 450 -> 780, 460)
        let p0 = gpui_kit::point(px(720.), px(450.));
        let p1 = gpui_kit::point(px(780.), px(460.));
        dispatch(
            &mut cx,
            gpui_kit::PlatformInput::MouseDown(gpui_kit::MouseDownEvent {
                button: gpui_kit::MouseButton::Left,
                position: p0,
                modifiers: Default::default(),
                click_count: 1,
                first_mouse: false,
            }),
        );
        dispatch(
            &mut cx,
            gpui_kit::PlatformInput::MouseMove(gpui_kit::MouseMoveEvent {
                position: p1,
                pressed_button: Some(gpui_kit::MouseButton::Left),
                modifiers: Default::default(),
            }),
        );
        dispatch(
            &mut cx,
            gpui_kit::PlatformInput::MouseUp(gpui_kit::MouseUpEvent {
                button: gpui_kit::MouseButton::Left,
                position: p1,
                modifiers: Default::default(),
                click_count: 1,
            }),
        );
        for _ in 0..80 {
            cx.run_until_parked();
            let _ = cx.capture_screenshot(window.into());
            let orbited = cx.update(|cx| {
                window
                    .read_with(cx, |h, _| h.slot.borrow().orbit_delta != (0.0, 0.0))
                    .unwrap()
            });
            if orbited {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        cx.update(|cx| {
            window
                .read_with(cx, |h, _| {
                    let delta = h.slot.borrow().orbit_delta;
                    assert!(
                        delta.0.abs() > 1.0,
                        "le glisser-déposer sur la scène doit envoyer orbit_delta (reçu {delta:?})"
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

    #[test]
    fn metal_offscreen_tools_spells_basic_and_png_export() {
        let path = std::env::temp_dir().join("flame-shell-nsh-test-export.png");
        let _ = std::fs::remove_file(&path);
        let bytes = viewport::exercise_tools_and_export_offscreen(&path)
            .expect("Packs 1-3 : Cinéma, Tornade/Chalumeau/Explosion, Poudre, Pluie, PNG");
        assert!(bytes > 1_000, "PNG exporté trop petit ({bytes} octets)");
        let _ = std::fs::remove_file(&path);
    }
}
