use flame_core::{
    document::{SceneDocument, parse},
    grid::Tier,
    render::CameraPose,
    species::Palette,
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::LazyLock;

pub(crate) const LIMIT: i16 = 100;
pub(crate) const PROFILES: [(&str, &str); 5] = [
    ("basic", "Basique"),
    ("fluid", "Fluide"),
    ("balanced", "Équilibré"),
    ("detailed", "Détaillé"),
    ("ultra", "Ultra"),
];
pub(crate) const TIERS: [Tier; 4] = [Tier::S, Tier::M, Tier::L, Tier::XL];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Slider {
    Size,
    Liveliness,
    Smoke,
    Color,
    Wind,
}
impl Slider {
    pub const ALL: [Self; 5] = [
        Self::Size,
        Self::Liveliness,
        Self::Smoke,
        Self::Color,
        Self::Wind,
    ];
    pub fn label(self) -> &'static str {
        match self {
            Self::Size => "Taille",
            Self::Liveliness => "Nervosité",
            Self::Smoke => "Fumée",
            Self::Color => "Couleur",
            Self::Wind => "Vent",
        }
    }

    pub fn patch(self, preset: &str, position: i16) -> Value {
        let values = &source(preset).values;
        let base = &values[1][self as usize];
        let position = position.clamp(-LIMIT, LIMIT);
        if position == 0 {
            return base.clone();
        }
        let end = &values[if position < 0 { 0 } else { 2 }][self as usize];
        if position.abs() == LIMIT {
            return end.clone();
        }
        fn interpolate(a: &Value, b: &Value, t: f64) -> Value {
            match a {
                Value::Object(a) => Value::Object(
                    a.iter()
                        .map(|(key, value)| (key.clone(), interpolate(value, &b[key], t)))
                        .collect(),
                ),
                Value::Array(a) => Value::Array(
                    a.iter()
                        .enumerate()
                        .map(|(i, value)| interpolate(value, &b[i], t))
                        .collect(),
                ),
                _ => {
                    let a = a.as_f64().expect("ancre C78 numérique");
                    let b = b.as_f64().expect("ancre C78 numérique");
                    json!(a + (b - a) * t)
                }
            }
        }
        interpolate(base, end, (f64::from(position) / f64::from(LIMIT)).abs())
    }

    pub fn position(self, document: &SceneDocument) -> Option<i16> {
        fn close(expected: &Value, actual: &Value) -> bool {
            if let Some(expected) = expected.as_array() {
                return actual.as_array().is_some_and(|actual| {
                    expected.len() == actual.len()
                        && expected
                            .iter()
                            .zip(actual)
                            .all(|(expected, actual)| close(expected, actual))
                });
            }
            expected
                .as_f64()
                .zip(actual.as_f64())
                .is_some_and(|(a, b)| (a - b).abs() <= 4. * f64::EPSILON * a.abs().max(b.abs()))
        }
        let preset = document.preset();
        let base = &source(preset).values[1][self as usize];
        std::iter::once(0)
            .chain((1..=LIMIT).flat_map(|i| [i, -i]))
            .find(|&position| {
                let patch = self.patch(preset, position);
                patch
                    .as_object()
                    .expect("groupes C78")
                    .iter()
                    .all(|(group, fields)| {
                        fields
                            .as_object()
                            .expect("champs C78")
                            .iter()
                            .all(|(key, expected)| {
                                let actual = document.value()[group]
                                    .get(key)
                                    .unwrap_or(&base[group][key]);
                                close(expected, actual)
                            })
                    })
            })
    }

    pub fn value_text(position: Option<i16>) -> String {
        match position {
            Some(0) => "0 %".into(),
            Some(value) => format!("{value:+} %"),
            None => "Personnalisé".into(),
        }
    }
}

#[derive(Deserialize)]
struct Source {
    document: Value,
    values: Vec<[Value; 5]>,
}

fn source(preset: &str) -> &'static Source {
    static DATA: LazyLock<Vec<Source>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../assets/c145-settings.json"))
            .expect("export TSL C145a")
    });
    DATA.iter()
        .find(|source| source.document["preset"] == preset)
        .expect("recette du document v1")
}

pub(crate) fn default_document(
    preset: &str,
    tier: Tier,
    camera: Option<&CameraPose>,
) -> Result<SceneDocument, String> {
    let mut document = source(preset).document.clone();
    document["tier"] = json!(tier);
    if let Some(camera) = camera {
        document["camera"] = json!(camera);
    }
    parse(&document.to_string()).map_err(|error| error.to_string())
}

pub(crate) fn edit_slider(
    document: &SceneDocument,
    slider: Slider,
    position: i16,
) -> Result<SceneDocument, String> {
    let mut next = document.value().clone();
    let patch = slider.patch(document.preset(), position);
    for (group, fields) in patch.as_object().expect("groupes C78") {
        next[group]
            .as_object_mut()
            .expect("groupe v1")
            .extend(fields.as_object().expect("champs C78").clone());
    }
    parse(&next.to_string()).map_err(|error| error.to_string())
}

/// Convert document changes to live patches, including fields restored to
/// their recipe default by undo. Only C78 fields are changed here.
pub(crate) fn delta(
    before: &SceneDocument,
    after: &SceneDocument,
) -> (Map<String, Value>, Map<String, Value>) {
    let base = &source(after.preset()).values[1];
    let mut simulation = Map::new();
    let mut render = Map::new();
    for patch in base {
        for (group, fields) in patch.as_object().expect("groupes C78") {
            let mut changed = Map::new();
            for (key, default) in fields.as_object().expect("champs C78") {
                if before.value()[group].get(key) != after.value()[group].get(key) {
                    changed.insert(
                        key.clone(),
                        after.value()[group].get(key).unwrap_or(default).clone(),
                    );
                }
            }
            if group == "render" {
                render.extend(changed);
            } else if !changed.is_empty() {
                simulation
                    .entry(group.clone())
                    .or_insert_with(|| json!({}))
                    .as_object_mut()
                    .expect("groupe de simulation")
                    .extend(changed);
            }
        }
    }
    (simulation, render)
}

#[cfg(test)]
mod tests {
    use super::{LIMIT, Slider, Source, Tier, Value, default_document, json};
    use std::process::Command;

    #[test]
    fn c78_matches_all_10050_tsl_positions() {
        let export = |args: &[&str]| {
            let output = Command::new("node")
                .arg("--experimental-strip-types")
                .arg(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../scripts/refonte/c145-settings.mjs"
                ))
                .args(args)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            output.stdout
        };
        assert_eq!(export(&[]), include_bytes!("../assets/c145-settings.json"));
        let recipes: Vec<Source> = serde_json::from_slice(&export(&["--positions"])).unwrap();
        assert_eq!(recipes.len(), 10);
        let mut count = 0;
        for recipe in recipes {
            let name = recipe.document["preset"].as_str().unwrap();
            let document = default_document(name, Tier::M, None).unwrap();
            for slider in Slider::ALL {
                assert_eq!(slider.position(&document), Some(0), "{name} {slider:?}");
                for (index, values) in recipe.values.iter().enumerate() {
                    let position = index as i16 - LIMIT;
                    let actual = slider.patch(name, position);
                    let expected = &values[slider as usize];
                    // JS emits integral numbers without a fractional suffix.
                    assert_eq!(
                        canonical(actual),
                        canonical(expected.clone()),
                        "{name} {slider:?} {position}"
                    );
                    count += 1;
                }
            }
        }
        assert_eq!(count, 10_050);
    }

    fn canonical(value: Value) -> Value {
        match value {
            Value::Object(map) => {
                Value::Object(map.into_iter().map(|(k, v)| (k, canonical(v))).collect())
            }
            Value::Array(array) => Value::Array(array.into_iter().map(canonical).collect()),
            Value::Number(number) => json!(number.as_f64().unwrap()),
            other => other,
        }
    }
}

use crate::{
    Shell,
    history::Direction,
    input::{Metal, Tool},
    inspector,
    session::{Edit, Selection, settings_commands},
    wind::{Change as WindChange, Parameter, Preset as WindPreset, WindDrag},
};
use gpui::{prelude::*, *};
use std::{cell::Cell, rc::Rc, time::Instant};

mod speed;
pub(crate) use speed::SpeedChange;

const ACTIONS_ROW: usize = 0;
const RECIPES_ROW: usize = 1;
const PROFILES_ROW: usize = 2;
const GRID_ROW: usize = 3;
const FIRST_SLIDER_ROW: usize = 4;
const TOOLS_ROW: usize = FIRST_SLIDER_ROW + 5;
const SHOW_ROW: usize = TOOLS_ROW + 1;
const SPEED_ROW: usize = SHOW_ROW + 1;
const WIND_ROW: usize = SPEED_ROW + 1;
const WIND_PRESETS_ROW: usize = WIND_ROW + 1;
const WIND_DIAL_ROW: usize = WIND_ROW + 2;
const FIRST_WIND_VALUE_ROW: usize = WIND_ROW + 3;

const ACTION_IDS: [&str; 8] = [
    "toggle-settings",
    "pause",
    "undo",
    "redo",
    "reset",
    "home",
    "open",
    "save",
];
const GRID_IDS: [&str; 4] = ["grid-s", "grid-m", "grid-l", "grid-xl"];
fn slider_id(slider: Slider) -> &'static str {
    match slider {
        Slider::Size => "slider-taille",
        Slider::Liveliness => "slider-nervosite",
        Slider::Smoke => "slider-fumee",
        Slider::Color => "slider-couleur",
        Slider::Wind => "slider-vent",
    }
}

struct ControlFocus {
    id: String,
    row: usize,
    handle: FocusHandle,
}

pub(crate) struct SliderDraft {
    slider: Slider,
    position: i16,
    document: SceneDocument,
}

pub(crate) struct SettingsView {
    controls: Vec<ControlFocus>,
    scroll: ScrollHandle,
    bounds: [Rc<Cell<Bounds<Pixels>>>; 5],
    settings_open: bool,
    pub recipes_open: bool,
    pub drag: Option<SliderDraft>,
    speed_bounds: Rc<Cell<Bounds<Pixels>>>,
    speed_drag: bool,
    #[cfg(test)]
    test_clock: crate::clock::Clock,
    wind_open: bool,
    pub(crate) wind_parameter: Parameter,
    pub(crate) wind_bounds: Rc<Cell<Bounds<Pixels>>>,
    pub wind_drag: Option<WindDrag>,
}

