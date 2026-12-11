//! Pont Native Shell 0.9 (NSH) pour Flame Lab.

use nsh_platform_gpui::{
    AppOptions, AppView, AssetBase, Bundle, ComponentContext, NativeComponent,
    gpui::{AnyElement, App, AppContext as _, Bounds, Context, Entity, Pixels, Window},
};
use serde_json::{Value as JsonValue, json};
use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    rc::Rc,
};

pub const VIEWPORT: &str = "flame/viewport";

/// État partagé entre le composant TSX `flame/viewport` et l’hôte GPUI.
#[derive(Default)]
pub struct ViewportSlot {
    pub bounds: Option<Bounds<Pixels>>,
    pub recipe: Option<String>,
    pub recipe_dirty: bool,
    pub profile: Option<String>,
    pub profile_dirty: bool,
    pub tier: Option<String>,
    pub tier_dirty: bool,
    pub tool: Option<String>,
    pub tool_dirty: bool,
    pub palette: Option<String>,
    pub palette_dirty: bool,
    pub ambience: Option<String>,
    pub ambience_dirty: bool,
    pub cinema: Option<bool>,
    pub rain: Option<bool>,
    pub playing: Option<bool>,
    pub speed: Option<f64>,
    pub settings: Option<String>,
    pub settings_dirty: bool,
    pub context: Option<ComponentContext>,
    pub fresh: bool,
    pub reset_requested: bool,
    pub step_requested: bool,
    pub camera_reset: bool,
    pub orbit_delta: (f32, f32),
    pub zoom_delta: f32,
    pub tool_pointer: Option<[f64; 2]>,
    pub tool_pointer_dirty: bool,
    pub tool_release_requested: bool,
    pub cast_spell: Option<String>,
    pub detonate_requested: bool,
    pub export_photo_requested: bool,
}

pub type SharedSlot = Rc<RefCell<ViewportSlot>>;

struct ViewportComponent {
    slot: SharedSlot,
}

impl NativeComponent for ViewportComponent {
    fn render(&mut self, _: &mut Window, _: &mut App) -> Option<AnyElement> {
        None
    }

    fn placed(&mut self, bounds: Option<Bounds<Pixels>>) {
        self.slot.borrow_mut().bounds = bounds;
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>, _: &mut Window, _: &mut App) {
        let mut slot = self.slot.borrow_mut();
        match name {
            "recipe" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.recipe != next {
                    slot.recipe = next;
                    slot.recipe_dirty = true;
                }
            }
            "profile" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.profile != next {
                    slot.profile = next;
                    slot.profile_dirty = true;
                }
            }
            "tier" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.tier != next {
                    slot.tier = next;
                    slot.tier_dirty = true;
                }
            }
            "tool" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.tool != next {
                    slot.tool = next;
                    slot.tool_dirty = true;
                }
            }
            "palette" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.palette != next {
                    slot.palette = next;
                    slot.palette_dirty = true;
                }
            }
            "ambience" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.ambience != next {
                    slot.ambience = next;
                    slot.ambience_dirty = true;
                }
            }
            "cinema" => slot.cinema = value.and_then(JsonValue::as_bool),
            "rain" => slot.rain = value.and_then(JsonValue::as_bool),
            "playing" => slot.playing = value.and_then(JsonValue::as_bool),
            "speed" => slot.speed = value.and_then(JsonValue::as_f64),
            "settings" => {
                let next = value.and_then(JsonValue::as_str).map(str::to_owned);
                if slot.settings != next {
                    slot.settings = next;
                    slot.settings_dirty = true;
                }
            }
            _ => {}
        }
    }

    fn command(&mut self, name: &str, payload: &JsonValue, _: &mut Window, _: &mut App) {
        let mut slot = self.slot.borrow_mut();
        match name {
            "reset" => slot.reset_requested = true,
            "play" => slot.playing = Some(true),
            "pause" => slot.playing = Some(false),
            "step" => {
                slot.playing = Some(false);
                slot.step_requested = true;
            }
            "cameraReset" => slot.camera_reset = true,
            "orbit" => {
                let dx = payload.get("dx").and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                let dy = payload.get("dy").and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                slot.orbit_delta.0 += dx;
                slot.orbit_delta.1 += dy;
            }
            "zoom" => {
                let delta = payload.get("delta").and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                slot.zoom_delta += delta;
            }
            "toolPointer" => {
                let active = payload.get("active").and_then(JsonValue::as_bool).unwrap_or(false);
                if active {
                    let u = payload.get("u").and_then(JsonValue::as_f64).unwrap_or(0.0);
                    let v = payload.get("v").and_then(JsonValue::as_f64).unwrap_or(0.0);
                    slot.tool_pointer = Some([u.clamp(-1.0, 1.0), v.clamp(-1.0, 1.0)]);
                    slot.tool_pointer_dirty = true;
                } else {
                    slot.tool_pointer = None;
                    slot.tool_release_requested = true;
                }
            }
            "castSpell" => {
                slot.cast_spell = payload
                    .get("id")
                    .and_then(JsonValue::as_str)
                    .map(str::to_owned);
            }
            "detonate" => slot.detonate_requested = true,
            "exportPhoto" => slot.export_photo_requested = true,
            _ => {}
        }
    }
}

