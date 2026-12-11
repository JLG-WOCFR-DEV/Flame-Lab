//! GPUI shell around the frozen Flame Core and native scene v1 files.
//! All effects are visual.
use gpui::{prelude::*, *};
#[cfg(target_os = "macos")]
mod audio;
#[cfg(target_os = "macos")]
mod bench;
#[cfg(target_os = "macos")]
mod clock;
#[cfg(target_os = "macos")]
mod controls;
#[cfg(target_os = "macos")]
pub mod documents;
#[cfg(target_os = "macos")]
mod exports;
#[cfg(target_os = "macos")]
mod history;
#[cfg(target_os = "macos")]
mod input;
#[cfg(target_os = "macos")]
mod inspector;
#[cfg(target_os = "macos")]
mod native;
#[cfg(target_os = "macos")]
mod preferences;
#[cfg(target_os = "macos")]
mod session;
#[cfg(target_os = "macos")]
mod show_controls;
#[cfg(target_os = "macos")]
mod spectacle;
#[cfg(target_os = "macos")]
mod vj;
#[cfg(target_os = "macos")]
mod wind;
#[cfg(target_os = "macos")]
use flame_core::grid::Tier;
#[cfg(target_os = "macos")]
use {
    controls::SettingsView,
    documents::{Imports, OpenScene},
    flame_core::{document::SceneDocument, render::CameraPose, session::Command},
    history::{Direction, Gesture},
    input::{Metal, PaddleDrag, Piece, Tool},
    session::{Edit, Studio},
    std::path::PathBuf,
};

#[cfg(target_os = "macos")]
const UI_FONT: &str = ".AppleSystemUIFont";
#[cfg(not(target_os = "macos"))]
const UI_FONT: &str = "IBM Plex Sans";