impl SettingsView {
    pub fn new(cx: &App) -> Self {
        let controls = ACTION_IDS
            .into_iter()
            .map(|id| (ACTIONS_ROW, id.to_owned()))
            .chain(std::iter::once((RECIPES_ROW, "recipes".into())))
            .chain(
                flame_core::recipe::native_catalogue()
                    .iter()
                    .map(|entry| (RECIPES_ROW, format!("recipe-{}", entry.id))),
            )
            .chain(
                flame_core::scene::studio_decors()
                    .iter()
                    .map(|entry| (RECIPES_ROW, format!("decor-{}", entry.id))),
            )
            .chain(
                PROFILES
                    .into_iter()
                    .map(|(id, _)| (PROFILES_ROW, id.to_owned())),
            )
            .chain(GRID_IDS.into_iter().map(|id| (GRID_ROW, id.to_owned())))
            .chain(
                (0..if std::env::var("FLAME_NATIVE_SPECIES").as_deref() == Ok("on") {
                    8
                } else {
                    0
                })
                    .flat_map(|i| {
                        ["couleur", "flash", "boule"]
                            .map(|command| (GRID_ROW, format!("source-{command}-{i}")))
                    }),
            )
            .chain(
                Slider::ALL
                    .into_iter()
                    .enumerate()
                    .map(|(i, slider)| (FIRST_SLIDER_ROW + i, slider_id(slider).to_owned())),
            )
            .chain(Tool::ALL.map(|tool| (TOOLS_ROW, format!("tool-{}", tool.id()))))
            .chain(Metal::ALL.map(|metal| (TOOLS_ROW, format!("tool-{}", metal.id()))))
            .chain(
                [50, 75, 100, 150, 200]
                    .map(|percent| (TOOLS_ROW, format!("tool-radius-{percent}"))),
            )
            .chain(crate::show_controls::BUTTONS.map(|id| (SHOW_ROW, id.to_owned())))
            .chain(speed::IDS.map(|id| (SPEED_ROW, id.to_owned())))
            .chain(std::iter::once((WIND_ROW, "wind-settings".into())))
            .chain(WindPreset::ALL.map(|preset| (WIND_PRESETS_ROW, preset.label().into())))
            .chain(std::iter::once((WIND_DIAL_ROW, "wind-dial".into())))
            .chain(
                Parameter::ALL
                    .into_iter()
                    .enumerate()
                    .flat_map(|(i, parameter)| {
                        ["mode", "minus", "plus"].map(|part| {
                            (
                                FIRST_WIND_VALUE_ROW + i,
                                format!("wind-{}-{part}", parameter.id()),
                            )
                        })
                    }),
            )
            .chain(
                crate::exports::BUTTONS
                    .into_iter()
                    .map(|id| (ACTIONS_ROW, id.to_owned())),
            )
            .enumerate()
            .map(|(index, (row, id))| ControlFocus {
                id,
                row,
                handle: cx.focus_handle().tab_index(index as isize).tab_stop(true),
            })
            .collect();
        Self {
            controls,
            scroll: ScrollHandle::new(),
            bounds: std::array::from_fn(|_| Rc::new(Cell::new(Bounds::default()))),
            settings_open: true,
            recipes_open: false,
            drag: None,
            speed_bounds: Rc::new(Cell::new(Bounds::default())),
            speed_drag: false,
            #[cfg(test)]
            test_clock: Default::default(),
            wind_open: false,
            wind_parameter: Parameter::Bearing,
            wind_bounds: Rc::new(Cell::new(Bounds::default())),
            wind_drag: None,
        }
    }

    pub(crate) fn focus(&self, id: &str) -> &FocusHandle {
        &self
            .controls
            .iter()
            .find(|control| control.id == id)
            .expect("contrôle enregistré")
            .handle
    }

    pub fn reveal_focus(&self, window: &Window) {
        if let Some(control) = self
            .controls
            .iter()
            .find(|control| control.handle.is_focused(window))
        {
            self.scroll.scroll_to_item(control.row);
        }
    }

    pub fn close_recipes(&mut self, window: &mut Window, cx: &mut App) {
        self.recipes_open = false;
        self.focus("recipes").focus(window, cx);
        self.reveal_focus(window);
    }

    fn position(&self, slider: Slider, x: Pixels) -> i16 {
        let track = self.bounds[slider as usize].get();
        let width = f32::from(track.size.width).max(1.);
        let ratio = (f32::from(x - track.origin.x) / width).clamp(0., 1.);
        (ratio.mul_add(f32::from(LIMIT) * 2., -f32::from(LIMIT))).round() as i16
    }
}

#[derive(Clone)]
pub(crate) enum Action {
    Export(crate::exports::Control),
    ToggleSettings,
    Pause,
    Reset,
    Home,
    Open,
    Save,
    Recipes,
    Spectacle,
    PyroVj,
    PickVj(bool),
    Sound(Option<i16>),
    Speed(SpeedChange),
    WindPanel,
    WindParameter(Parameter),
    SourcePalette(String, Palette),
    Setting(Edit),
}

impl Shell {
    pub(crate) fn release_window_input(&mut self, for_export: bool, cx: &mut Context<Self>) {
        self.cancel_settings_drag(cx);
        self.studio.gestures.seal();
        self.release_scene_input(true, for_export);
        self.settle_camera();
    }

    pub fn observe_settings_window(&self, window: &mut Window, cx: &mut Context<Self>) {
        cx.observe_window_activation(window, |this, window, cx| {
            if !window.is_window_active() && this.export.job.is_none() {
                this.release_window_input(false, cx);
                cx.notify();
            }
        })
        .detach();
        cx.on_blur(&self.focus, window, |this, _, cx| {
            if this.export.job.is_some() {
                return;
            }
            this.release_scene(true);
            this.settle_camera();
            cx.notify();
        })
        .detach();
        cx.on_blur(
            self.settings_view.focus("wind-dial"),
            window,
            |this, _, cx| {
                if this.export.job.is_none() {
                    this.cancel_wind(cx);
                }
            },
        )
        .detach();
        for slider in Slider::ALL {
            let focus = self.settings_view.focus(slider_id(slider));
            cx.on_blur(focus, window, move |this, _, cx| {
                if this.export.job.is_none()
                    && this
                        .settings_view
                        .drag
                        .as_ref()
                        .is_some_and(|draft| draft.slider == slider)
                {
                    this.cancel_slider(cx);
                }
            })
            .detach();
        }
    }

    fn control_action(&mut self, action: &Action, window: &mut Window, cx: &mut Context<Self>) {
        if let Action::Export(control) = action {
            self.export_control(*control, window, cx);
            return;
        }
        self.studio.gestures.seal();
        self.cancel_settings_drag(cx);
        match action {
            Action::Export(_) => unreachable!(),
            Action::ToggleSettings => {
                self.settings_view.settings_open = !self.settings_view.settings_open;
                self.settings_view.recipes_open = false;
                self.settings_view.reveal_focus(window);
            }
            Action::SourcePalette(id, palette) => {
                if let Some(viewport) = &mut self.viewport {
                    self.message = viewport
                        .apply_studio_commands(&[flame_core::session::Command::SourcePalette {
                            id: id.clone(),
                            palette: *palette,
                        }])
                        .err();
                }
            }
            Action::Speed(change) => self.change_speed(*change, cx),
            Action::Pause => self.toggle_pause(),
            Action::Reset => self.reset(),
            Action::Home => self.home(),
            Action::Open => self.open(window, cx),
            Action::Save => self.save(false, window, cx),
            Action::Recipes => {
                self.settings_view.recipes_open = !self.settings_view.recipes_open;
                self.settings_view.reveal_focus(window);
            }
            Action::Spectacle => self.toggle_spectacle(),
            Action::PyroVj => self.toggle_vj(window, cx),
            Action::PickVj(mic) => self.pick_vj(*mic, window, cx),
            Action::Sound(volume) => {
                if volume.is_some() {
                    self.yield_spectacle();
                }
                self.set_sound(*volume, cx);
            }
            Action::WindPanel => {
                self.yield_spectacle();
                self.settings_view.wind_open = !self.settings_view.wind_open;
            }
            Action::WindParameter(parameter) => {
                self.yield_spectacle();
                self.settings_view.wind_parameter = *parameter;
                self.settings_view.focus("wind-dial").focus(window, cx);
                self.settings_view.reveal_focus(window);
            }
            Action::Setting(edit) => self.edit(edit.clone(), None, window, cx),
        }
        self.input(cx);
    }

