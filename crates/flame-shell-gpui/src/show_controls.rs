use crate::{
    Shell,
    audio::{Track, authorize_mic},
    controls::Action,
    input::Piece,
    spectacle::Playback,
};
use gpui::{prelude::*, *};
use std::sync::atomic::Ordering;

pub(crate) const BUTTONS: [&str; 7] = [
    "spectacle",
    "pyro-vj",
    "vj-mic",
    "vj-file",
    "fire-sound",
    "volume-down",
    "volume-up",
];

#[derive(Default, PartialEq, Eq)]
enum Request {
    #[default]
    Idle,
    Choose,
    Starting(u64, &'static str),
}

#[derive(Default)]
pub(crate) struct ShowControls {
    request: Request,
    generation: u64,
    monitoring_audio: bool,
    deferred_vj: Option<(u64, Result<Option<VjSource>, String>)>,
    export_audio_event: Option<AudioEvent>,
    #[cfg(test)]
    pub(crate) test_spectacle: bool,
}

impl ShowControls {
    fn start(&mut self, label: &'static str) -> u64 {
        self.generation = self.generation.wrapping_add(1);
        self.request = Request::Starting(self.generation, label);
        self.generation
    }

    #[cfg(test)]
    pub(crate) fn start_simulated_source(&mut self) -> u64 {
        self.start("Source simulée")
    }

    #[cfg(test)]
    pub(crate) fn keeps_simulated_source(&self, ticket: u64) -> bool {
        self.accepts(ticket)
    }

    fn accepts(&self, ticket: u64) -> bool {
        matches!(self.request, Request::Starting(current, _) if current == ticket)
    }

    fn complete<T>(&mut self, ticket: u64, value: T) -> Option<T> {
        if self.accepts(ticket) {
            self.request = Request::Idle;
            Some(value)
        } else {
            None
        }
    }
}

pub(crate) enum VjSource {
    Track(Track, u32),
    Microphone,
}

#[derive(Clone, Copy)]
struct AudioEvent {
    stop_show: bool,
    message: &'static str,
}

impl Shell {
    pub(crate) fn stop_show(&mut self, keep_input: bool) {
        self.show_controls.request = Request::Idle;
        #[cfg(test)]
        {
            self.show_controls.test_spectacle = false;
        }
        if let Some(viewport) = &mut self.viewport {
            if let Err(error) = viewport.stop_playback() {
                self.message = Some(error);
            }
            if !keep_input {
                viewport.audio.stop_input();
            }
        }
    }

    pub(crate) fn stop_for_device_loss(&mut self) {
        if let Some(viewport) = self.viewport.as_mut().or(self.export.parked.as_mut()) {
            viewport.paused = true;
            viewport.audio.stop();
        }
        self.show_controls.deferred_vj = None;
        self.show_controls.export_audio_event = None;
        // A parked core is shared with the worker. Its playback wind and
        // brushes are released after the worker returns the core to the shell.
        self.stop_show(false);
        self.message = Some(crate::exports::DEVICE_LOST.into());
    }

    pub(crate) fn resume_vj(&mut self) -> Result<(), String> {
        let Some(viewport) = &mut self.viewport else {
            return Ok(());
        };
        if !viewport.paused && viewport.audio.input_name().is_some() {
            viewport.start_playback(Playback::vj(self.studio.document())?)?;
        }
        Ok(())
    }

    pub(crate) fn show_active(&self) -> bool {
        #[cfg(test)]
        if self.show_controls.test_spectacle {
            return true;
        }
        self.show_controls.request != Request::Idle
            || self
                .viewport
                .as_ref()
                .is_some_and(|view| view.playback.is_some() || view.audio.input_name().is_some())
    }

    pub(crate) fn show_available(&self) -> bool {
        #[cfg(test)]
        if self.test_commands.is_some() {
            return true;
        }
        self.viewport.as_ref().is_some_and(|view| {
            !view.bench.enabled() && view.lost.load(std::sync::atomic::Ordering::Relaxed) == 0
        })
    }