impl Drop for ViewportComponent {
    fn drop(&mut self) {
        let mut slot = self.slot.borrow_mut();
        slot.context = None;
        slot.bounds = None;
    }
}

/// Renvoie les mesures de cadence et l’état moteur vers `onStats` dans `ui/App.tsx`.
pub fn emit_stats(
    slot: &SharedSlot,
    fps: f64,
    frame_ms: f64,
    steps: u64,
    recipe: &str,
    profile: &str,
    host: &str,
    notice: Option<&str>,
) {
    if let Some(context) = slot.borrow().context.as_ref() {
        context.emit(
            "stats",
            json!({
                "fps": fps,
                "frameMs": frame_ms,
                "steps": steps,
                "recipe": recipe,
                "profile": profile,
                "host": host,
                "notice": notice.unwrap_or(""),
            }),
        );
    }
}

/// Monte le bundle NSH `path` et enregistre `flame/viewport`.
pub fn open_ui<T: 'static>(
    path: &Path,
    slot: SharedSlot,
    window: &mut Window,
    cx: &mut Context<T>,
) -> Result<Entity<AppView>, String> {
    // SAFETY: bundle produit localement par `nsh build -o .nsh/bundle` depuis `ui/`.
    let bundle = unsafe { Bundle::read_trusted(path) }
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let asset_base = path
        .parent()
        .map(|dir| dir.join("assets"))
        .filter(|dir| dir.is_dir())
        .map(AssetBase::Directory);
    let options = AppOptions {
        app_id: "local.flamelab.ui".into(),
        title: "Flame Lab".into(),
        transparent: true,
        inline_root: true,
        asset_base,
        ..AppOptions::default()
    };
    let view = cx.new(|cx| AppView::new(options, window, cx));
    let factory_slot = slot.clone();
    view.read(cx).register_component(
        VIEWPORT,
        Rc::new(move |context: ComponentContext| -> Box<dyn NativeComponent> {
            let mut slot = factory_slot.borrow_mut();
            slot.context = Some(context);
            slot.fresh = true;
            drop(slot);
            Box::new(ViewportComponent {
                slot: factory_slot.clone(),
            })
        }),
    );
    view.update(cx, |view, _| {
        view.on_error(|message| eprintln!("interface NSH Flame Lab : {message}"));
        view.load(nsh_platform_gpui::App::Js(bundle));
    });
    Ok(view)
}

/// Chemin du bundle NSH : `FLAME_UI_BUNDLE`, sinon `ui/.nsh/bundle/bundle.nshc`.
pub fn bundle_path() -> PathBuf {
    std::env::var_os("FLAME_UI_BUNDLE").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/.nsh/bundle/bundle.nshc"),
        PathBuf::from,
    )
}