    pub(crate) fn setting_button(
        &self,
        id: &str,
        label: impl Into<SharedString>,
        action: Option<Action>,
        cx: &Context<Self>,
    ) -> Stateful<Div> {
        let label = label.into();
        let focus = self.settings_view.focus(id).clone();
        let button = div()
            .id(SharedString::from(id.to_owned()))
            .accessibility_id(SharedString::from(id.to_owned()))
            .role(Role::Button)
            .aria_label(label.clone())
            .track_focus(&focus)
            .min_h(px(29.))
            .px_2()
            .py_1()
            .rounded_sm()
            .border_1()
            .border_color(rgb(0x42424b))
            .bg(rgb(0x292a31))
            .focus(|style| style.border_color(rgb(0xffc077)))
            .text_color(rgb(if action.is_some() { 0xf0eeeb } else { 0xbebec9 }))
            .child(Text::new_inaccessible(label));
        let Some(action) = action else { return button };
        let key_action = action.clone();
        button
            .cursor_pointer()
            .hover(|style| style.bg(rgb(0x393a45)))
            .on_click(cx.listener(move |this, _, window, cx| {
                focus.focus(window, cx);
                this.control_action(&action, window, cx);
            }))
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                let key = &event.keystroke;
                if !key.modifiers.modified() && matches!(key.key.as_str(), "enter" | "space") {
                    if !event.is_held {
                        this.control_action(&key_action, window, cx);
                    }
                    window.prevent_default();
                    cx.stop_propagation();
                }
            }))
    }

    pub(crate) fn choice(
        &self,
        id: &str,
        label: impl Into<SharedString>,
        selected: bool,
        edit: Edit,
        cx: &Context<Self>,
    ) -> Stateful<Div> {
        self.setting_button(id, label, Some(Action::Setting(edit)), cx)
            .aria_toggled(if selected {
                Toggled::True
            } else {
                Toggled::False
            })
            .when(selected, |button| button.bg(rgb(0x76421f)))
    }

    fn render_slider(&self, slider: Slider, cx: &Context<Self>) -> impl IntoElement {
        let position = self
            .settings_view
            .drag
            .as_ref()
            .filter(|draft| draft.slider == slider)
            .map(|draft| draft.position)
            .or_else(|| self.studio.position(slider));
        let value = position.unwrap_or(0);
        let fraction = (f32::from(value) + f32::from(LIMIT)) / (f32::from(LIMIT) * 2.);
        let value_text = Slider::value_text(position);
        let id = slider_id(slider);
        let focus = self.settings_view.focus(id).clone();
        let bounds = self.settings_view.bounds[slider as usize].clone();
        let weak = cx.entity().downgrade();
        let mut track = div()
            .id(id)
            .accessibility_id(id)
            .role(Role::Slider)
            .aria_label(slider.label())
            .aria_value(value_text.clone())
            .aria_numeric_value(f64::from(value))
            .aria_min_numeric_value(-f64::from(LIMIT))
            .aria_max_numeric_value(f64::from(LIMIT))
            .aria_numeric_value_step(1.)
            .aria_orientation(Orientation::Horizontal)
            .track_focus(&focus)
            .relative()
            .h(px(23.))
            .w_full()
            .min_w_0()
            .cursor_pointer()
            .rounded_sm()
            .border_1()
            .border_color(rgb(0x202127))
            .focus(|style| style.border_color(rgb(0xffc077)))
            .debug_selector(move || id.to_owned())
            .child(
                canvas(
                    move |bounds_now, _, _| bounds.set(bounds_now),
                    |_, _, _, _| {},
                )
                .absolute()
                .left(px(7.))
                .right(px(7.))
                .h_full(),
            )
            .child(
                div()
                    .absolute()
                    .left(px(7.))
                    .right(px(7.))
                    .top(px(9.))
                    .h(px(4.))
                    .bg(rgb(0x4b4d57))
                    .rounded_sm()
                    .child(
                        div()
                            .absolute()
                            .left(relative(0.5))
                            .top(px(-3.))
                            .w(px(1.))
                            .h(px(10.))
                            .bg(rgb(0xa6a7b3)),
                    )
                    .child(
                        div()
                            .absolute()
                            .left(relative(fraction))
                            .ml(px(-6.))
                            .top(px(-4.))
                            .w(px(12.))
                            .h(px(12.))
                            .rounded_full()
                            .bg(rgb(0xffad6a)),
                    ),
            )
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, event: &MouseDownEvent, window, cx| {
                    focus.focus(window, cx);
                    this.cancel_settings_drag(cx);
                    this.studio.gestures.seal();
                    let value = this.settings_view.position(slider, event.position.x);
                    this.preview_slider(slider, value, cx);
                    cx.stop_propagation();
                }),
            )
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                let key = &event.keystroke;
                if key.modifiers.modified() {
                    return;
                }
                let current = this.studio.position(slider).unwrap_or(0);
                let value = match key.key.as_str() {
                    "left" | "down" => current - 1,
                    "right" | "up" => current + 1,
                    "pageup" => current + 10,
                    "pagedown" => current - 10,
                    "home" => -LIMIT,
                    "end" => LIMIT,
                    _ => return,
                };
                this.cancel_settings_drag(cx);
                let group = this.studio.gestures.key(
                    slider.label(),
                    &key.key,
                    Instant::now(),
                    event.is_held,
                );
                this.edit(Edit::Slider(slider, value), Some(group), window, cx);
                window.prevent_default();
                cx.stop_propagation();
            }));
        for (action, step) in [
            (AccessibleAction::Increment, 1),
            (AccessibleAction::Decrement, -1),
        ] {
            let weak = weak.clone();
            track = track.on_a11y_action(action, move |_, window, cx| {
                _ = weak.update(cx, |this, cx| {
                    let value = this.studio.position(slider).unwrap_or(0) + step;
                    this.edit(Edit::Slider(slider, value), None, window, cx);
                });
            });
        }
        track = track.on_a11y_action(AccessibleAction::SetValue, move |data, window, cx| {
            if let Some(accesskit::ActionData::NumericValue(value)) = data
                && value.is_finite()
            {
                let value = value.clamp(-f64::from(LIMIT), f64::from(LIMIT)).round() as i16;
                _ = weak.update(cx, |this, cx| {
                    this.edit(Edit::Slider(slider, value), None, window, cx)
                });
            }
        });
        div()
            .flex()
            .flex_col()
            .child(
                div()
                    .flex()
                    .justify_between()
                    .child(Text::new_inaccessible(SharedString::from(slider.label())))
                    .child(Text::new_inaccessible(SharedString::from(value_text))),
            )
            .child(track)
    }

    pub(crate) fn apply_settings_preview(
        &mut self,
        before: &SceneDocument,
        after: &SceneDocument,
    ) -> Result<(), String> {
        let commands = settings_commands(before, after)?;
        if commands
            .iter()
            .any(|command| matches!(command, crate::Command::Wind { .. }))
        {
            self.stop_show(false);
        } else if !commands.is_empty() {
            self.yield_spectacle();
        }
        #[cfg(test)]
        if let Some(events) = self.test_commands.as_mut() {
            events.extend(
                commands
                    .iter()
                    .map(|command| serde_json::to_value(command).unwrap()),
            );
            return Ok(());
        }
        self.viewport
            .as_mut()
            .ok_or("Aperçu indisponible. Choisissez une recette pour reprendre.")?
            .apply_studio_commands(&commands)
    }

    fn preview_slider(&mut self, slider: Slider, position: i16, cx: &mut Context<Self>) -> bool {
        let committed = self.studio.document();
        let draft = self.settings_view.drag.as_ref();
        if draft.is_some_and(|draft| draft.position == position) {
            return true;
        }
        let before = draft.map_or(committed, |draft| &draft.document).clone();
        self.message = match edit_slider(committed, slider, position).and_then(|after| {
            self.apply_settings_preview(&before, &after)?;
            Ok(after)
        }) {
            Ok(document) => {
                self.settings_view.drag = Some(SliderDraft {
                    slider,
                    position,
                    document,
                });
                self.imports.begin();
                None
            }
            Err(error) => Some(error),
        };
        self.input(cx);
        self.message.is_none()
    }

    pub(crate) fn restore_settings_preview(
        &mut self,
        preview: &SceneDocument,
        cx: &mut Context<Self>,
    ) {
        let committed = self.studio.document().clone();
        if let Err(error) = self.apply_settings_preview(preview, &committed) {
            self.message = Some(error);
        }
        cx.notify();
    }

    fn cancel_slider(&mut self, cx: &mut Context<Self>) {
        if let Some(draft) = self.settings_view.drag.take() {
            self.restore_settings_preview(&draft.document, cx);
        }
    }

    pub(crate) fn cancel_settings_drag(&mut self, cx: &mut Context<Self>) {
        self.settings_view.speed_drag = false;
        self.cancel_slider(cx);
        self.cancel_wind(cx);
    }

    pub fn move_settings_drag(&mut self, event: &MouseMoveEvent, cx: &mut Context<Self>) {
        if self.settings_view.speed_drag {
            if event.pressed_button == Some(MouseButton::Left) {
                self.speed_at(event.position.x, cx);
                cx.stop_propagation();
            } else {
                self.settings_view.speed_drag = false;
            }
        } else if self.settings_view.wind_drag.is_some() {
            if event.pressed_button == Some(MouseButton::Left) {
                self.aim_wind(event.position, cx);
                cx.stop_propagation();
            } else {
                self.cancel_wind(cx);
            }
        } else if let Some(slider) = self.settings_view.drag.as_ref().map(|draft| draft.slider) {
            if event.pressed_button == Some(MouseButton::Left) {
                let value = self.settings_view.position(slider, event.position.x);
                self.preview_slider(slider, value, cx);
                cx.stop_propagation();
            } else {
                self.cancel_slider(cx);
            }
        }
    }

    pub fn release_settings_drag(
        &mut self,
        event: &MouseUpEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.settings_view.speed_drag {
            self.settings_view.speed_drag = false;
            self.speed_at(event.position.x, cx);
            cx.stop_propagation();
        } else if self.settings_view.wind_drag.is_some() {
            self.release_wind(event.position, window, cx);
            cx.stop_propagation();
        } else if let Some(slider) = self.settings_view.drag.as_ref().map(|draft| draft.slider) {
            let value = self.settings_view.position(slider, event.position.x);
            if self.preview_slider(slider, value, cx) {
                let draft = self.settings_view.drag.take();
                self.edit(Edit::Slider(slider, value), None, window, cx);
                if self.message.is_some() {
                    self.settings_view.drag = draft;
                    self.cancel_slider(cx);
                }
            } else {
                self.cancel_slider(cx);
            }
            cx.stop_propagation();
        }
    }

    pub(crate) fn reveal_export_options(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.settings_view.settings_open = true;
        self.settings_view.focus("sheet-time").focus(window, cx);
        self.settings_view.reveal_focus(window);
        cx.notify();
    }

    pub fn render_settings(&self, cx: &Context<Self>) -> impl IntoElement {
        let paused = self
            .viewport
            .as_ref()
            .is_some_and(|viewport| viewport.paused);
        let settings_open = self.settings_view.settings_open;
        let toggle = self
            .setting_button(
                "toggle-settings",
                if settings_open {
                    "Masquer les réglages"
                } else {
                    "Afficher les réglages"
                },
                Some(Action::ToggleSettings),
                cx,
            )
            .aria_expanded(settings_open);
        if !settings_open {
            return div()
                .id("settings")
                .absolute()
                .top(px(10.))
                .left(px(10.))
                .occlude()
                .w(px(350.))
                .max_w(relative(0.9))
                .text_size(px(13.))
                .flex()
                .flex_col()
                .items_start()
                .gap_1()
                .child(toggle)
                .child(self.tool_dock(cx))
                .child(self.show_panel(cx))
                .child(Self::settings_message(self.message.as_deref()));
        }
        let buttons = div()
            .flex()
            .flex_wrap()
            .gap_1()
            .child(toggle)
            .child(self.setting_button(
                "pause",
                if paused { "Reprendre" } else { "Pause" },
                Some(Action::Pause),
                cx,
            ))
            .children([Direction::Undo, Direction::Redo].map(|direction| {
                let (id, shortcut) = match direction {
                    Direction::Undo => ("undo", "Meta+Z"),
                    Direction::Redo => ("redo", "Meta+Shift+Z"),
                };
                let label = self.studio.history_label(direction);
                self.setting_button(
                    id,
                    direction.verb(),
                    label.map(|_| Action::Setting(Edit::History(direction))),
                    cx,
                )
                .aria_label(label.map_or_else(
                    || format!("{} · aucun réglage", direction.verb()),
                    |label| format!("{} · {label}", direction.verb()),
                ))
                .aria_keyshortcuts(shortcut)
            }))
            .child(self.setting_button("reset", "Relancer le feu", Some(Action::Reset), cx))
            .child(self.setting_button("home", "Caméra", Some(Action::Home), cx))
            .child(
                self.setting_button("open", "Ouvrir", Some(Action::Open), cx)
                    .aria_keyshortcuts("Meta+O"),
            )
            .child(
                self.setting_button("save", "Enregistrer", Some(Action::Save), cx)
                    .aria_keyshortcuts("Meta+S"),
            );
        let buttons = buttons.child(self.export_buttons(cx));
        let recipes = div()
            .id("choices")
            .role(Role::Group)
            .aria_label("Recettes et décors")
            .flex()
            .flex_col()
            .gap_1()
            .child(
                self.setting_button(
                    "recipes",
                    format!("Recette · {}", self.studio.selected().label()),
                    Some(Action::Recipes),
                    cx,
                )
                .aria_expanded(self.settings_view.recipes_open),
            )
            .when(self.settings_view.recipes_open, |recipes| {
                recipes.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap_1()
                        .children(flame_core::recipe::native_catalogue().iter().map(|entry| {
                            let choice = Selection::Recipe(entry.id.clone());
                            self.choice(
                                &format!("recipe-{}", entry.id),
                                entry.label.clone(),
                                self.studio.selected() == &choice,
                                Edit::Select(choice),
                                cx,
                            )
                        }))
                        .children(flame_core::scene::studio_decors().iter().map(|entry| {
                            let choice = Selection::Decor(entry.id.clone());
                            self.choice(
                                &format!("decor-{}", entry.id),
                                entry.label.clone(),
                                self.studio.selected() == &choice,
                                Edit::Select(choice),
                                cx,
                            )
                        })),
                )
            });
        let profiles = div()
            .id("profiles")
            .role(Role::Group)
            .aria_label("Profil de rendu")
            .flex()
            .flex_col()
            .gap_1()
            .child("Profil")
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_1()
                    .children(PROFILES.map(|(id, label)| {
                        self.choice(id, label, self.studio.profile == id, Edit::Profile(id), cx)
                    })),
            );
        let grid =
            div()
                .id("grids")
                .role(Role::Group)
                .aria_label("Grille de simulation")
                .flex()
                .flex_col()
                .gap_1()
                .child("Grille")
                .child(div().flex().flex_wrap().gap_1().children(
                    TIERS.into_iter().zip(GRID_IDS).map(|(tier, id)| {
                        self.choice(
                            id,
                            format!("{tier:?}"),
                            self.studio.document().tier() == tier,
                            Edit::Grid(tier),
                            cx,
                        )
                        .aria_label(format!("Grille {tier:?}"))
                    }),
                ));
        let grid_and_colors = div().flex().flex_col().gap_1().child(grid).children(
            self.viewport
                .as_ref()
                .and_then(|v| v.core.volumetric())
                .into_iter()
                .flat_map(|core| core.source_palettes())
                .enumerate()
                .map(|(index, (id, palette))| {
                    let (label, next) = match palette {
                        Palette::Copper => ("Cuivre", Palette::Strontium),
                        Palette::Strontium => ("Strontium", Palette::Potassium),
                        Palette::Potassium => ("Potassium", Palette::Sodium),
                        Palette::Sodium => ("Sodium", Palette::Neutral),
                        Palette::Magnesium => ("Magnésium", Palette::Copper),
                        Palette::Lycopodium => ("Lycopode", Palette::Copper),
                        Palette::Neutral => ("Neutre", Palette::Copper),
                    };
                    let button = |key, label: &str, palette| {
                        self.setting_button(
                            &format!("source-{key}-{index}"),
                            label.to_owned(),
                            Some(Action::SourcePalette(id.to_owned(), palette)),
                            cx,
                        )
                        .aria_label(format!("{label} · foyer {id}"))
                    };
                    div()
                        .flex()
                        .flex_wrap()
                        .gap_1()
                        .child(div().child(id.to_owned()))
                        .child(button("couleur", &format!("Couleur · {label}"), next))
                        .child(button("flash", "Flash magnésium", Palette::Magnesium))
                        .child(button("boule", "Boule de lycopode", Palette::Lycopodium))
                }),
        );
        let mut scroll = div()
            .id("settings-scroll")
            .min_h_0()
            .flex_1()
            .flex()
            .flex_col()
            .gap_2()
            .p_3()
            .overflow_y_scroll()
            .track_scroll(&self.settings_view.scroll)
            .child(buttons)
            .child(recipes)
            .child(profiles)
            .child(grid_and_colors);
        for slider in Slider::ALL {
            scroll = scroll.child(self.render_slider(slider, cx));
        }
        scroll = scroll
            .child(self.tool_dock(cx))
            .child(self.show_panel(cx))
            .child(self.speed_panel(cx));
        scroll = scroll.child(
            self.setting_button(
                "wind-settings",
                "Vent et rafales",
                Some(Action::WindPanel),
                cx,
            )
            .aria_expanded(self.settings_view.wind_open),
        );
        if self.settings_view.wind_open {
            let wind = self.displayed_wind();
            let document = self.studio.document();
            scroll = scroll.child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_1()
                    .children(WindPreset::ALL.map(|preset| {
                        self.choice(
                            preset.label(),
                            preset.label(),
                            wind.preset_selected(preset, document),
                            Edit::Wind(WindChange::Preset(preset)),
                            cx,
                        )
                    })),
            );
            scroll = scroll.child(self.wind_dial(cx));
            for parameter in Parameter::ALL {
                scroll = scroll.child(self.wind_value(parameter, cx));
            }
        }
        let status = self
            .message
            .as_deref()
            .or_else(|| (!self.retained.is_empty()).then_some(self.retained.as_str()));
        div()
            .id("settings")
            .role(Role::Group)
            .aria_label("Réglages de Flame Lab")
            .absolute()
            .top(px(10.))
            .bottom(px(10.))
            .left(px(10.))
            .w(px(350.))
            .max_w(relative(0.90))
            .bg(rgb(0x202127))
            .border_1()
            .border_color(rgb(0x42424b))
            .rounded_md()
            .flex()
            .flex_col()
            .text_size(px(13.))
            .occlude()
            .child(scroll.child(inspector::render(self)))
            .child(Self::settings_message(status))
    }

    fn settings_message(message: Option<&str>) -> impl IntoElement {
        div()
            .id("settings-message")
            .debug_selector(|| "settings-message".to_owned())
            .role(Role::Status)
            .text_color(rgb(0xffc077))
            .when_some(message, |footer, message| {
                footer
                    .w_full()
                    .bg(rgb(0x202127))
                    .border_t_1()
                    .border_color(rgb(0x42424b))
                    .px_3()
                    .py_2()
                    .max_h(px(94.))
                    .overflow_y_scroll()
                    .child(message.to_owned())
            })
    }
}