    pub(crate) fn toggle_spectacle(&mut self) {
        let document = self.studio.document();
        if !self.show_available() || !Playback::supports_score(document) {
            return;
        }
        let playing = self.spectacle_playing();
        #[cfg(test)]
        if self.test_commands.is_some() {
            self.show_controls.test_spectacle = !playing;
            return;
        }
        self.stop_show(false);
        if !playing && let Some(view) = &mut self.viewport {
            let paddle = Piece::equipped(self.studio.document(), self.studio.profile).is_some();
            self.message = Playback::score(self.studio.document(), paddle)
                .and_then(|playback| view.start_playback(playback))
                .err();
        }
    }

    fn spectacle_playing(&self) -> bool {
        #[cfg(test)]
        if self.show_controls.test_spectacle {
            return true;
        }
        self.viewport.as_ref().is_some_and(|view| {
            view.playback
                .as_ref()
                .is_some_and(|(playback, _)| !playback.is_vj())
        })
    }

    pub(crate) fn yield_spectacle(&mut self) {
        if self.spectacle_playing() {
            self.stop_show(false);
        }
    }

    pub(crate) fn volume_focused(&self, window: &Window) -> bool {
        ["volume-down", "volume-up"]
            .into_iter()
            .any(|id| self.settings_view.focus(id).is_focused(window))
    }

    pub(crate) fn toggle_vj(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.show_available() {
            return;
        }
        self.message = None;
        let focus = if self.show_controls.request == Request::Choose {
            self.show_controls.request = Request::Idle;
            "pyro-vj"
        } else if self.show_controls.request != Request::Idle
            || self
                .viewport
                .as_ref()
                .is_some_and(|view| view.audio.input_name().is_some())
        {
            self.stop_show(false);
            "pyro-vj"
        } else {
            self.show_controls.request = Request::Choose;
            "vj-mic"
        };
        self.settings_view.focus(focus).focus(window, cx);
        self.settings_view.reveal_focus(window);
    }

    pub(crate) fn escape_show(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.show_controls.request == Request::Choose {
            self.show_controls.request = Request::Idle;
            self.settings_view.focus("pyro-vj").focus(window, cx);
            self.settings_view.reveal_focus(window);
        } else if self.spectacle_playing() {
            self.stop_show(false);
        } else {
            return false;
        }
        true
    }

    pub(crate) fn pick_vj(&mut self, mic: bool, window: &mut Window, cx: &mut Context<Self>) {
        if !self.show_available() || self.show_controls.request != Request::Choose {
            return;
        }
        self.stop_show(false);
        self.settings_view.focus("pyro-vj").focus(window, cx);
        self.settings_view.reveal_focus(window);
        let ticket = self.show_controls.start(if mic {
            "Connexion au micro…"
        } else {
            "Ouverture de la piste…"
        });
        if mic {
            cx.spawn_in(window, async move |this, cx| {
                let source = authorize_mic().await.map(|()| Some(VjSource::Microphone));
                let _ = this.update_in(cx, |shell, window, cx| {
                    shell.complete_vj(ticket, source, window, cx)
                });
            })
            .detach();
        } else {
            let picker = cx.prompt_for_paths(PathPromptOptions {
                files: true,
                directories: false,
                multiple: false,
                prompt: Some("Choisir une piste audio".into()),
            });
            cx.spawn_in(window, async move |this, cx| {
                let source = match picker.await {
                    Ok(Ok(Some(paths))) if paths.len() == 1 => {
                        let rate = this
                            .update_in(cx, |shell, _, cx| {
                                if !shell.show_controls.accepts(ticket) {
                                    return None;
                                }
                                let rate = shell
                                    .viewport
                                    .as_mut()
                                    .or(shell.export.parked.as_mut())
                                    .map(|view| view.audio.prepare_track());
                                shell.monitor_audio(cx);
                                rate
                            })
                            .ok()
                            .flatten();
                        match rate {
                            Some(Ok(rate)) => Track::open(paths.into_iter().next().unwrap(), rate)
                                .await
                                .map(|track| Some(VjSource::Track(track, rate))),
                            Some(Err(error)) => Err(error),
                            None => return,
                        }
                    }
                    Ok(Ok(_)) => Ok(None),
                    Ok(Err(error)) => Err(error.to_string()),
                    Err(error) => Err(error.to_string()),
                };
                let _ = this.update_in(cx, |shell, window, cx| {
                    shell.complete_vj(ticket, source, window, cx)
                });
            })
            .detach();
        }
    }

