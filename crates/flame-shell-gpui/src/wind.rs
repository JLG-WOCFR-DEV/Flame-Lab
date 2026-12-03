//! C112–C122 wind settings in document coordinates (+X, +Z, then elevation).
use flame_core::{
    document::{SceneDocument, parse},
    recipe,
    session::StudioView,
};
use serde_json::{Value, json};

type Vector = [f64; 3];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Parameter {
    Bearing,
    Elevation,
    Strength,
    Intensity,
    Frequency,
    Spread,
    Variation,
    Duration,
    Gap,
}

impl Parameter {
    pub const ALL: [Self; 9] = [
        Self::Bearing,
        Self::Elevation,
        Self::Strength,
        Self::Intensity,
        Self::Frequency,
        Self::Spread,
        Self::Variation,
        Self::Duration,
        Self::Gap,
    ];

    pub fn id(self) -> &'static str {
        [
            "bearing",
            "elevation",
            "strength",
            "intensity",
            "frequency",
            "spread",
            "variation",
            "durationVariation",
            "gapVariation",
        ][self as usize]
    }

    pub fn label(self) -> &'static str {
        [
            "Direction",
            "Inclinaison",
            "Force",
            "Intensité des rafales",
            "Fréquence",
            "Écart de direction",
            "Variation d’intensité",
            "Variation de durée",
            "Variation de l’accalmie",
        ][self as usize]
    }

    pub fn limits(self) -> (f64, f64, f64, &'static str) {
        use Parameter::*;
        match self {
            Bearing => (0., 360., 1., "°"),
            Elevation => (-90., 90., 1., "°"),
            Strength => (0., 5., 0.05, "m/s²"),
            Intensity => (0., 10., 0.1, "m/s²"),
            Frequency => (1., 60., 1., "/min"),
            Spread => (0., 180., 1., "°"),
            Variation => (0., 100., 1., "%"),
            Duration | Gap => (0., 90., 1., "%"),
        }
    }

    pub fn text(self, value: f64) -> String {
        let (_, _, step, unit) = self.limits();
        let decimals = if step == 0.05 {
            2
        } else if step == 0.1 {
            1
        } else {
            0
        };
        format!("{value:.decimals$} {unit}").replace('.', ",")
    }
}

#[derive(Clone, Copy)]
pub(crate) enum Change {
    Value(Parameter, f64),
    Heading { bearing: f64, force: f64 },
    Preset(Preset),
}

#[derive(Clone, Copy)]
pub(crate) enum Preset {
    Calm,
    Breeze,
    Gusts,
    Storm,
}

impl Preset {
    pub const ALL: [Self; 4] = [Self::Calm, Self::Breeze, Self::Gusts, Self::Storm];