#[cfg(test)]
mod gpui_tests {
    use super::{CameraPose, Direction, SettingsView, Shell, Slider, Tier};
    use crate::documents::{Imports, OpenScene};
    use gpui::{
        Modifiers, MouseButton, TestAppContext, VisualTestContext, WindowHandle, point, px, size,
    };

    fn shell(cx: &mut TestAppContext, width: f32, height: f32) -> WindowHandle<Shell> {
        let window = cx.open_window(size(px(width), px(height)), |window, cx| {
            let focus = cx.focus_handle().tab_index(-1).tab_stop(true);
            focus.focus(window, cx);
            let shell = Shell {
                focus,
                last_pointer: None,
                pending_camera: None,
                camera_settle: None,
                message: None,
                viewport: None,
                paddle_drag: None,
                scene_aim: [0.; 2],
                keyboard_trigger: false,
                studio: crate::session::Studio::new(OpenScene::initial(Tier::M).document),
                settings_view: SettingsView::new(cx),
                show_controls: Default::default(),
                test_commands: Some(vec![]),
                export: Default::default(),
                imports: Imports::default(),
                retained: String::new(),
            };
            shell.observe_settings_window(window, cx);
            shell
        });
        cx.run_until_parked();
        window
    }

    fn focused(cx: &mut TestAppContext, window: WindowHandle<Shell>, id: &str) {
        window
            .update(cx, |shell, window, _| {
                assert!(
                    shell.settings_view.focus(id).is_focused(window),
                    "focus attendu : {id}"
                );
            })
            .unwrap();
    }