struct Shell {
    focus: FocusHandle,
    last_pointer: Option<Point<Pixels>>,
    #[cfg(target_os = "macos")]
    pending_camera: Option<CameraPose>,
    #[cfg(target_os = "macos")]
    camera_settle: Option<Task<()>>,
    message: Option<String>,
    #[cfg(target_os = "macos")]
    viewport: Option<native::NativeViewport>,
    #[cfg(target_os = "macos")]
    paddle_drag: Option<PaddleDrag>,
    #[cfg(target_os = "macos")]
    scene_aim: [f64; 2],
    #[cfg(target_os = "macos")]
    keyboard_trigger: bool,
    #[cfg(target_os = "macos")]
    studio: Studio,
    #[cfg(target_os = "macos")]
    settings_view: SettingsView,
    #[cfg(target_os = "macos")]
    show_controls: show_controls::ShowControls,
    #[cfg(all(test, target_os = "macos"))]
    test_commands: Option<Vec<serde_json::Value>>,
    #[cfg(target_os = "macos")]
    export: exports::Panel,
    #[cfg(target_os = "macos")]
    imports: Imports,
    #[cfg(target_os = "macos")]
    retained: String,
}
impl Shell {
    #[cfg(target_os = "macos")]
    fn new(
        window: &mut Window,
        cx: &mut Context<Self>,
        mut bench: bench::Bench,
        scene: OpenScene,
    ) -> Self {
        let focus = cx.focus_handle().tab_index(-1).tab_stop(true);
        bench.mark("window_open");
        let mut shell = Self {
            focus,
            last_pointer: None,
            pending_camera: None,
            camera_settle: None,
            message: None,
            viewport: None,
            paddle_drag: None,
            scene_aim: [0.; 2],
            keyboard_trigger: false,
            studio: Studio::new(scene.document.clone()),
            settings_view: SettingsView::new(cx),
            show_controls: Default::default(),
            #[cfg(test)]
            test_commands: None,
            export: Default::default(),
            imports: Imports::default(),
            retained: String::new(),
        };
        shell.observe_settings_window(window, cx);
        let measuring = bench.enabled();
        if !measuring {
            shell.studio.profile = preferences::profile();
        }
        if let Err(error) = shell.admit(scene, window, Some(bench)) {
            shell.message = Some(error);
        }
        if std::env::var_os("C131_ORDER_BACK").is_some() {
            order_back(window);
        }
        if measuring && shell.viewport.is_some() {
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
        shell
    }
    #[cfg(target_os = "macos")]
    fn admit(
        &mut self,
        scene: OpenScene,
        window: &Window,
        bench: Option<bench::Bench>,
    ) -> Result<(), String> {
        self.stop_show(false);
        let profile_id = session::profile_for_document(&scene.document, self.studio.profile);
        let description = match scene.preview {
            Ok(plan) => {
                let retained = plan
                    .retained
                    .iter()
                    .filter(|field| match field.as_str() {
                        "toolRadii" | "shortcutsEnabled" | "carriedPilot" => false,
                        "paddleSettings" | "paddleEquipped" => {
                            !Metal::available(&scene.document, profile_id)
                        }
                        "selectedTool" => {
                            let selected = &scene.document.value()["selectedTool"];
                            selected != Tool::selected(&scene.document).id()
                                && Piece::equipped(&scene.document, profile_id).is_none()
                        }
                        _ => true,
                    })
                    .cloned()
                    .collect::<Vec<_>>();
                let description = if retained.is_empty() || scene.path.is_none() {
                    String::new()
                } else {
                    format!(
                        "Champs conservés sans effet natif : {}",
                        retained.join(", ")
                    )
                };
                let mut profile = vec![
                    Command::Render {
                        patch: plan.render_overrides(&scene.document)?,
                    },
                    Command::Profile {
                        id: profile_id.into(),
                    },
                ];
                if let Some(piece) = Piece::equipped(&scene.document, profile_id) {
                    profile.push(piece.place());
                }
                if let Some(v) = &mut self.viewport {
                    let profile = if v.bench.enabled() {
                        &[][..]
                    } else {
                        profile.as_slice()
                    };
                    v.apply(plan, profile)?;
                } else {
                    let mut v = native::NativeViewport::new(
                        window,
                        plan,
                        bench.unwrap_or_else(bench::Bench::from_env),
                    )?;
                    if !v.bench.enabled() {
                        v.core.apply_commands(&profile)?;
                    }
                    v.bench.mark("core_ready");
                    self.viewport = Some(v);
                }
                description
            }
            Err(reason) => {
                self.viewport = None;
                format!("Document conservé intégralement · aperçu indisponible : {reason}")
            }
        };
        self.release_scene(true);
        self.studio.admit(scene.document, scene.path);
        self.studio.profile = profile_id;
        self.scene_aim = [0.; 2];
        self.pending_camera = None;
        self.camera_settle = None;
        self.last_pointer = None;
        self.settings_view.drag = None;
        self.settings_view.wind_drag = None;
        self.retained = description;
        self.message = None;
        self.imports.begin();
        Ok(())
    }
    #[cfg(target_os = "macos")]
    fn open(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.cancel_settings_drag(cx);
        self.settle_camera();
        let ticket = self.imports.begin();
        let picker = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("Ouvrir une scène JSON".into()),
        });
        cx.spawn_in(window, async move |this, cx| {
            let read = match picker.await {
                Ok(Ok(Some(paths))) if paths.len() == 1 => {
                    let path = paths.into_iter().next().unwrap();
                    cx.background_executor()
                        .spawn(async move { documents::load(&path) })
                        .await
                }
                Ok(Ok(_)) => return,
                Ok(Err(e)) => Err(e.to_string()),
                Err(e) => Err(e.to_string()),
            };
            let _ = this.update_in(cx, |shell, window, cx| {
                let gate = shell.imports;
                if let Some(result) =
                    gate.complete(ticket, read, |scene| shell.admit(scene, window, None))
                {
                    shell.message = result.err();
                    cx.notify();
                }
            });
        })
        .detach();
    }
    #[cfg(target_os = "macos")]
    fn snapshot(&self) -> Result<SceneDocument, String> {
        Ok(self.studio.document().clone())
    }

    #[cfg(target_os = "macos")]
    fn save_to(&mut self, path: PathBuf) -> Result<(), String> {
        self.settle_camera();
        let snapshot = self.snapshot()?;
        documents::save(&path, &snapshot).map_err(|e| e.to_string())?;
        self.studio.store(snapshot, path);
        Ok(())
    }
    #[cfg(target_os = "macos")]
    fn save(&mut self, save_as: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.cancel_settings_drag(cx);
        let ticket = self.imports.begin();
        if !save_as && let Some(path) = self.studio.path().cloned() {
            self.message = self.save_to(path).err();
            cx.notify();
            return;
        }
        let picker = cx.prompt_for_new_path(std::path::Path::new("."), Some("scene.json"));
        cx.spawn_in(window, async move |this, cx| {
            let result = picker.await;
            let _ = this.update_in(cx, |shell, _, cx| {
                if ticket != shell.imports.current() {
                    return;
                }
                shell.message = match result {
                    Ok(Ok(Some(path))) => shell.save_to(path).err(),
                    Ok(Err(e)) => Some(e.to_string()),
                    Err(e) => Some(e.to_string()),
                    Ok(Ok(None)) => return,
                };
                cx.notify();
            });
        })
        .detach();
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
            if v.lost.load(std::sync::atomic::Ordering::Relaxed) != 0 {
                return;
            }
            v.paused = !v.paused;
            v.pause_clock();
            let result = if v.paused {
                if v.playback
                    .as_ref()
                    .is_some_and(|(playback, _)| playback.is_vj())
                {
                    v.stop_playback()
                } else {
                    Ok(())
                }
            } else {
                self.resume_vj()
            };
            if let Err(error) = result {
                self.stop_show(false);
                self.message = Some(error);
            }
        }
    }
    fn reset(&mut self) {
        #[cfg(target_os = "macos")]
        {
            self.stop_show(false);
            self.release_scene(true);
            if let Some(v) = &mut self.viewport {
                self.message = v.reset().err();
            }
        }
    }
    fn home(&mut self) {
        #[cfg(target_os = "macos")]
        self.settle_camera();
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            self.imports.begin();
            self.message = v
                .home()
                .and_then(|()| self.studio.camera(&v.core.get_camera_pose()))
                .err();
        }
    }

    #[cfg(target_os = "macos")]
    fn edit(
        &mut self,
        edit: Edit,
        group: Option<Gesture>,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        self.settle_camera();
        if group.is_none() {
            self.cancel_settings_drag(cx);
        }
        if matches!(
            edit,
            Edit::Tool(_) | Edit::Metal(_) | Edit::Select(_) | Edit::Profile(_) | Edit::Grid(_)
        ) {
            self.release_scene(true);
            self.scene_aim = [0.; 2];
        }
        let switching =
            matches!(&edit, Edit::Select(selection) if selection != self.studio.selected());
        if matches!(edit, Edit::ToolRadius(..))
            || matches!(edit, Edit::Slider(slider, _) if slider != controls::Slider::Wind)
        {
            self.yield_spectacle();
        } else {
            self.stop_show(switching);
        }
        let profile_edit = matches!(&edit, Edit::Profile(_));
        let viewport = &mut self.viewport;
        let mut applied = false;
        let result = self.studio.apply(edit, group, |commands| {
            #[cfg(test)]
            if let Some(events) = self.test_commands.as_mut() {
                events.extend(
                    commands
                        .iter()
                        .map(|command| serde_json::to_value(command).unwrap()),
                );
                applied = true;
                return Ok(());
            }
            if commands.is_empty() {
                applied = true;
                return Ok(());
            }
            if let Some(v) = viewport {
                v.apply_studio_commands(commands)?;
            } else if let Some(
                Command::RecipeDocument { document, .. } | Command::Decor { document, .. },
            ) = commands.first()
            {
                // A valid but unsupported file may have no preview on entry.
                // Recover a viewport when the user explicitly picks a new scene.
                let document = flame_core::document::parse(&document.to_string())
                    .map_err(|error| error.to_string())?;
                let plan = flame_core::recipe::DocumentRecipe::prepare(&document)?;
                let mut v = native::NativeViewport::new(window, plan, bench::Bench::from_env())?;
                v.apply_studio_commands(commands)?;
                *viewport = Some(v);
            } else {
                return Err("Aperçu indisponible. Choisissez une recette pour reprendre.".into());
            }
            applied = true;
            Ok(())
        });
        if applied {
            self.imports.begin();
            if profile_edit && self.viewport.is_some() {
                preferences::save_profile(self.studio.profile);
            }
            if switching {
                self.retained.clear();
            }
        }
        self.message = match result {
            Ok(message) => message,
            Err(error) => Some(error),
        };
        if switching && let Err(error) = self.resume_vj() {
            self.stop_show(false);
            self.message = Some(error);
        }
        self.input(cx);
    }

    fn orbit(&mut self, dx: f32, dy: f32, zoom: f32) {
        #[cfg(target_os = "macos")]
        if let Some(v) = &mut self.viewport {
            self.imports.begin();
            let o = v.orbit;
            self.message = match v.set_orbit(
                self.studio.document(),
                native::Orbit {
                    yaw: o.yaw - f64::from(dx) * 0.008,
                    pitch: o.pitch + f64::from(dy) * 0.006,
                    distance: o.distance * (1. - f64::from(zoom) * 0.004).clamp(0.5, 1.5),
                },
            ) {
                Ok(()) => {
                    self.pending_camera = Some(v.core.get_camera_pose());
                    None
                }
                Err(error) => Some(error),
            };
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (dx, dy, zoom);
    }

    #[cfg(target_os = "macos")]
    fn settle_camera(&mut self) {
        self.camera_settle = None;
        if let Some(pose) = self.pending_camera.take() {
            self.message = self.studio.camera(&pose).err();
        }
    }

    #[cfg(target_os = "macos")]
    fn schedule_camera_settle(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.pending_camera.is_some() {
            self.camera_settle = Some(cx.spawn_in(window, async |this, cx| {
                cx.background_executor()
                    .timer(std::time::Duration::from_millis(500))
                    .await;
                let _ = this.update_in(cx, |shell, _, cx| {
                    shell.settle_camera();
                    cx.notify();
                });
            }));
        }
    }
    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        #[cfg(target_os = "macos")]
        if self.export_key(event, window, cx) {
            window.prevent_default();
            cx.stop_propagation();
            return;
        }
        let modifiers = event.keystroke.modifiers;
        let key = event.keystroke.key.as_str();
        #[cfg(target_os = "macos")]
        {
            if key == "z" && (modifiers.platform || modifiers.control) && !modifiers.alt {
                let direction = if modifiers.shift {
                    Direction::Redo
                } else {
                    Direction::Undo
                };
                self.edit(Edit::History(direction), None, window, cx);
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            if key == "y"
                && modifiers.control
                && !modifiers.alt
                && !modifiers.platform
                && !modifiers.shift
            {
                self.edit(Edit::History(Direction::Redo), None, window, cx);
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
        }
        #[cfg(target_os = "macos")]
        if !modifiers.modified() && !modifiers.shift {
            if key == "escape"
                && (self.last_pointer.is_some()
                    || self.keyboard_trigger
                    || self.settings_view.drag.is_some()
                    || self.settings_view.wind_drag.is_some())
            {
                self.yield_spectacle();
                self.cancel_settings_drag(cx);
                self.release_scene(true);
                self.settle_camera();
                self.input(cx);
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            if key == "escape" && self.escape_show(window, cx) {
                self.input(cx);
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            if self.studio.document().value()["shortcutsEnabled"] != false
                && !self.settings_view.recipes_open
                && self.show_available()
                && let Some(change) = match key {
                    "f6" => Some(controls::SpeedChange::Half),
                    "f7" => Some(controls::SpeedChange::Normal),
                    "f8" => Some(controls::SpeedChange::Double),
                    _ => None,
                }
            {
                if !event.is_held {
                    self.change_speed(change, cx);
                }
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            let volume_key = matches!(key, "-" | "=") && self.volume_focused(window);
            if self.studio.document().value()["shortcutsEnabled"] != false
                && !self.settings_view.recipes_open
                && (matches!(key, "j" | "u")
                    || (key == "k" && spectacle::Playback::supports_score(self.studio.document()))
                    || volume_key)
                && self.show_available()
            {
                if !event.is_held || volume_key {
                    match key {
                        "j" => self.toggle_vj(window, cx),
                        "k" => self.toggle_spectacle(),
                        "u" => self.set_sound(None, cx),
                        "-" => self.set_sound(Some(-5), cx),
                        "=" => self.set_sound(Some(5), cx),
                        _ => unreachable!(),
                    }
                    self.input(cx);
                }
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            if self.studio.document().value()["shortcutsEnabled"] != false
                && let Some(tool) = Tool::ALL
                    .into_iter()
                    .find(|tool| tool.shortcut() == key && tool.available(self.studio.document()))
            {
                if !event.is_held {
                    self.edit(Edit::Tool(tool), None, window, cx);
                }
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
            if self.studio.document().value()["shortcutsEnabled"] != false
                && Metal::available(self.studio.document(), self.studio.profile)
                && let Some(metal) = Metal::ALL.into_iter().find(|metal| metal.shortcut() == key)
            {
                if !event.is_held {
                    self.edit(Edit::Metal(metal), None, window, cx);
                }
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
        }
        #[cfg(target_os = "macos")]
        if !modifiers.control
            && !modifiers.alt
            && !modifiers.platform
            && !self.settings_view.recipes_open
        {
            let shortcuts = self.studio.document().value()["shortcutsEnabled"] != false;
            let scene_focused = self.focus.is_focused(window) || window.focused(cx).is_none();
            let pause_key = key == "p"
                && shortcuts
                && !modifiers.shift
                && (scene_focused || self.settings_view.focus("pyro-vj").is_focused(window));
            if pause_key || (scene_focused && self.scene_key(event)) {
                if pause_key && !event.is_held {
                    self.toggle_pause();
                }
                self.input(cx);
                window.prevent_default();
                cx.stop_propagation();
                return;
            }
        }
        match key {
            #[cfg(target_os = "macos")]
            "o" if modifiers.platform => self.open(window, cx),
            #[cfg(target_os = "macos")]
            "s" if modifiers.platform => self.save(modifiers.shift, window, cx),
            "tab" if !modifiers.platform && !modifiers.control && !modifiers.alt => {
                if modifiers.shift {
                    window.focus_prev(cx);
                } else {
                    window.focus_next(cx);
                }
                #[cfg(target_os = "macos")]
                {
                    self.release_scene(true);
                    self.studio.gestures.seal();
                    self.cancel_settings_drag(cx);
                    self.settings_view.reveal_focus(window);
                }
            }
            #[cfg(target_os = "macos")]
            "escape" if self.settings_view.recipes_open => {
                self.settings_view.close_recipes(window, cx);
            }
            key if self.focus.is_focused(window) || window.focused(cx).is_none() => {
                if modifiers.platform || modifiers.alt || modifiers.control || modifiers.shift {
                    return;
                }
                match key {
                    #[cfg(not(target_os = "macos"))]
                    "space" => self.toggle_pause(),
                    "r" => self.reset(),
                    "h" => self.home(),
                    #[cfg(target_os = "macos")]
                    key @ ("s" | "m" | "l") => {
                        let tier = match key {
                            "s" => Tier::S,
                            "m" => Tier::M,
                            _ => Tier::L,
                        };
                        self.edit(Edit::Grid(tier), None, window, cx);
                    }
                    _ => return,
                }
            }
            _ => return,
        }
        self.input(cx);
        window.prevent_default();
        cx.stop_propagation();
    }

    #[cfg(not(target_os = "macos"))]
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
        #[cfg(target_os = "macos")]
        if let Some(job) = &self.export.job {
            if job.progress.device_lost() {
                self.stop_for_device_loss();
            }
            window.request_animation_frame();
            return self.export_progress(cx);
        }
        #[cfg(target_os = "macos")]
        let device_lost = self
            .viewport
            .as_ref()
            .is_some_and(|viewport| viewport.lost.load(std::sync::atomic::Ordering::Acquire) != 0);
        #[cfg(target_os = "macos")]
        if device_lost {
            if self.message.as_deref() != Some(exports::DEVICE_LOST)
                || self
                    .viewport
                    .as_ref()
                    .is_some_and(|viewport| !viewport.paused || viewport.audio.needs_monitoring())
                || self.show_active()
            {
                self.stop_for_device_loss();
            }
        } else {
            self.poll_audio_events();
        }
        #[cfg(target_os = "macos")]
        if !device_lost && let Some(viewport) = &mut self.viewport {
            if viewport.bench.due() {
                viewport.finish(serde_json::json!({"pid": std::process::id(),
                    "window_occlusion_visible": window_visible(window)}));
                cx.quit();
            } else {
                if let Some(error) = viewport.render(window, self.studio.document()) {
                    self.message = Some(error);
                }
            }
            window.request_animation_frame();
        }
        #[allow(unused_mut)]
        let mut root = div()
            .id("shell")
            .relative()
            .size_full()
            .font_family(UI_FONT)
            .text_color(rgb(0xf0eeeb))
            .text_size(px(15.))
            .capture_key_down(cx.listener(Self::key))
            .child(
                div()
                    .id("viewport-input")
                    .track_focus(&self.focus)
                    .role(Role::Group)
                    .aria_label("Scène interactive")
                    .absolute()
                    .size_full()
                    .when_some(
                        {
                            #[cfg(target_os = "macos")]
                            {
                                self.scene_reticle(window)
                            }
                            #[cfg(not(target_os = "macos"))]
                            {
                                None::<Div>
                            }
                        },
                        |view, reticle| view.child(reticle),
                    )
                    .on_mouse_move(cx.listener(|this, event: &MouseMoveEvent, window, cx| {
                        #[cfg(target_os = "macos")]
                        if this.last_pointer.is_none()
                            && event.pressed_button.is_none()
                            && this.look_scene(event.position, window)
                        {
                            this.input(cx);
                        }
                        #[cfg(not(target_os = "macos"))]
                        let _ = (this, event, window, cx);
                    }))
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, event: &MouseDownEvent, window, cx| {
                            #[cfg(target_os = "macos")]
                            {
                                this.camera_settle = None;
                                this.press_scene(event.position, window);
                            }
                            #[cfg(not(target_os = "macos"))]
                            {
                                this.last_pointer = Some(event.position);
                            }
                            window.focus(&this.focus, cx);
                            this.input(cx);
                        }),
                    )
                    .on_scroll(cx.listener(|this, event: &ScrollEvent, _window, cx| {
                        #[cfg(target_os = "macos")]
                        {
                            this.yield_spectacle();
                            if this.studio.document().preset() == "couloir" {
                                return;
                            }
                        }
                        this.orbit(0., 0., f32::from(event.delta.pixel_delta(px(20.)).y));
                        #[cfg(target_os = "macos")]
                        this.schedule_camera_settle(_window, cx);
                        this.input(cx);
                    })),
            );
        #[cfg(target_os = "macos")]
        {
            root = root.on_key_up(cx.listener(|this, event: &KeyUpEvent, window, cx| {
                if this.release_scene_key(&event.keystroke.key) {
                    this.input(cx);
                    window.prevent_default();
                    cx.stop_propagation();
                }
            }));
            let drag = cx.listener(|this, event: &MouseMoveEvent, window, cx| {
                this.move_settings_drag(event, cx);
                this.move_scene(event, window, cx);
            });
            let release = cx.listener(|this, event: &MouseUpEvent, window, cx| {
                this.release_settings_drag(event, window, cx);
                if this.last_pointer.is_some() {
                    this.release_scene(false);
                    this.settle_camera();
                    this.input(cx);
                    cx.stop_propagation();
                }
            });
            root = root.child(self.render_settings(cx)).child(
                canvas(
                    |_, _, _| (),
                    move |_, _, window, _| {
                        window.on_mouse_event(move |event, phase, window, cx| {
                            if phase == DispatchPhase::Capture {
                                drag(event, window, cx);
                            }
                        });
                        window.on_mouse_event(move |event: &MouseUpEvent, phase, window, cx| {
                            if phase == DispatchPhase::Capture && event.button == MouseButton::Left
                            {
                                release(event, window, cx);
                            }
                        });
                    },
                )
                .absolute(),
            );
        }
        #[cfg(target_family = "wasm")]
        {
            window.request_animation_frame();
            root = root.bg(rgb(0x13151b))
                .child(
                    div().absolute().top(px(20.)).left(px(24.)).flex().flex_col().gap_1()
                        .child(div().text_size(px(22.)).child("Flame Lab · natif"))
                        .child("Cœur Rust gelé · effet visuel")
                        .child("Interface seule")
                        .children(self.message.clone()),
                )
                .child(
                    div().absolute().bottom(px(20.)).left(px(24.)).flex().flex_col().gap_2()
                        .child(div().flex().gap_2().p_2().bg(rgb(0x202127))
                            .child(self.button("pause", 1, "Pause".into(), false, cx, Self::toggle_pause))
                            .child(self.button("reset", 2, "Réinitialiser".into(), false, cx, Self::reset))
                            .child(self.button("home", 3, "Caméra".into(), false, cx, Self::home)))
                        .child("Glisser : orbite · Molette : zoom · Espace : pause · R : réinitialiser · H : caméra · S/M/L : grille"),
                )
                .child(div().absolute().top(relative(0.4)).left(px(40.)).w(px(660.)).child(
                    "Interface GPUI web. Viewport non intégré : le contexte GPU du WebPlatform est privé dans le commit épinglé.",
                ));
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
    #[cfg(target_os = "macos")]
    let scene = match std::env::args_os().nth(1) {
        Some(path) => match documents::load(std::path::Path::new(&path)) {
            Ok(scene) => scene,
            Err(error) => {
                eprintln!("Ouverture impossible : {error}");
                std::process::exit(1);
            }
        },
        None => {
            let tier = match std::env::var("C131_TIER").as_deref() {
                Ok("S") => Tier::S,
                Ok("L") => Tier::L,
                _ => Tier::M,
            };
            OpenScene::initial(tier)
        }
    };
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
        // GPUI 0.3 : `open_window` rend une tâche ; la lâcher annulerait l'ouverture.
        let opened = cx.open_window(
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
                    cx.new(|cx| Shell::new(window, cx, bench, scene))
                }
                #[cfg(not(target_os = "macos"))]
                {
                    cx.new(|cx| Shell::new(window, cx))
                }
            },
        );
        cx.spawn(async move |_| {
            opened.await.expect("window");
        })
        .detach();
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