    pub fn label(self) -> &'static str {
        ["Calme", "Brise", "Rafales", "Tempête"][self as usize]
    }

    pub(crate) fn values(self, document: &SceneDocument) -> (f64, f64, [f64; 5]) {
        let buoyancy = recipe::native(document.preset())
            .expect("recette validée")
            .flow["buoyancy"]
            .as_f64()
            .expect("poussée de la recette");
        let scale = (buoyancy / 2.).min(4.);
        let (strength, intensity, gust) = match self {
            Self::Calm => (0., 0., Wind::IDLE),
            Self::Breeze => (0.15, 0., Wind::IDLE),
            Self::Gusts => (0.25, 0.75, [18., 20., 35., 25., 35.]),
            Self::Storm => (1., 1.5, [38., 40., 45., 55., 60.]),
        };
        (
            (strength * scale * 20.).round() / 20.,
            (intensity * scale * 10.).round() / 10.,
            gust,
        )
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Wind {
    steady: Vector,
    peak: Vector,
    angles: [f64; 2],
    gust: [f64; 5],
}

fn magnitude([x, y, z]: Vector) -> f64 {
    x.hypot(y).hypot(z)
}

fn angles([x, y, z]: Vector) -> [f64; 2] {
    [
        (z.atan2(x).to_degrees() + 360.) % 360.,
        y.atan2(x.hypot(z)).to_degrees(),
    ]
}

fn vector([bearing, elevation]: [f64; 2], force: f64) -> Vector {
    if force == 0. {
        return [0.; 3];
    }
    let (b_sin, b_cos) = bearing.to_radians().sin_cos();
    let (e_sin, e_cos) = elevation.to_radians().sin_cos();
    [force * e_cos * b_cos, force * e_sin, force * e_cos * b_sin]
}

fn read(value: &Value) -> Vector {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

impl Wind {
    const IDLE: [f64; 5] = [12., 0., 0., 0., 0.];

    pub fn read(document: &SceneDocument, draft: Option<Self>) -> Self {
        let doc = document.value();
        let steady = doc["flow"].get("wind").map(read).unwrap_or_else(|| {
            read(
                &recipe::native(document.preset())
                    .expect("recette validée")
                    .flow["wind"],
            )
        });
        let gust = &doc["gust"];
        let peak = read(&gust["peak"]);
        let angles = if steady != [0.; 3] {
            angles(steady)
        } else if let Some(bearing) = doc["windOrientation"]["bearing"].as_f64() {
            [
                bearing,
                doc["windOrientation"]["elevation"].as_f64().unwrap(),
            ]
        } else {
            angles(peak)
        };
        let gust = if gust.is_null() {
            draft.map_or(Self::IDLE, |draft| draft.gust)
        } else {
            std::array::from_fn(|i| {
                gust[Parameter::ALL[i + Parameter::Frequency as usize].id()]
                    .as_f64()
                    .unwrap_or(Self::IDLE[i])
            })
        };
        Self {
            steady,
            peak,
            angles,
            gust,
        }
    }

    pub fn value(self, parameter: Parameter) -> f64 {
        match parameter {
            Parameter::Bearing => self.angles[0],
            Parameter::Elevation => self.angles[1],
            Parameter::Strength => magnitude(self.steady),
            Parameter::Intensity => magnitude(self.peak),
            parameter => self.gust[parameter as usize - Parameter::Frequency as usize],
        }
    }

    pub fn gust_bearing(self) -> f64 {
        if self.peak == [0.; 3] {
            self.angles[0]
        } else {
            angles(self.peak)[0]
        }
    }

    pub fn bounds(self, parameter: Parameter) -> (f64, f64, f64) {
        let (min, limit, step, _) = parameter.limits();
        (min, limit.max(self.value(parameter)), step)
    }

    pub fn preset_selected(self, preset: Preset, document: &SceneDocument) -> bool {
        let (force, intensity, gust) = preset.values(document);
        let same = |a: f64, b: f64| (a - b).abs() < 1e-8;
        let steady = self.value(Parameter::Strength);
        let peak = self.value(Parameter::Intensity);
        same(steady, force)
            && same(peak, intensity)
            && (intensity == 0.
                || self.gust == gust
                    && (0..3).all(|axis| same(self.steady[axis] / steady, self.peak[axis] / peak)))
    }

    pub fn change(
        mut self,
        change: Change,
        document: &SceneDocument,
    ) -> Result<(SceneDocument, Self), String> {
        use Parameter::*;
        match change {
            Change::Preset(preset) => {
                if self.preset_selected(preset, document) {
                    return Ok((document.clone(), self));
                }
                let (strength, intensity, gust) = preset.values(document);
                self.steady = vector(self.angles, strength);
                self.peak = vector(self.angles, intensity);
                self.gust = gust;
            }
            Change::Heading { bearing, force } => {
                self.set(Bearing, bearing);
                self.set(Strength, force);
            }
            Change::Value(parameter, value) => self.set(parameter, value),
        }
        let previous = Wind::read(document, None);
        let mut next = document.value().clone();
        if self.steady != previous.steady {
            next["flow"]["wind"] = json!(self.steady);
        }
        let object = next.as_object_mut().expect("document validé");
        if self.peak == [0.; 3] {
            object.remove("gust");
        } else {
            let [frequency, spread, variation, duration, gap] = self.gust;
            object.insert("gust".into(), json!({
                "peak": self.peak, "frequency": frequency, "spread": spread, "variation": variation,
                "durationVariation": duration, "gapVariation": gap,
            }));
        }
        if self.steady == [0.; 3] {
            let [bearing, elevation] = self.angles;
            if matches!(
                change,
                Change::Value(Bearing | Elevation, _) | Change::Heading { .. } | Change::Preset(_)
            ) || object.contains_key("windOrientation")
                || previous.steady != self.steady
                || (previous.peak != [0.; 3] && self.peak == [0.; 3])
            {
                object.insert(
                    "windOrientation".into(),
                    json!({"bearing": bearing, "elevation": elevation}),
                );
            }
        } else {
            object.remove("windOrientation");
        }
        let next = parse(&next.to_string()).map_err(|error| error.to_string())?;
        Ok((next, self))
    }

    fn set(&mut self, parameter: Parameter, value: f64) {
        use Parameter::*;
        if !value.is_finite() {
            return;
        }
        let (min, max, _) = self.bounds(parameter);
        let value = value.clamp(min, max);
        if (self.value(parameter) - value).abs() < 1e-12 {
            return;
        }
        match parameter {
            Bearing | Elevation => {
                let i = usize::from(parameter == Elevation);
                self.angles[i] = value;
                let rotate = |v| {
                    let mut a = angles(v);
                    a[i] = value;
                    vector(a, magnitude(v))
                };
                self.steady = rotate(self.steady);
                self.peak = rotate(self.peak);
            }
            Strength => self.steady = vector(self.angles, value),
            Intensity => {
                self.peak = vector(
                    if self.peak == [0.; 3] {
                        self.angles
                    } else {
                        angles(self.peak)
                    },
                    value,
                )
            }
            parameter => self.gust[parameter as usize - Frequency as usize] = value,
        }
    }
}

use crate::{Shell, controls::Action, session::Edit};
use gpui::{prelude::*, *};
use std::time::Instant;

pub(crate) struct WindDrag {
    start: Pixels,
    elevation: f64,
    preview: Option<WindPreview>,
}

struct WindPreview {
    change: Change,
    document: SceneDocument,
    wind: Wind,
}

impl Shell {
    pub(crate) fn displayed_wind(&self) -> Wind {
        self.settings_view
            .wind_drag
            .as_ref()
            .and_then(|drag| drag.preview.as_ref())
            .map_or_else(|| self.studio.wind(), |preview| preview.wind)
    }

    pub(crate) fn aim_wind(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) -> bool {
        let drag = self.settings_view.wind_drag.as_ref().expect("cadran saisi");
        let bounds = self.settings_view.wind_bounds.get();
        let parameter = self.settings_view.wind_parameter;
        let wind = self.displayed_wind();
        let (min, max, step) = wind.bounds(parameter);
        let x = f64::from(position.x - bounds.center().x);
        let y = f64::from(position.y - bounds.center().y);
        let radius = x.hypot(y);
        let angle = y.atan2(x).to_degrees();
        let reach =
            ((radius - 6.) / (f64::from(bounds.size.width) / 2. - 12.).max(1.)).clamp(0., 1.);
        let scalar = |value: f64| (value / step).round() * step;
        let change = match parameter {
            Parameter::Bearing => {
                let (_, force_max, force_step, _) = Parameter::Strength.limits();
                let scale = wind.value(Parameter::Strength).max(force_max)
                    + wind.value(Parameter::Intensity);
                Change::Heading {
                    bearing: if radius <= 6. {
                        wind.value(parameter)
                    } else {
                        angle.round().rem_euclid(360.)
                    },
                    force: ((reach * scale / force_step).round() * force_step).min(force_max),
                }
            }
            Parameter::Elevation => Change::Value(
                parameter,
                (drag.elevation + f64::from(drag.start - position.y)).round(),
            ),
            Parameter::Spread if radius > 6. => {
                let bearing = wind.gust_bearing();
                Change::Value(
                    parameter,
                    ((angle - bearing + 180.).rem_euclid(360.) - 180.)
                        .abs()
                        .round(),
                )
            }
            Parameter::Spread => return true,
            _ => Change::Value(parameter, min + scalar(reach * (max - min))),
        };
        let committed = self.studio.document();
        let before = drag
            .preview
            .as_ref()
            .map_or(committed, |preview| &preview.document)
            .clone();
        self.message =
            match self
                .studio
                .wind()
                .change(change, committed)
                .and_then(|(document, wind)| {
                    self.apply_settings_preview(&before, &document)?;
                    Ok(WindPreview {
                        change,
                        document,
                        wind,
                    })
                }) {
                Ok(preview) => {
                    self.settings_view
                        .wind_drag
                        .as_mut()
                        .expect("cadran saisi")
                        .preview = Some(preview);
                    None
                }
                Err(error) => Some(error),
            };
        self.input(cx);
        self.message.is_none()
    }

    pub(crate) fn cancel_wind(&mut self, cx: &mut Context<Self>) {
        if let Some(preview) = self
            .settings_view
            .wind_drag
            .take()
            .and_then(|drag| drag.preview)
        {
            self.restore_settings_preview(&preview.document, cx);
        }
    }

    pub(crate) fn release_wind(
        &mut self,
        position: Point<Pixels>,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        if self.aim_wind(position, cx) {
            if let Some(preview) = self
                .settings_view
                .wind_drag
                .take()
                .and_then(|drag| drag.preview)
            {
                self.edit(Edit::Wind(preview.change), None, window, cx);
                if self.message.is_some() {
                    self.restore_settings_preview(&preview.document, cx);
                }
            }
        } else {
            self.cancel_wind(cx);
        }
    }

    pub(crate) fn wind_dial(&self, cx: &Context<Self>) -> impl IntoElement {
        let parameter = self.settings_view.wind_parameter;
        let wind = self.displayed_wind();
        let value = wind.value(parameter);
        let (min, max, step) = wind.bounds(parameter);
        let bounds = self.settings_view.wind_bounds.clone();
        let focus = self.settings_view.focus("wind-dial").clone();
        let active = self
            .viewport
            .as_ref()
            .and_then(|v| v.core.effective_studio_wind());
        let weak = cx.weak_entity();
        let mut dial = div()
            .id("wind-dial")
            .accessibility_id("wind-dial")
            .debug_selector(|| "wind-dial".to_owned())
            .role(Role::Slider)
            .aria_label(format!("Cadran · {}", parameter.label()))
            .aria_value(parameter.text(value))
            .aria_numeric_value(value)
            .aria_min_numeric_value(min)
            .aria_max_numeric_value(max)
            .aria_numeric_value_step(step)
            .track_focus(&focus)
            .relative()
            .size(px(112.))
            .flex_shrink_0()
            .rounded_full()
            .border_1()
            .border_color(rgb(0x60616c))
            .bg(rgb(0x292a31))
            .focus(|style| style.border_color(rgb(0xffc077)))
            .cursor_pointer()
            .child(
                canvas(
                    move |measured, _, _| bounds.set(measured),
                    move |measured, _, window, _| {
                        let center = measured.center();
                        let reach = measured.size.width / 2. - px(12.);
                        let mut line = |angle: f64, fraction: f64, color, width| {
                            let (sin, cos) = angle.to_radians().sin_cos();
                            let length = reach * fraction.clamp(0.05, 1.) as f32;
                            let mut path = PathBuilder::stroke(px(width));
                            path.move_to(center);
                            path.line_to(center + point(length * cos as f32, length * sin as f32));
                            if let Ok(path) = path.build() {
                                window.paint_path(path, color);
                            }
                        };
                        let heading = wind.value(Parameter::Bearing);
                        let scale = wind.value(Parameter::Strength).max(5.)
                            + wind.value(Parameter::Intensity);
                        match parameter {
                            Parameter::Bearing | Parameter::Strength => line(
                                heading,
                                wind.value(Parameter::Strength) / scale,
                                rgb(0xffad6a),
                                3.,
                            ),
                            Parameter::Elevation => line(-value, 0.8, rgb(0xffad6a), 3.),
                            Parameter::Spread => {
                                let bearing = wind.gust_bearing();
                                line(bearing, 1., rgb(0xffad6a), 2.);
                                line(bearing - value, 0.85, rgb(0x8ed8ee), 2.);
                                line(bearing + value, 0.85, rgb(0x8ed8ee), 2.);
                            }
                            _ => line(heading, (value - min) / (max - min), rgb(0x8ed8ee), 3.),
                        }
                        if let Some([x, y, z]) = active
                            && wind.value(Parameter::Intensity) > 0.
                            && matches!(parameter, Parameter::Bearing | Parameter::Elevation)
                        {
                            let angle = if parameter == Parameter::Elevation {
                                -y.atan2(x.hypot(z))
                            } else {
                                z.atan2(x)
                            };
                            line(
                                angle.to_degrees(),
                                x.hypot(y).hypot(z) / scale,
                                rgb(0x8ed8ee),
                                2.,
                            );
                        }
                    },
                )
                .size_full(),
            )
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, event: &MouseDownEvent, window, cx| {
                    focus.focus(window, cx);
                    this.cancel_settings_drag(cx);
                    this.studio.gestures.seal();
                    this.settle_camera();
                    this.settings_view.wind_drag = Some(WindDrag {
                        start: event.position.y,
                        elevation: this.studio.wind().value(Parameter::Elevation),
                        preview: None,
                    });
                    this.aim_wind(event.position, cx);
                    cx.stop_propagation();
                }),
            )
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                let key = &event.keystroke;
                if key.modifiers.modified() {
                    return;
                }
                let parameter = this.settings_view.wind_parameter;
                let wind = this.studio.wind();
                let (min, max, step) = wind.bounds(parameter);
                let current = wind.value(parameter);
                let (parameter, value) = match key.key.as_str() {
                    key @ ("left" | "down" | "right" | "up") => {
                        let delta = if matches!(key, "left" | "down") {
                            -step
                        } else {
                            step
                        };
                        let value = (current / step).round() * step + delta;
                        (
                            parameter,
                            if parameter == Parameter::Bearing {
                                value.rem_euclid(360.)
                            } else {
                                value
                            },
                        )
                    }
                    key @ ("pageup" | "pagedown") if parameter == Parameter::Bearing => {
                        let step = if key == "pageup" { 0.05 } else { -0.05 };
                        (
                            Parameter::Strength,
                            (wind.value(Parameter::Strength) * 20.).round() / 20. + step,
                        )
                    }
                    "pageup" => (parameter, current + 10. * step),
                    "pagedown" => (parameter, current - 10. * step),
                    "home" => (parameter, min),
                    "end" => (parameter, max),
                    _ => return,
                };
                this.cancel_settings_drag(cx);
                let group = this.studio.gestures.key(
                    parameter.id(),
                    &key.key,
                    Instant::now(),
                    event.is_held,
                );
                this.edit(
                    Edit::Wind(Change::Value(parameter, value)),
                    Some(group),
                    window,
                    cx,
                );
                window.prevent_default();
                cx.stop_propagation();
            }));
        for (action, delta) in [
            (AccessibleAction::Increment, step),
            (AccessibleAction::Decrement, -step),
        ] {
            let weak = weak.clone();
            dial = dial.on_a11y_action(action, move |_, window, cx| {
                _ = weak.update(cx, |this, cx| {
                    let value = this.studio.wind().value(parameter);
                    this.edit(
                        Edit::Wind(Change::Value(parameter, value + delta)),
                        None,
                        window,
                        cx,
                    );
                });
            });
        }
        dial = dial.on_a11y_action(AccessibleAction::SetValue, move |data, window, cx| {
            if let Some(accesskit::ActionData::NumericValue(value)) = data
                && value.is_finite()
            {
                _ = weak.update(cx, |this, cx| {
                    this.edit(
                        Edit::Wind(Change::Value(parameter, *value)),
                        None,
                        window,
                        cx,
                    );
                });
            }
        });
        div().flex().gap_3().items_center().child(dial).child(
            div()
                .flex()
                .flex_col()
                .gap_1()
                .child(parameter.label())
                .child(parameter.text(value))
                .when(parameter == Parameter::Bearing, |text| {
                    text.child(Parameter::Strength.text(wind.value(Parameter::Strength)))
                        .child("0° +X · 90° +Z")
                }),
        )
    }

    pub(crate) fn wind_value(&self, parameter: Parameter, cx: &Context<Self>) -> impl IntoElement {
        let value = self.displayed_wind().value(parameter);
        let (_, _, step, _) = parameter.limits();
        let active = self.settings_view.wind_parameter == parameter;
        let id = parameter.id();
        div()
            .flex()
            .items_center()
            .gap_1()
            .child(
                self.setting_button(
                    &format!("wind-{id}-mode"),
                    parameter.label(),
                    Some(Action::WindParameter(parameter)),
                    cx,
                )
                .aria_toggled(if active {
                    Toggled::True
                } else {
                    Toggled::False
                })
                .when(active, |button| button.bg(rgb(0x76421f))),
            )
            .child(div().flex_1().min_w_0().child(parameter.text(value)))
            .children(
                [
                    ("minus", "−", -step, "Diminuer"),
                    ("plus", "+", step, "Augmenter"),
                ]
                .map(|(part, sign, step, verb)| {
                    self.setting_button(
                        &format!("wind-{id}-{part}"),
                        sign,
                        Some(Action::Setting(Edit::Wind(Change::Value(
                            parameter,
                            value + step,
                        )))),
                        cx,
                    )
                    .aria_label(format!(
                        "{verb} · {} · {}",
                        parameter.label(),
                        parameter.text(value)
                    ))
                }),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::{Change, Parameter, Preset, Value, Wind};
    use flame_core::grid::Tier;
    use std::{path::Path, process::Command};

    #[test]
    fn disabling_a_gust_in_calm_keeps_its_inferred_direction() {
        let default = crate::controls::default_document("bois", Tier::S, None).unwrap();
        let mut doc = default.value().clone();
        doc["flow"]["wind"] = serde_json::json!([0, 0, 0]);
        doc["gust"] = serde_json::json!({"frequency": 12, "peak": [0, 0, 1]});
        let doc = flame_core::document::parse(&doc.to_string()).unwrap();
        let (calm, _) = Wind::read(&doc, None)
            .change(Change::Value(Parameter::Intensity, 0.), &doc)
            .unwrap();
        assert_eq!(calm.value()["windOrientation"]["bearing"], 90);
        assert!(calm.value().get("gust").is_none());
    }

    #[test]
    fn all_forty_c122_presets_match_typescript() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let node = Command::new("node")
            .current_dir(root)
            .args(["--experimental-strip-types", "--input-type=module", "-e", r#"
                import { PRESETS } from "./src/core/presets.ts";
                import { windPresetsFor } from "./src/app/windPresets.ts";
                console.log(JSON.stringify(Object.fromEntries(PRESETS.map(p => [p.id, windPresetsFor(p)]))));
            "#])
            .output()
            .expect("Node disponible");
        assert!(
            node.status.success(),
            "{}",
            String::from_utf8_lossy(&node.stderr)
        );
        let oracle: Value = serde_json::from_slice(&node.stdout).unwrap();
        let mut count = 0;
        for (id, presets) in oracle.as_object().unwrap() {
            let default = crate::controls::default_document(id, Tier::S, None).unwrap();
            let wind = Wind::read(&default, None);
            for (preset, expected) in Preset::ALL.into_iter().zip(presets.as_array().unwrap()) {
                let (document, actual) = wind.change(Change::Preset(preset), &default).unwrap();
                assert_eq!(preset.label(), expected["label"]);
                assert!(actual.preset_selected(preset, &document));
                for parameter in Parameter::ALL.into_iter().skip(2) {
                    let expected = expected[parameter.id()].as_f64().unwrap();
                    assert!(
                        (actual.value(parameter) - expected).abs() < 1e-10,
                        "{id} {} {}: {} != {expected}",
                        preset.label(),
                        parameter.label(),
                        actual.value(parameter)
                    );
                }
                count += 1;
            }
        }
        assert_eq!(count, 40);
    }
}