    pub(crate) fn complete_vj(
        &mut self,
        ticket: u64,
        source: Result<Option<VjSource>, String>,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        if self.export.job.is_some() {
            if self.show_controls.accepts(ticket) {
                self.show_controls.deferred_vj = Some((ticket, source));
            }
            return;
        }
        let Some(source) = self.show_controls.complete(ticket, source) else {
            return;
        };
        let result = source.and_then(|source| {
            let Some(view) = &mut self.viewport else {
                return Ok(());
            };
            match source {
                Some(VjSource::Track(track, rate)) => view.audio.attach_track(track, rate)?,
                Some(VjSource::Microphone) => view.audio.attach_mic()?,
                None => {
                    view.audio.stop_input();
                    return Ok(());
                }
            }
            self.resume_vj()
        });
        if let Err(message) = result {
            self.stop_show(false);
            announce_audio_error(window, &message);
            self.message = Some(message);
        } else {
            self.message = None;
        }
        self.monitor_audio(cx);
        self.input(cx);
    }

    pub(crate) fn poll_audio_events(&mut self) -> bool {
        let Some(viewport) = self.viewport.as_mut().or(self.export.parked.as_mut()) else {
            return false;
        };
        let event = if let Some(stop_show) = viewport.audio.poll_output_failure() {
            Some(AudioEvent {
                stop_show,
                message: "La sortie audio a été déconnectée.",
            })
        } else {
            viewport.audio.input_ended().map(|message| AudioEvent {
                stop_show: true,
                message,
            })
        };
        if self.export.job.is_some() {
            if let Some(mut event) = event {
                if event.stop_show {
                    viewport.audio.stop_input();
                    self.show_controls.request = Request::Idle;
                    self.show_controls.deferred_vj = None;
                }
                // Release failed streams now. Playback cleanup needs the live
                // core back from the worker before it can restore the wind.
                if let Some(previous) = &self.show_controls.export_audio_event {
                    event.stop_show |= previous.stop_show;
                }
                self.show_controls.export_audio_event = Some(event);
            }
            return false;
        }
        let deferred = self.show_controls.export_audio_event.take();
        let Some(mut event) = event.or(deferred) else {
            return false;
        };
        event.stop_show |= deferred.is_some_and(|event| event.stop_show);
        if event.stop_show {
            self.stop_show(false);
        }
        self.message = Some(event.message.into());
        true
    }

    pub(crate) fn restore_show_after_export(&mut self, window: &Window, cx: &mut Context<Self>) {
        let export_message = self.message.take();
        self.poll_audio_events();
        if let Some((ticket, source)) = self.show_controls.deferred_vj.take() {
            let message = self.message.take();
            self.complete_vj(ticket, source, window, cx);
            self.message = self.message.take().or(message);
        }
        self.message = match (export_message, self.message.take()) {
            (Some(export), Some(audio)) => Some(format!("{export} · {audio}")),
            (export, audio) => export.or(audio),
        };
        self.monitor_audio(cx);
    }

    fn audio_needs_monitoring(&self) -> bool {
        self.viewport
            .as_ref()
            .or(self.export.parked.as_ref())
            .is_some_and(|view| view.audio.needs_monitoring())
    }