    #[gpui::test]
    fn transport_keys_buttons_and_slider_leave_document_history_intact(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 600.);
        let original = window
            .update(cx, |shell, _, _| shell.studio.document().clone())
            .unwrap();
        for (keys, rate) in [("f8 f8", 4.), ("f6", 2.), ("f7", 1.)] {
            cx.simulate_keystrokes(window.into(), keys);
            window
                .update(cx, |shell, _, _| {
                    assert_eq!(shell.settings_view.test_clock.speed(), rate)
                })
                .unwrap();
        }
        let mut context = VisualTestContext::from_window(window.into(), cx);
        window
            .update(&mut context, |shell, window, cx| {
                shell.settings_view.focus("speed").focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        context.simulate_keystrokes("home right");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.settings_view.test_clock.speed(), 0.03)
            })
            .unwrap();
        context.simulate_keystrokes("end tab enter");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.settings_view.test_clock.speed(), 2.);
                assert_eq!(shell.studio.document(), &original);
                assert!(shell.studio.history_label(Direction::Undo).is_none());
            })
            .unwrap();
        let track = window
            .update(&mut context, |shell, _, _| {
                shell.settings_view.speed_bounds.get()
            })
            .unwrap();
        let at = |ratio| point(track.left() + track.size.width * ratio, track.center().y);
        context.simulate_mouse_down(at(0.25), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_move(at(0.70), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_up(at(0.75), MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, _, _| {
                assert!((shell.settings_view.test_clock.speed() - 3.005).abs() < 0.001);
                assert!(!shell.settings_view.speed_drag);
            })
            .unwrap();
    }

    #[gpui::test]
    fn c158a2_slider_displaying_unity_selects_exact_unity(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 600.);
        for (offset, unity) in [(73., false), (74., true), (75., false)] {
            window
                .update(cx, |shell, _, cx| {
                    shell.settings_view.speed_bounds.set(gpui::Bounds {
                        origin: point(px(0.), px(0.)),
                        size: size(px(300.), px(23.)),
                    });
                    shell.speed_at(px(offset), cx);
                    let speed = shell.settings_view.test_clock.speed();
                    let label = format!("{speed:.2}×");
                    assert_eq!(label == "1.00×", unity, "à {offset} px : {label}");
                    assert_eq!(
                        speed == 1.,
                        unity,
                        "à {offset} px : {speed} affiché {label}"
                    );
                })
                .unwrap();
        }
    }

    #[gpui::test]
    fn pyro_vj_shortcut_opens_and_dismisses_sources_with_focus(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        cx.simulate_keystrokes(window.into(), "j");
        focused(cx, window, "vj-mic");
        cx.simulate_keystrokes(window.into(), "tab");
        focused(cx, window, "vj-file");
        cx.simulate_keystrokes(window.into(), "escape");
        focused(cx, window, "pyro-vj");
        window
            .update(cx, |shell, _, _| assert!(!shell.show_active()))
            .unwrap();
        cx.simulate_keystrokes(window.into(), "space tab shift-tab j");
        focused(cx, window, "pyro-vj");
        window
            .update(cx, |shell, _, _| assert!(!shell.show_active()))
            .unwrap();
        for id in ["fire-sound", "volume-down", "volume-up"] {
            cx.simulate_keystrokes(window.into(), "tab");
            focused(cx, window, id);
        }
    }

    #[gpui::test]
    fn closing_pyro_vj_picker_keeps_the_spectacle(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        cx.simulate_keystrokes(window.into(), "k j j");
        focused(cx, window, "pyro-vj");
        window
            .update(cx, |shell, _, _| {
                assert!(
                    shell.show_controls.test_spectacle,
                    "J J a arrêté le Spectacle"
                );
            })
            .unwrap();
    }

    #[gpui::test]
    fn clicking_volume_yields_the_spectacle(cx: &mut TestAppContext) {
        let window = shell(cx, 650., 680.);
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_keystrokes("tab enter shift-tab k");
        let at = context.debug_bounds("volume-up").unwrap().center();
        context.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
        context.simulate_mouse_up(at, MouseButton::Left, Modifiers::none());
        focused(cx, window, "volume-up");
        window
            .update(cx, |shell, _, _| {
                assert!(
                    !shell.show_controls.test_spectacle,
                    "le volume a laissé jouer le Spectacle"
                );
            })
            .unwrap();
    }

    #[gpui::test]
    fn p_is_handled_on_pyro_vj_but_not_on_an_unrelated_control(cx: &mut TestAppContext) {
        let window = shell(cx, 650., 680.);
        use gpui::{AppContext, KeyDownEvent, Keystroke, PlatformInput};
        window
            .update(cx, |_, window, _| window.activate_window())
            .unwrap();
        cx.run_until_parked();
        let dispatch = |cx: &mut TestAppContext, id, key: &'static str| {
            window
                .update(cx, |shell, window, cx| {
                    shell.settings_view.focus(id).focus(window, cx);
                })
                .unwrap();
            cx.run_until_parked();
            focused(cx, window, id);
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(
                    PlatformInput::KeyDown(KeyDownEvent {
                        keystroke: Keystroke::parse(key).unwrap(),
                        is_held: false,
                        prefer_character_input: false,
                    }),
                    cx,
                )
            })
            .unwrap()
            .default_prevented
        };
        assert!(!dispatch(cx, "toggle-settings", "p"));
        assert!(!dispatch(cx, "pyro-vj", "shift-p"));
        assert!(
            dispatch(cx, "pyro-vj", "p"),
            "P ignoré sur le bouton Pyro-VJ"
        );
    }

    #[gpui::test]
    fn denied_mic_is_visible_with_settings_folded(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_keystrokes("tab enter shift-tab j");
        focused(cx, window, "vj-mic");
        window
            .update(&mut context, |shell, window, cx| {
                let ticket = shell.show_controls.start_simulated_source();
                shell.complete_vj(ticket, Err("Accès au micro refusé.".into()), window, cx);
            })
            .unwrap();
        cx.run_until_parked();
        let bounds = context
            .debug_bounds("settings-message")
            .expect("refus du micro invisible");
        assert!(bounds.size.height > px(0.) && bounds.bottom() <= px(330.));
    }

    #[gpui::test]
    fn non_wind_slider_keeps_the_pyro_vj_source_on_keyboard_edit(cx: &mut TestAppContext) {
        let window = shell(cx, 650., 680.);
        for (slider, id) in [
            (Slider::Size, "slider-taille"),
            (Slider::Smoke, "slider-fumee"),
            (Slider::Color, "slider-couleur"),
            (Slider::Liveliness, "slider-nervosite"),
        ] {
            let ticket = window
                .update(cx, |shell, window, cx| {
                    shell.settings_view.focus(id).focus(window, cx);
                    shell.show_controls.start_simulated_source()
                })
                .unwrap();
            cx.simulate_keystrokes(window.into(), "right");
            window
                .update(cx, |shell, _, _| {
                    assert_eq!(shell.studio.position(slider), Some(1));
                    assert!(
                        shell.show_controls.keeps_simulated_source(ticket),
                        "{id} a annulé la source"
                    );
                })
                .unwrap();
        }
    }

    #[gpui::test]
    fn non_wind_slider_keeps_the_pyro_vj_source_during_pointer_preview(cx: &mut TestAppContext) {
        let window = shell(cx, 680., 700.);
        let mut context = VisualTestContext::from_window(window.into(), cx);
        for slider in [Slider::Size, Slider::Smoke, Slider::Color] {
            let (ticket, track) = window
                .update(&mut context, |shell, window, _| {
                    window.activate_window();
                    (
                        shell.show_controls.start_simulated_source(),
                        shell.settings_view.bounds[slider as usize].get(),
                    )
                })
                .unwrap();
            let at = point(track.left() + track.size.width * 0.75, track.center().y);
            context.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
            window
                .update(&mut context, |shell, _, _| {
                    assert!(shell.settings_view.drag.is_some());
                    assert_eq!(shell.studio.position(slider), Some(0));
                    assert!(
                        shell.show_controls.keeps_simulated_source(ticket),
                        "{slider:?} a annulé la source"
                    );
                })
                .unwrap();
            context.simulate_mouse_up(at, MouseButton::Left, Modifiers::none());
        }
    }

    #[gpui::test]
    fn keyboard_order_selectors_and_small_window(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        for id in [
            "toggle-settings",
            "pause",
            "undo",
            "redo",
            "reset",
            "home",
            "open",
            "save",
            "recipes",
        ] {
            cx.simulate_keystrokes(window.into(), "tab");
            focused(cx, window, id);
        }
        cx.simulate_keystrokes(window.into(), "enter tab");
        focused(cx, window, "recipe-bougie");
        cx.simulate_keystrokes(window.into(), "space escape");
        focused(cx, window, "recipes");
        cx.simulate_keystrokes(window.into(), "tab enter");
        focused(cx, window, "basic");
        cx.simulate_keystrokes(window.into(), "tab tab tab tab tab space");
        focused(cx, window, "grid-s");
        cx.simulate_keystrokes(window.into(), "tab tab tab tab tab tab tab tab");
        focused(cx, window, "slider-vent");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.document().preset(), "bougie");
                assert_eq!(shell.studio.profile, "basic");
                assert_eq!(shell.studio.document().tier(), Tier::S);
                let wind = shell.settings_view.bounds[Slider::Wind as usize].get();
                assert!(
                    wind.bottom() <= shell.settings_view.scroll.bounds().bottom(),
                    "{wind:?}"
                );
                let commands = shell.test_commands.as_ref().unwrap();
                assert_eq!(
                    commands
                        .iter()
                        .map(|command| command["type"].as_str().unwrap())
                        .collect::<Vec<_>>(),
                    ["recipeDocument", "profile", "grid"]
                );
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "shift-tab");
        focused(cx, window, "slider-couleur");
        window
            .update(cx, |shell, window, cx| {
                shell
                    .settings_view
                    .focus("toggle-settings")
                    .focus(window, cx);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter");
        window
            .update(cx, |shell, _, _| {
                assert!(!shell.settings_view.settings_open)
            })
            .unwrap();
        focused(cx, window, "toggle-settings");
        cx.simulate_keystrokes(window.into(), "space tab");
        focused(cx, window, "pause");
        cx.simulate_keystrokes(window.into(), "tab tab tab tab tab tab tab enter");
        for (prefix, id) in flame_core::recipe::native_catalogue()
            .iter()
            .map(|entry| ("recipe", &entry.id))
            .chain(
                flame_core::scene::studio_decors()
                    .iter()
                    .map(|entry| ("decor", &entry.id)),
            )
        {
            cx.simulate_keystrokes(window.into(), "tab");
            focused(cx, window, &format!("{prefix}-{id}"));
        }
        cx.simulate_keystrokes(window.into(), "enter");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(
                    shell.studio.selected(),
                    &crate::session::Selection::Decor("bougie".into())
                );
                assert_eq!(
                    shell.test_commands.as_ref().unwrap().last().unwrap()["type"],
                    "decor"
                );
            })
            .unwrap();
    }

    #[gpui::test]
    fn collapsed_settings_shortcuts_reach_export_start(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        for (shortcut, tabs, start) in [
            ("cmd-shift-e", "tab", "clip-start"),
            ("cmd-shift-g", "tab tab tab tab", "sheet-start"),
        ] {
            window
                .update(cx, |shell, window, cx| {
                    shell
                        .settings_view
                        .focus("toggle-settings")
                        .focus(window, cx);
                })
                .unwrap();
            cx.simulate_keystrokes(window.into(), "enter cmd-alt-shift-e");
            window
                .update(cx, |shell, _, _| {
                    assert!(!shell.settings_view.settings_open)
                })
                .unwrap();
            cx.simulate_keystrokes(window.into(), shortcut);
            focused(cx, window, "sheet-time");
            cx.simulate_keystrokes(window.into(), tabs);
            focused(cx, window, start);
            cx.simulate_keystrokes(window.into(), "enter");
            window
                .update(cx, |shell, _, _| {
                    assert_eq!(shell.message.as_deref(), Some("Aperçu indisponible."));
                })
                .unwrap();
            cx.simulate_keystrokes(window.into(), "escape");
        }
    }

    fn offscreen(preset: &str) -> (crate::native::NativeViewport, crate::session::Studio) {
        let doc = super::default_document(preset, Tier::S, None).unwrap();
        let plan = flame_core::recipe::DocumentRecipe::prepare(&doc).unwrap();
        let (device, queue) = crate::exports::tests::metal();
        let mut core = flame_core::sim::Core::with_native_grid(
            device,
            queue,
            crate::native::FORMAT,
            plan.recipe,
            plan.grid,
        )
        .unwrap();
        core.resize(80, 60).unwrap();
        core.frame(None, false, false, None);
        (
            crate::native::NativeViewport::offscreen(core),
            crate::session::Studio::new(doc),
        )
    }

    #[gpui::test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn export_clears_held_corridor_walk_and_mouse_tool(cx: &mut TestAppContext) {
        use gpui::{KeyDownEvent, KeyUpEvent, Keystroke};
        let _lock = flame_core::context::campaign_lock().unwrap();
        let window = shell(cx, 680., 700.);
        window
            .update(cx, |shell, _, _| {
                let (viewport, studio) = offscreen("couloir");
                shell.viewport = Some(viewport);
                shell.studio = studio;
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "2");
        let mut context = VisualTestContext::from_window(window.into(), cx);
        let at = point(px(620.), px(650.));
        context.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
        let w = Keystroke::parse("w").unwrap();
        context.simulate_event(KeyDownEvent {
            keystroke: w.clone(),
            is_held: false,
            prefer_character_input: false,
        });
        window
            .update(&mut context, |shell, _, _| {
                assert!(shell.last_pointer.is_some());
                let view = shell.viewport.as_mut().unwrap();
                assert!(view.tools.jet_active(), "la souris n'a pas activé la lance");
                let before = view.core.get_camera_pose();
                view.tools.walk_in_corridor(&mut view.core, 0.1).unwrap();
                assert_ne!(
                    before,
                    view.core.get_camera_pose(),
                    "W n'a pas activé la marche"
                );
            })
            .unwrap();
        context.simulate_keystrokes("cmd-shift-p");
        context.simulate_event(KeyUpEvent { keystroke: w });
        context.simulate_mouse_up(at, MouseButton::Left, Modifiers::none());
        context.simulate_keystrokes("escape");
        cx.simulate_path_prompt_response(|_| None);
        cx.run_until_parked();
        window
            .update(cx, |shell, _, _| {
                assert!(shell.export.job.is_none());
                let view = shell.viewport.as_mut().unwrap();
                let before = view.core.get_camera_pose();
                view.tools.walk_in_corridor(&mut view.core, 0.1).unwrap();
                assert_eq!(
                    (
                        view.core.get_camera_pose() == before,
                        view.tools.jet_active(),
                        shell.last_pointer.is_some()
                    ),
                    (true, false, false),
                    "marche immobile, lance et souris relâchées après la prise"
                );
            })
            .unwrap();
    }

    #[gpui::test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn cancelled_export_preserves_one_shot_at_the_first_resumed_step(cx: &mut TestAppContext) {
        use crate::input::Tool;
        use gpui::{KeyDownEvent, KeyUpEvent, Keystroke};
        let _lock = flame_core::context::campaign_lock().unwrap();
        let window = shell(cx, 680., 700.);
        let mut outcomes = Vec::new();
        for (tool, duration_steps) in [(Tool::Spark, 8), (Tool::Explosion, 18)] {
            window
                .update(cx, |shell, window, cx| {
                    let (viewport, studio) = offscreen("brasier");
                    shell.viewport = Some(viewport);
                    shell.studio = studio;
                    shell.focus.focus(window, cx);
                })
                .unwrap();
            cx.simulate_keystrokes(window.into(), tool.shortcut());
            let mut context = VisualTestContext::from_window(window.into(), cx);
            let space = Keystroke::parse("space").unwrap();
            context.simulate_event(KeyDownEvent {
                keystroke: space.clone(),
                is_held: false,
                prefer_character_input: false,
            });
            context.simulate_event(KeyUpEvent { keystroke: space });
            context.simulate_keystrokes("cmd-shift-p");
            window
                .update(&mut context, |shell, _, _| {
                    assert!(shell.export.job.is_some());
                    assert!(!shell.keyboard_trigger);
                })
                .unwrap();
            context.simulate_keystrokes("escape");
            cx.simulate_path_prompt_response(|_| None);
            cx.run_until_parked();
            window
                .update(cx, |shell, _, _| {
                    assert_eq!(shell.message.as_deref(), Some("Export annulé."));
                    assert!(shell.export.job.is_none());
                    let view = shell.viewport.as_mut().unwrap();
                    let mut brush_steps = Vec::new();
                    for step in 0..2 * duration_steps {
                        view.tools
                            .step(&mut view.core, shell.studio.document(), None)
                            .unwrap();
                        if view.tools.has_studio_brushes() {
                            brush_steps.push(step);
                        }
                    }
                    outcomes.push((tool, brush_steps));
                })
                .unwrap();
        }
        assert_eq!(
            outcomes,
            [
                (Tool::Spark, (0..8).collect()),
                (Tool::Explosion, (0..18).collect())
            ],
            "un seul tir par outil, actif dès le premier pas après la reprise"
        );
    }

    #[gpui::test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn hidden_window_device_loss_stops_microphone_before_the_picker_returns(
        cx: &mut TestAppContext,
    ) {
        use gpui::Keystroke;
        use std::{sync::atomic::Ordering, time::Duration};
        let _lock = flame_core::context::campaign_lock().unwrap();
        let window = shell(cx, 680., 700.);
        VisualTestContext::from_window(window.into(), cx).deactivate_window();
        let executor = cx.background_executor.clone();
        let mut outcomes = Vec::new();
        for with_picker in [true, false] {
            let (lost, dropped) = window
                .update(cx, |shell, _, cx| {
                    let (mut view, studio) = offscreen("brasier");
                    let (_publish, dropped) = view.audio.attach_simulated_mic();
                    let lost = view.lost.clone();
                    shell.viewport = Some(view);
                    shell.studio = studio;
                    shell.resume_vj().unwrap();
                    assert!(shell.show_active());
                    shell.monitor_audio(cx);
                    (lost, dropped)
                })
                .unwrap();
            if with_picker {
                cx.dispatch_keystroke(window.into(), Keystroke::parse("cmd-shift-p").unwrap());
            }
            // Drive only ready work and a single monitor interval. The hidden
            // window gets no frame and the picker gets no answer during loss.
            while executor.tick() {}
            assert!(!dropped.load(Ordering::Acquire));
            lost.store(1, Ordering::SeqCst);
            executor.advance_clock(Duration::from_millis(100));
            while executor.tick() {}
            window
                .update(cx, |shell, _, _| {
                    assert_eq!(shell.export.job.is_some(), with_picker);
                    let view = shell
                        .viewport
                        .as_ref()
                        .or(shell.export.parked.as_ref())
                        .unwrap();
                    outcomes.push((
                        with_picker,
                        dropped.load(Ordering::Acquire),
                        view.paused,
                        shell.message.as_deref() == Some(crate::exports::DEVICE_LOST),
                    ));
                })
                .unwrap();
            if with_picker {
                cx.simulate_path_prompt_response(|_| None);
                while executor.tick() {}
            }
        }
        assert_eq!(
            outcomes,
            [(true, true, true, true), (false, true, true, true)],
            "le moniteur doit fermer le micro pendant le dialogue et hors export"
        );
    }

    #[gpui::test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn late_export_device_loss_discards_file_and_stops_audio_and_show(cx: &mut TestAppContext) {
        use crate::exports::{Job, Kind, Progress};
        use std::sync::{Arc, atomic::Ordering};
        let _lock = flame_core::context::campaign_lock().unwrap();
        let window = shell(cx, 680., 700.);
        let mut outcomes = Vec::new();
        for render_during_loss in [true, false] {
            let folder = tempfile::tempdir().unwrap();
            let (pending, progress, lost, dropped) = window
                .update(cx, |shell, _, _| {
                    let (mut viewport, studio) = offscreen("brasier");
                    let playback = if render_during_loss {
                        crate::spectacle::Playback::vj(studio.document())
                    } else {
                        crate::spectacle::Playback::score(studio.document(), false)
                    }
                    .unwrap();
                    viewport.start_playback(playback).unwrap();
                    let dropped = viewport.audio.attach_simulated_track();
                    let lost = viewport.lost.clone();
                    let progress = Arc::new(Progress::for_device(lost.clone()));
                    let request = viewport.begin_export(Kind::Photo, Default::default(), &studio);
                    let pending = request
                        .run(&viewport.core, folder.path(), &progress)
                        .unwrap();
                    assert_eq!(progress.reads.load(Ordering::Acquire), 1);
                    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1);
                    assert!(!dropped.load(Ordering::Acquire));
                    shell.studio = studio;
                    shell.export.parked = Some(viewport);
                    shell.export.job = Some(Job {
                        total: 1,
                        progress: progress.clone(),
                    });

                    (pending, progress, lost, dropped)
                })
                .unwrap();

            // Signal after the final map and encoding, with the temporary
            // file waiting for publication. Test both sides of the next draw.
            if render_during_loss {
                lost.store(1, Ordering::SeqCst);
                VisualTestContext::from_window(window.into(), cx).update(|window, cx| {
                    window.refresh();
                    window.draw(cx).clear(cx);
                });
            }
            window
                .update(cx, |shell, window, cx| {
                    if !render_during_loss {
                        lost.store(1, Ordering::SeqCst);
                    }
                    let stopped_during_render =
                        render_during_loss.then(|| dropped.load(Ordering::Acquire));
                    shell.finish_export(Ok(pending), &progress, window, cx);
                    let files = std::fs::read_dir(folder.path()).unwrap().count();
                    assert!(shell.export.job.is_none());
                    let show_active = shell.show_active();
                    let view = shell.viewport.as_ref().unwrap();
                    outcomes.push((
                        stopped_during_render,
                        files,
                        view.paused,
                        show_active,
                        view.audio.needs_monitoring(),
                        shell.message.as_deref() == Some("Périphérique graphique perdu."),
                    ));
                    shell.viewport = None;
                })
                .unwrap();
        }
        assert_eq!(
            outcomes,
            [
                (Some(true), 0, true, false, false, true),
                (None, 0, true, false, false, true)
            ],
            "sortie fermée en progression, dossier vide, pause, spectacle et audio arrêtés, message de perte"
        );
    }

    #[gpui::test]
    fn export_panel_and_cancellation_preserve_keyboard_history(cx: &mut TestAppContext) {
        use crate::exports::{Job, Progress};
        use std::sync::Arc;
        let window = shell(cx, 650., 680.);
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("slider-taille").focus(window, cx)
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "right right cmd-shift-g");
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("sheet-count").focus(window, cx)
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter escape cmd-shift-e");
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("clip-start").focus(window, cx)
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "escape");
        let p = Arc::new(Progress::default());
        let doc = window
            .update(cx, |shell, window, cx| {
                assert_eq!(shell.studio.position(Slider::Size), Some(2));
                shell.export.job = Some(Job {
                    progress: p.clone(),
                    total: 20,
                });
                shell.settings_view.focus("export-cancel").focus(window, cx);
                cx.notify();
                shell.studio.document().value().clone()
            })
            .unwrap();
        let ticket = window
            .update(cx, |shell, window, cx| {
                let ticket = shell.show_controls.start_simulated_source();
                shell.complete_vj(ticket, Ok(None), window, cx);
                assert!(shell.show_controls.keeps_simulated_source(ticket));
                ticket
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "p r cmd-z escape");
        assert!(p.cancelled());
        window
            .update(cx, |shell, window, cx| {
                assert_eq!(shell.studio.document().value(), &doc);
                shell.export.job = None;
                shell.message = Some("Export annulé.".into());
                shell.restore_show_after_export(window, cx);
                assert!(!shell.show_controls.keeps_simulated_source(ticket));
                assert_eq!(shell.message.as_deref(), Some("Export annulé."));
                shell.settings_view.focus("slider-taille").focus(window, cx);
                cx.notify();
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "cmd-z");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(0))
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "cmd-shift-z");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.document().value(), &doc)
            })
            .unwrap();
    }

    #[gpui::test]
    fn history_keyboard_shortcuts_when_slider_focused(cx: &mut TestAppContext) {
        let window = shell(cx, 650., 680.);
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("slider-taille").focus(window, cx);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "right right right");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(3))
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "cmd-z");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(0));
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
            })
            .unwrap();
        focused(cx, window, "slider-taille");
        cx.simulate_keystrokes(window.into(), "cmd-shift-z");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(3))
            })
            .unwrap();
    }

    #[gpui::test]
    fn undo_shortcut_flushes_one_pending_orbit(cx: &mut TestAppContext) {
        let window = shell(cx, 680., 700.);
        let mut context = VisualTestContext::from_window(window.into(), cx);
        let initial = window
            .update(&mut context, |shell, window, cx| {
                shell.edit(
                    crate::session::Edit::Slider(Slider::Size, 25),
                    None,
                    window,
                    cx,
                );
                let initial = shell.studio.document().value()["camera"].clone();
                let mut pose: super::CameraPose = serde_json::from_value(initial.clone()).unwrap();
                pose.position[0] += 0.1;
                shell.pending_camera = Some(pose.clone());
                pose.position[0] += 0.15;
                shell.pending_camera = Some(pose);
                initial
            })
            .unwrap();
        context.simulate_keystrokes("cmd-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.document().value()["camera"], initial);
                assert_eq!(shell.studio.position(Slider::Size), Some(25));
                let pose = &shell.test_commands.as_ref().unwrap().last().unwrap()["pose"];
                let read = |value: &serde_json::Value| -> super::CameraPose {
                    serde_json::from_value(value.clone()).unwrap()
                };
                assert_eq!(read(pose), read(&initial));
            })
            .unwrap();
        context.simulate_keystrokes("cmd-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(0));
            })
            .unwrap();
    }

    #[gpui::test]
    fn window_blur_cancels_the_slider_preview_without_an_undo_step(cx: &mut TestAppContext) {
        let window = shell(cx, 680., 700.);
        let track = window
            .update(cx, |shell, window, _| {
                window.activate_window();
                shell.settings_view.bounds[Slider::Size as usize].get()
            })
            .unwrap();
        let mut context = VisualTestContext::from_window(window.into(), cx);
        let at = |fraction| point(track.left() + track.size.width * fraction, track.center().y);
        context.simulate_mouse_down(at(0.55), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_move(at(0.80), MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, window, _| {
                assert!(window.is_window_active());
                assert_eq!(shell.studio.position(Slider::Size), Some(0));
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                assert!(!shell.test_commands.as_ref().unwrap().is_empty());
            })
            .unwrap();
        context.deactivate_window();
        context.simulate_mouse_up(at(0.80), MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, window, _| {
                assert!(!window.is_window_active());
                assert_eq!(shell.studio.position(Slider::Size), Some(0));
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                assert!(shell.settings_view.drag.is_none());
                assert_eq!(
                    shell.test_commands.as_ref().unwrap().last().unwrap()["patch"],
                    Slider::Size.patch("bois", 0)
                );
            })
            .unwrap();
    }

    #[gpui::test]
    fn history_pointer_drag_applies_once_per_undo_even_when_released_outside(
        cx: &mut TestAppContext,
    ) {
        let window = shell(cx, 680., 700.);
        let track = window
            .update(cx, |shell, _, _| {
                shell.settings_view.bounds[Slider::Size as usize].get()
            })
            .unwrap();
        let mut context = VisualTestContext::from_window(window.into(), cx);
        let at = |fraction| point(track.left() + track.size.width * fraction, track.center().y);
        context.simulate_mouse_down(at(0.55), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_move(at(0.65), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_move(at(0.80), MouseButton::Left, Modifiers::none());
        context.simulate_mouse_up(
            point(px(600.), track.center().y),
            MouseButton::Left,
            Modifiers::none(),
        );
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(100));
                assert!(shell.settings_view.drag.is_none());
                assert!(shell.test_commands.as_ref().unwrap().len() >= 3);
            })
            .unwrap();
        context.simulate_keystrokes("cmd-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(0));
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
            })
            .unwrap();
        context.simulate_keystrokes("cmd-shift-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.position(Slider::Size), Some(100))
            })
            .unwrap();
    }

    #[gpui::test]
    fn window_blur_cancels_the_wind_preview_without_an_undo_step(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        window
            .update(cx, |shell, window, cx| {
                window.activate_window();
                shell.settings_view.focus("wind-settings").focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter tab tab tab tab tab");
        focused(cx, window, "wind-dial");
        let (dial, initial) = window
            .update(cx, |shell, _, _| {
                (
                    shell.settings_view.wind_bounds.get(),
                    shell.studio.document().clone(),
                )
            })
            .unwrap();
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_mouse_down(
            dial.center() + point(px(20.), px(0.)),
            MouseButton::Left,
            Modifiers::none(),
        );
        context.simulate_mouse_move(
            dial.center() + point(px(0.), px(35.)),
            MouseButton::Left,
            Modifiers::none(),
        );
        window
            .update(&mut context, |shell, window, _| {
                assert!(window.is_window_active());
                assert_eq!(shell.studio.document(), &initial);
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                let commands = shell.test_commands.as_ref().unwrap();
                assert!(commands.len() >= 2);
                assert!(commands.iter().all(|command| command["type"] == "wind"));
            })
            .unwrap();
        context.deactivate_window();
        context.simulate_mouse_up(dial.center(), MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, window, _| {
                assert!(!window.is_window_active());
                assert_eq!(
                    shell.studio.document().value()["flow"]["wind"],
                    initial.value()["flow"]["wind"],
                    "la perte de focus doit restaurer le vent initial"
                );
                assert_eq!(shell.studio.document(), &initial);
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                assert!(shell.settings_view.wind_drag.is_none());
                let commands = shell.test_commands.as_ref().unwrap();
                assert_eq!(commands.len(), 3);
                assert_eq!(commands.last().unwrap()["document"], *initial.value());
            })
            .unwrap();
    }

    #[gpui::test]
    fn wind_dial_drag_undo_and_numeric_keyboard(cx: &mut TestAppContext) {
        use crate::wind::Parameter;
        let window = shell(cx, 360., 330.);
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("wind-settings").focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter tab tab tab tab tab");
        focused(cx, window, "wind-dial");
        let (dial, initial) = window
            .update(cx, |shell, _, _| {
                let initial = shell.studio.document().clone();
                let mut pose: CameraPose =
                    serde_json::from_value(initial.value()["camera"].clone()).unwrap();
                pose.position[0] += 0.25;
                shell.pending_camera = Some(pose);
                shell.last_pointer = Some(point(px(2.), px(2.)));
                (shell.settings_view.wind_bounds.get(), initial)
            })
            .unwrap();
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_mouse_up(point(px(2.), px(2.)), MouseButton::Left, Modifiers::none());
        let orbited = window
            .update(&mut context, |shell, _, _| {
                assert!(shell.pending_camera.is_none());
                assert_eq!(shell.studio.history_label(Direction::Undo), Some("Caméra"));
                assert_ne!(
                    shell.studio.document().value()["camera"],
                    initial.value()["camera"]
                );
                shell.studio.document().clone()
            })
            .unwrap();
        context.simulate_mouse_down(
            dial.center() + point(px(20.), px(0.)),
            MouseButton::Left,
            Modifiers::none(),
        );
        context.simulate_mouse_move(
            dial.center() + point(px(0.), px(35.)),
            MouseButton::Left,
            Modifiers::none(),
        );
        context.simulate_mouse_up(
            dial.center() + point(px(200.), px(40.)),
            MouseButton::Left,
            Modifiers::none(),
        );
        let final_document = window
            .update(&mut context, |shell, _, _| {
                assert!(shell.settings_view.wind_drag.is_none());
                assert!((shell.studio.wind().value(Parameter::Strength) - 5.).abs() < 1e-8);
                let commands = shell.test_commands.as_ref().unwrap();
                assert!(commands.len() >= 3);
                assert!(commands.iter().all(|command| command["type"] == "wind"));
                shell.studio.document().clone()
            })
            .unwrap();
        context.simulate_keystrokes("cmd-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.document(), &orbited);
                assert_eq!(shell.studio.history_label(Direction::Undo), Some("Caméra"));
                assert_eq!(
                    shell.test_commands.as_ref().unwrap().last().unwrap()["type"],
                    "wind"
                );
            })
            .unwrap();
        context.simulate_keystrokes("cmd-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.document(), &initial);
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                assert_eq!(
                    shell.test_commands.as_ref().unwrap().last().unwrap()["type"],
                    "camera"
                );
            })
            .unwrap();
        context.simulate_keystrokes("cmd-shift-z");
        window
            .update(&mut context, |shell, _, _| {
                assert_eq!(shell.studio.document(), &orbited)
            })
            .unwrap();
        context.simulate_keystrokes("cmd-shift-z");
        window
            .update(&mut context, |shell, window, cx| {
                assert_eq!(shell.studio.document(), &final_document);
                shell
                    .settings_view
                    .focus("wind-elevation-plus")
                    .focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        context.simulate_keystrokes("enter");
        window
            .update(&mut context, |shell, _, _| {
                assert!((shell.studio.wind().value(Parameter::Elevation) - 1.).abs() < 1e-8);
            })
            .unwrap();
    }

    #[gpui::test]
    fn scene_owns_tool_keys_and_uses_p_for_pause(cx: &mut TestAppContext) {
        use gpui::{AppContext, KeyDownEvent, KeyUpEvent, Keystroke, PlatformInput};
        let window = shell(cx, 360., 330.);
        window
            .update(cx, |_, window, _| window.activate_window())
            .unwrap();
        cx.run_until_parked();
        let dispatch = |cx: &mut TestAppContext, key: &'static str, down: bool| {
            cx.update_window(window.into(), |_, window, cx| {
                let keystroke = Keystroke::parse(key).unwrap();
                let event = if down {
                    PlatformInput::KeyDown(KeyDownEvent {
                        keystroke,
                        is_held: false,
                        prefer_character_input: false,
                    })
                } else {
                    PlatformInput::KeyUp(KeyUpEvent { keystroke })
                };
                window.dispatch_event(event, cx)
            })
            .unwrap()
            .default_prevented
        };
        assert!(
            !dispatch(cx, "space", true),
            "Espace sans outil ne met pas en pause"
        );
        assert!(dispatch(cx, "p", true), "P commande la pause");
        for key in ["-", "="] {
            assert!(
                !dispatch(cx, key, true),
                "le volume laisse la scène traiter {key}"
            );
        }
        cx.simulate_keystrokes(window.into(), "2");
        assert!(dispatch(cx, "right", true), "la flèche vise dans la scène");
        assert!(dispatch(cx, "space", true), "Espace commande le tir");
        assert!(dispatch(cx, "up", true), "la flèche vise pendant le tir");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.scene_aim, [0.05, 0.05]);
                assert!(shell.keyboard_trigger);
            })
            .unwrap();
        assert!(
            dispatch(cx, "space", false),
            "le relâchement termine le tir"
        );
        window
            .update(cx, |shell, _, _| assert!(!shell.keyboard_trigger))
            .unwrap();
        dispatch(cx, "space", true);
        window
            .update(cx, |shell, window, cx| {
                shell
                    .settings_view
                    .focus("tool-radius-150")
                    .focus(window, cx);
            })
            .unwrap();
        cx.run_until_parked();
        assert!(!dispatch(cx, "-", true), "le rayon garde son clavier");
        cx.simulate_keystrokes(window.into(), "space");
        window
            .update(cx, |shell, _, _| {
                assert!(!shell.keyboard_trigger, "le focus du réglage libère le tir");
                assert_eq!(shell.studio.document().value()["toolRadii"]["lance"], 1.5);
            })
            .unwrap();
        window
            .update(cx, |shell, window, cx| {
                shell
                    .settings_view
                    .focus("toggle-settings")
                    .focus(window, cx);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "shift-tab");
        window
            .update(cx, |shell, window, _| {
                assert!(shell.focus.is_focused(window))
            })
            .unwrap();
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("volume-down").focus(window, cx);
            })
            .unwrap();
        assert!(dispatch(cx, "-", true), "le volume a le focus");
    }

    #[gpui::test]
    fn spectacle_hands_back_scene_input_before_applying_it(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_keystrokes("2 k p");
        window
            .update(&mut context, |shell, _, _| {
                assert!(
                    shell.show_controls.test_spectacle,
                    "P conserve le Spectacle"
                );
            })
            .unwrap();
        context.simulate_keystrokes("right");
        window
            .update(&mut context, |shell, _, _| {
                assert!(
                    !shell.show_controls.test_spectacle,
                    "la visée reprend la main"
                );
                assert_eq!(shell.scene_aim, [0.05, 0.]);
            })
            .unwrap();

        context.simulate_keystrokes("k space");
        window
            .update(&mut context, |shell, _, _| {
                assert!(
                    !shell.show_controls.test_spectacle,
                    "le tir reprend la main"
                );
            })
            .unwrap();

        context.simulate_keystrokes("1 k");
        let at = point(px(352.), px(320.));
        context.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, _, _| {
                assert!(
                    !shell.show_controls.test_spectacle,
                    "l’orbite reprend la main"
                );
            })
            .unwrap();
        context.simulate_mouse_up(at, MouseButton::Left, Modifiers::none());
    }

    #[gpui::test]
    fn corridor_accepts_the_standard_lance_shortcut(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        window
            .update(cx, |shell, _, cx| {
                let document = super::default_document("couloir", Tier::M, None).unwrap();
                shell.studio.admit(document, None);
                assert_eq!(
                    crate::input::Tool::selected(shell.studio.document()),
                    crate::input::Tool::Carried
                );
                cx.notify();
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "2");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.document().value()["selectedTool"], "lance");
            })
            .unwrap();
    }

    #[gpui::test]
    fn direction_dial_moves_force_in_twentieths(cx: &mut TestAppContext) {
        use crate::wind::Parameter;
        let window = shell(cx, 360., 330.);
        window
            .update(cx, |shell, window, cx| {
                shell.settings_view.focus("wind-settings").focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter tab tab tab tab tab");
        focused(cx, window, "wind-dial");
        let dial = window
            .update(cx, |shell, _, _| shell.settings_view.wind_bounds.get())
            .unwrap();
        let reach = f32::from(dial.size.width) / 2. - 12.;
        let at = dial.center() + point(px(6. + reach * 0.47), px(0.));
        let mut context = VisualTestContext::from_window(window.into(), cx);
        context.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
        context.simulate_mouse_up(at, MouseButton::Left, Modifiers::none());
        window
            .update(&mut context, |shell, _, _| {
                let force = shell.studio.wind().value(Parameter::Strength);
                assert!((force - 2.35).abs() < 1e-8, "force = {force}");
            })
            .unwrap();
    }

    #[gpui::test]
    fn tool_shortcuts_buttons_and_radius_history(cx: &mut TestAppContext) {
        let window = shell(cx, 360., 330.);
        cx.simulate_keystrokes(window.into(), "6");
        window
            .update(cx, |shell, window, cx| {
                assert_eq!(shell.studio.document().value()["selectedTool"], "explosion");
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                shell.settings_view.focus("tool-souffle").focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "enter");
        window
            .update(cx, |shell, window, cx| {
                assert_eq!(shell.studio.document().value()["selectedTool"], "souffle");
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
                shell
                    .settings_view
                    .focus("tool-radius-150")
                    .focus(window, cx);
                shell.settings_view.reveal_focus(window);
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "space");
        window
            .update(cx, |shell, _, _| {
                assert_eq!(shell.studio.document().value()["toolRadii"]["souffle"], 1.5);
                assert_eq!(
                    shell.studio.history_label(Direction::Undo),
                    Some("Rayon d’action")
                );
            })
            .unwrap();
        cx.simulate_keystrokes(window.into(), "cmd-z");
        window
            .update(cx, |shell, _, _| {
                assert!(shell.studio.document().value().get("toolRadii").is_none());
                assert_eq!(shell.studio.document().value()["selectedTool"], "souffle");
                assert_eq!(shell.studio.history_label(Direction::Undo), None);
            })
            .unwrap();
    }
}
