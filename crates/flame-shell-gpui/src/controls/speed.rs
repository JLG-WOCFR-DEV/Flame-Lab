use super::*;
use crate::clock::{MAX_SPEED, MIN_SPEED};

pub(super) const IDS: [&str; 4] = ["speed", "speed-half", "speed-normal", "speed-double"];

#[derive(Clone, Copy)]
pub(crate) enum SpeedChange {
    Half,
    Normal,
    Double,
}

// Keyboard and accessibility steps land on exact hundredths, including 1×.
fn nudge(value: f64, hundredths: i16) -> f64 {
    ((value * 100.).round() + f64::from(hundredths)) / 100.
}

impl Shell {
    fn speed(&self) -> f64 {
        #[cfg(test)]
        if self.test_commands.is_some() {
            return self.settings_view.test_clock.speed();
        }
        self.viewport.as_ref().map_or(1., |v| v.clock.speed())
    }

    fn set_speed(&mut self, value: f64, cx: &mut Context<Self>) {
        // Match the hundredth shown by the slider and the exact audio gate.
        let value = if (0.995..=1.005).contains(&value) {
            1.
        } else {
            value
        };
        #[cfg(test)]
        if self.test_commands.is_some() {
            self.settings_view
                .test_clock
                .set_speed(value, self.studio.document().tier());
            cx.notify();
            return;
        }
        if self.show_available()
            && let Some(viewport) = &mut self.viewport
        {
            viewport.set_speed(value);
            cx.notify();
        }
    }

    pub(crate) fn change_speed(&mut self, change: SpeedChange, cx: &mut Context<Self>) {
        let value = match change {
            SpeedChange::Half => self.speed() * 0.5,
            SpeedChange::Normal => 1.,
            SpeedChange::Double => self.speed() * 2.,
        };
        self.set_speed(value, cx);
    }

    pub(super) fn speed_at(&mut self, x: Pixels, cx: &mut Context<Self>) {
        let track = self.settings_view.speed_bounds.get();
        let ratio = f64::from(f32::from(x - track.origin.x) / f32::from(track.size.width).max(1.));
        self.set_speed(
            MIN_SPEED + ratio.clamp(0., 1.) * (MAX_SPEED - MIN_SPEED),
            cx,
        );
    }

    pub(super) fn speed_panel(&self, cx: &Context<Self>) -> impl IntoElement {
        let value = self.speed();
        let label = format!("{value:.2}×");
        let bounds = self.settings_view.speed_bounds.clone();
        let focus = self.settings_view.focus("speed").clone();
        let mut slider = div()
            .id("speed")
            .accessibility_id("speed")
            .role(Role::Slider)
            .aria_label("Vitesse de simulation")
            .aria_value(label.clone())
            .aria_numeric_value(value)
            .aria_min_numeric_value(MIN_SPEED)
            .aria_max_numeric_value(MAX_SPEED)
            .aria_numeric_value_step(0.01)
            .aria_orientation(Orientation::Horizontal)
            .track_focus(&focus)
            .cursor_pointer()
            .relative()
            .h(px(23.))
            .w_full()
            .border_1()
            .border_color(rgb(0x42424b))
            .focus(|s| s.border_color(rgb(0xffc077)))
            .child(
                canvas(move |b, _, _| bounds.set(b), |_, _, _, _| {})
                    .absolute()
                    .size_full(),
            )
            .child(
                div()
                    .absolute()
                    .left(relative(
                        ((value - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) as f32,
                    ))
                    .top(px(2.))
                    .bottom(px(2.))
                    .w(px(2.))
                    .bg(rgb(0xffad6a)),
            )
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, event: &MouseDownEvent, window, cx| {
                    focus.focus(window, cx);
                    this.cancel_settings_drag(cx);
                    this.settings_view.speed_drag = true;
                    this.speed_at(event.position.x, cx);
                    cx.stop_propagation();
                }),
            )
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                if event.keystroke.modifiers.modified() {
                    return;
                }
                let value = this.speed();
                let next = match event.keystroke.key.as_str() {
                    "left" | "down" => nudge(value, -1),
                    "right" | "up" => nudge(value, 1),
                    "home" => MIN_SPEED,
                    "end" => MAX_SPEED,
                    "pageup" => nudge(value, 25),
                    "pagedown" => nudge(value, -25),
                    _ => return,
                };
                this.set_speed(next, cx);
                window.prevent_default();
                cx.stop_propagation();
            }));
        for (action, delta) in [
            (AccessibleAction::Increment, 1),
            (AccessibleAction::Decrement, -1),
        ] {
            let weak = cx.entity().downgrade();
            slider = slider.on_a11y_action(action, move |_, _, cx| {
                _ = weak.update(cx, |this, cx| {
                    this.set_speed(nudge(this.speed(), delta), cx)
                });
            });
        }
        let weak = cx.entity().downgrade();
        let slider = slider.on_a11y_action(AccessibleAction::SetValue, move |data, _, cx| {
            if let Some(accesskit::ActionData::NumericValue(value)) = data {
                _ = weak.update(cx, |this, cx| this.set_speed(*value, cx));
            }
        });
        let mut row = div()
            .flex()
            .flex_wrap()
            .gap_1()
            .items_center()
            .child(format!("Vitesse · {label}"));
        for (id, label, action) in [
            ("speed-half", "÷2 · F6", SpeedChange::Half),
            ("speed-normal", "1× · F7", SpeedChange::Normal),
            ("speed-double", "×2 · F8", SpeedChange::Double),
        ] {
            row = row.child(self.setting_button(id, label, Some(Action::Speed(action)), cx));
        }
        div().flex().flex_col().gap_1().child(row).child(slider)
    }
}