    pub(crate) fn monitor_audio(&mut self, cx: &Context<Self>) {
        if self.show_controls.monitoring_audio || !self.audio_needs_monitoring() {
            return;
        }
        self.show_controls.monitoring_audio = true;
        // An occluded window stops drawing. Device cleanup must continue there.
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor()
                    .timer(std::time::Duration::from_millis(100))
                    .await;
                let active = this.update(cx, |shell, cx| {
                    let lost = shell
                        .viewport
                        .as_ref()
                        .or(shell.export.parked.as_ref())
                        .is_some_and(|view| view.lost.load(Ordering::Acquire) != 0);
                    if lost {
                        shell.stop_for_device_loss();
                        cx.notify();
                    } else if shell.poll_audio_events() {
                        cx.notify();
                    }
                    let active = shell.audio_needs_monitoring();
                    shell.show_controls.monitoring_audio = active;
                    active
                });
                if !matches!(active, Ok(true)) {
                    break;
                }
            }
        })
        .detach();
    }

    pub(crate) fn set_sound(&mut self, volume: Option<i16>, cx: &Context<Self>) {
        if !self.show_available() {
            return;
        }
        if let Some(view) = &mut self.viewport {
            if let Some(delta) = volume {
                if let Err(message) = view.audio.volume_by(delta) {
                    self.message = Some(message);
                }
            } else {
                self.message = view.audio.toggle().err();
            }
        }
        self.monitor_audio(cx);
    }

    pub(crate) fn show_panel(&self, cx: &Context<Self>) -> impl IntoElement {
        let view = self.viewport.as_ref();
        let available = self.show_available();
        let choosing = self.show_controls.request == Request::Choose;
        let input = view.and_then(|view| view.audio.input_name());
        let starting = match self.show_controls.request {
            Request::Starting(_, label) => Some(label),
            _ => None,
        };
        let cue = view
            .and_then(|view| view.playback.as_ref())
            .and_then(|(playback, _)| playback.cue());
        let paused = view.is_some_and(|view| view.paused);
        let enabled = view.is_some_and(|view| view.audio.enabled());
        let volume = view.map_or(30, |view| view.audio.volume());
        let shortcuts = self.studio.document().value()["shortcutsEnabled"] != false;
        let toggled = |set| if set { Toggled::True } else { Toggled::False };
        let status = starting.or(input).or(cue).map(|name| {
            if paused && starting.is_none() {
                format!("En pause · {name}")
            } else {
                name.to_owned()
            }
        });
        div()
            .id("show-audio")
            .role(Role::Group)
            .aria_label("Spectacle et audio")
            .flex()
            .flex_col()
            .gap_1()
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_1()
                    .child(
                        self.setting_button(
                            "spectacle",
                            if cue.is_some() {
                                "Arrêter le spectacle"
                            } else {
                                "Spectacle"
                            },
                            (available && Playback::supports_score(self.studio.document()))
                                .then_some(Action::Spectacle),
                            cx,
                        )
                        .aria_toggled(toggled(cue.is_some()))
                        .when(shortcuts, |button| button.aria_keyshortcuts("K")),
                    )
                    .child(
                        self.setting_button(
                            "pyro-vj",
                            if input.is_some() || starting.is_some() {
                                "Arrêter Pyro-VJ"
                            } else {
                                "Pyro-VJ"
                            },
                            available.then_some(Action::PyroVj),
                            cx,
                        )
                        .aria_expanded(choosing)
                        .aria_toggled(toggled(input.is_some() || starting.is_some()))
                        .when(shortcuts, |button| button.aria_keyshortcuts("J")),
                    )
                    .child(
                        self.setting_button(
                            "fire-sound",
                            if enabled { "Son actif" } else { "Son coupé" },
                            available.then_some(Action::Sound(None)),
                            cx,
                        )
                        .aria_label(if enabled {
                            "Couper le son du feu"
                        } else {
                            "Activer le son du feu"
                        })
                        .aria_toggled(toggled(enabled))
                        .when(shortcuts, |button| button.aria_keyshortcuts("U")),
                    )
                    .child(
                        self.setting_button(
                            "volume-down",
                            "−",
                            available.then_some(Action::Sound(Some(-5))),
                            cx,
                        )
                        .aria_label(format!("Baisser le volume du feu, {volume} %"))
                        .when(shortcuts, |button| button.aria_keyshortcuts("-")),
                    )
                    .child(div().self_center().child(format!("{volume} %")))
                    .child(
                        self.setting_button(
                            "volume-up",
                            "+",
                            available.then_some(Action::Sound(Some(5))),
                            cx,
                        )
                        .debug_selector(|| "volume-up".to_owned())
                        .aria_label(format!("Monter le volume du feu, {volume} %"))
                        .when(shortcuts, |button| button.aria_keyshortcuts("=")),
                    ),
            )
            .when(choosing, |panel| {
                panel.child(
                    div()
                        .id("vj-sources")
                        .flex()
                        .gap_1()
                        .role(Role::Group)
                        .aria_label("Source audio de Pyro-VJ")
                        .child(self.setting_button(
                            "vj-mic",
                            "Micro",
                            Some(Action::PickVj(true)),
                            cx,
                        ))
                        .child(self.setting_button(
                            "vj-file",
                            "Piste locale…",
                            Some(Action::PickVj(false)),
                            cx,
                        )),
                )
            })
            .when_some(status, |panel, message| {
                panel.child(
                    div()
                        .id("show-status")
                        .role(Role::Status)
                        .text_color(rgb(0xffc077))
                        .child(message),
                )
            })
    }
}

fn announce_audio_error(window: &Window, message: &str) {
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{
        NSAccessibilityAnnouncementKey, NSAccessibilityAnnouncementRequestedNotification,
        NSAccessibilityPostNotificationWithUserInfo, NSAccessibilityPriorityKey,
        NSAccessibilityPriorityLevel, NSView,
    };
    use objc2_foundation::{NSDictionary, NSNumber, NSString};
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};

    let Ok(handle) = HasWindowHandle::window_handle(window) else {
        return;
    };
    let RawWindowHandle::AppKit(handle) = handle.as_raw() else {
        return;
    };
    // SAFETY: GPUI supplies its live AppKit view on the main thread.
    let view = unsafe { &*handle.ns_view.as_ptr().cast::<NSView>() };
    let Some(window) = view.window() else { return };
    let text = NSString::from_str(message);
    let priority = NSNumber::new_isize(NSAccessibilityPriorityLevel::High.0);
    // SAFETY: the source is the live NSWindow and both values match the AppKit keys.
    unsafe {
        let info = NSDictionary::<NSString, AnyObject>::from_slices(
            &[NSAccessibilityAnnouncementKey, NSAccessibilityPriorityKey],
            &[&text, &priority],
        );
        NSAccessibilityPostNotificationWithUserInfo(
            &window,
            NSAccessibilityAnnouncementRequestedNotification,
            Some(&info),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::{Request, ShowControls};
    use std::{cell::Cell, rc::Rc};

    struct LateSource(Rc<Cell<usize>>);

    impl Drop for LateSource {
        fn drop(&mut self) {
            self.0.set(self.0.get() + 1);
        }
    }

    #[test]
    fn cancelled_source_cannot_replace_the_new_request() {
        let mut controls = ShowControls::default();
        let dropped = Rc::new(Cell::new(0));
        let cancelled = controls.start("Micro");
        controls.request = Request::Idle;
        let current = controls.start("Piste");
        assert!(
            controls
                .complete(cancelled, LateSource(dropped.clone()))
                .is_none()
        );
        assert_eq!(dropped.get(), 1);
        assert!(controls.accepts(current));
        let active = controls
            .complete(current, LateSource(dropped.clone()))
            .unwrap();
        assert_eq!(dropped.get(), 1);
        assert!(!controls.accepts(current));
        drop(active);
        assert_eq!(dropped.get(), 2);
    }
}
