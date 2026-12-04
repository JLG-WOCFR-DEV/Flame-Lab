use super::{DEVICE_LOST, Job, Kind, Options, Pending, Progress};
use std::sync::{Arc, atomic::Ordering};

use crate::{Shell, controls::Action};
use gpui::{
    Context, Div, KeyDownEvent, PathPromptOptions, Role, Stateful, Window, div, prelude::*, px, rgb,
};

#[derive(Default)]
pub(crate) struct Panel {
    pub job: Option<Job>,
    pub(crate) parked: Option<crate::native::NativeViewport>,
    options: Options,
    panel: Option<Kind>,
}
pub(crate) const BUTTONS: [&str; 11] = [
    "photo",
    "clip",
    "sheet",
    "sheet-time",
    "sheet-count",
    "sheet-loop",
    "sheet-fit",
    "clip-start",
    "sheet-start",
    "sheet-close",
    "export-cancel",
];
#[derive(Clone, Copy)]
pub(crate) enum Control {
    Start(Kind),
    Panel(Kind),
    Count,
    Time,
    Fit,
    Loop,
    Cancel,
    Close,
}
impl Shell {
    pub(crate) fn export_buttons(&self, cx: &Context<Self>) -> Div {
        let button = |id, label: String, action: Control| {
            self.setting_button(id, label, Some(Action::Export(action)), cx)
        };
        let mut row = div()
            .flex()
            .flex_wrap()
            .gap_1()
            .child(
                button("photo", "Photo".into(), Control::Start(Kind::Photo))
                    .aria_keyshortcuts("Meta+Shift+P"),
            )
            .child(
                button(
                    "clip",
                    format!("Clip · {} s", self.export.options.seconds),
                    Control::Panel(Kind::Clip),
                )
                .aria_keyshortcuts("Meta+Shift+E")
                .aria_expanded(self.export.panel == Some(Kind::Clip)),
            )
            .child(
                button("sheet", "Planche".into(), Control::Panel(Kind::Sheet))
                    .aria_keyshortcuts("Meta+Shift+G")
                    .aria_expanded(self.export.panel == Some(Kind::Sheet)),
            );
        if let Some(kind) = self.export.panel {
            let time = button(
                "sheet-time",
                format!("Durée · {} s", self.export.options.seconds),
                Control::Time,
            );
            row = row.child(time);
            if kind == Kind::Clip {
                return row
                    .child(button(
                        "clip-start",
                        "Créer le clip".into(),
                        Control::Start(kind),
                    ))
                    .child(button("sheet-close", "Fermer".into(), Control::Close));
            }

            let o = self.export.options;
            row = row
                .child(button(
                    "sheet-count",
                    format!("{} images", o.count),
                    Control::Count,
                ))
                .child(button(
                    "sheet-loop",
                    if o.looping {
                        "Boucle activée"
                    } else {
                        "Boucle désactivée"
                    }
                    .into(),
                    Control::Loop,
                ));
            if self.studio.document().preset() != "couloir" {
                row = row.child(button(
                    "sheet-fit",
                    if o.fit { "Feu entier" } else { "Vue actuelle" }.into(),
                    Control::Fit,
                ));
            }
            let seconds = (o.count * o.steps()) as f64 / 60.;
            row = row
                .child(format!("Lecture · {:.2} s", seconds).replace('.', ","))
                .child(button(
                    "sheet-start",
                    "Créer la planche".into(),
                    Control::Start(Kind::Sheet),
                ))
                .child(button("sheet-close", "Fermer".into(), Control::Close));
        }
        row
    }
    pub(crate) fn export_progress(&self, cx: &Context<Self>) -> Stateful<Div> {
        let job = self.export.job.as_ref().unwrap();
        let done = job.progress.done.load(Ordering::Acquire);
        let label = if job.progress.device_lost() {
            DEVICE_LOST.into()
        } else if job.progress.cancelled() {
            "Annulation…".into()
        } else {
            format!("Export · {done} / {}", job.total)
        };
        div()
            .id("shell")
            .size_full()
            .capture_key_down(cx.listener(Self::key))
            .child(
                div()
                    .absolute()
                    .top(px(12.))
                    .left(px(12.))
                    .p_2()
                    .bg(rgb(0x202127))
                    .text_color(rgb(0xf0eeeb))
                    .child(div().id("export-status").role(Role::Status).child(label))
                    .child(
                        self.setting_button(
                            "export-cancel",
                            "Annuler l’export",
                            Some(Action::Export(Control::Cancel)),
                            cx,
                        )
                        .aria_keyshortcuts("Escape"),
                    ),
            )
    }
    pub(crate) fn export_key(
        &mut self,
        e: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        let key = e.keystroke.key.as_str();
        if self.export.job.is_some() {
            if matches!(key, "escape" | "enter" | "space") {
                self.export_control(Control::Cancel, window, cx);
            }
            return true;
        }
        let m = e.keystroke.modifiers;
        if m.platform && m.shift && !m.control && !m.alt {
            match key {
                "p" if !e.is_held => self.export_control(Control::Start(Kind::Photo), window, cx),
                "e" | "g" if !e.is_held => {
                    self.export.panel = Some(if key == "e" { Kind::Clip } else { Kind::Sheet });
                    self.reveal_export_options(window, cx);
                }
                "p" | "e" | "g" => {}
                _ => return false,
            }
            return true;
        }
        if key == "escape" && self.export.panel.is_some() {
            self.export_control(Control::Close, window, cx);
            return true;
        }
        false
    }
    pub(crate) fn export_control(
        &mut self,
        control: Control,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let o = &mut self.export.options;
        match control {
            Control::Count => {
                o.count = match o.count {
                    16 => 36,
                    36 => 64,
                    _ => 16,
                }
            }
            Control::Time => {
                o.seconds = match o.seconds {
                    1 => 2,
                    2 => 4,
                    _ => 1,
                }
            }
            Control::Fit => o.fit = !o.fit,
            Control::Loop => o.looping = !o.looping,
            Control::Panel(kind) => {
                self.export.panel = (self.export.panel != Some(kind)).then_some(kind)
            }
            Control::Close => self.export.panel = None,
            Control::Cancel => {
                if let Some(j) = &self.export.job {
                    j.progress.cancel();
                }
            }
            Control::Start(kind) => {
                if self.export.job.is_some() {
                    return;
                }
                let Some(v) = self.viewport.as_ref() else {
                    self.message = Some("Aperçu indisponible.".into());
                    cx.notify();
                    return;
                };
                if v.lost.load(Ordering::Acquire) != 0 {
                    self.stop_for_device_loss();
                    cx.notify();
                    return;
                }
                if kind == Kind::Sheet && v.core.is_basic() {
                    self.message = Some("La planche HDR requiert un profil volumique.".into());
                    cx.notify();
                    return;
                }
                self.export_to(kind, window, cx);
            }
        }
        cx.notify();
    }
    pub(crate) fn finish_export(
        &mut self,
        result: Result<Pending, String>,
        progress: &Progress,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        self.viewport = self.export.parked.take();
        if let Some(viewport) = &self.viewport {
            // Dispatch loss callbacks before the last check in Pending::publish.
            let _ = viewport.core.device.poll(wgpu::PollType::Poll);
        }
        let result = result.and_then(|pending| pending.publish(progress));
        self.export.job = None;
        if progress.device_lost() {
            self.stop_for_device_loss();
            return;
        }
        self.message = Some(match result {
            Ok(path) => format!("Export enregistré · {}", path.display()),
            Err(e) => e,
        });
        self.restore_show_after_export(window, cx);
        if let Some(viewport) = &mut self.viewport {
            viewport.resume_after_export();
        }
    }

    fn export_to(&mut self, kind: Kind, window: &mut Window, cx: &mut Context<Self>) {
        // The progress view does not receive scene key-up or pointer-up.
        // Release input before freezing the viewport and cloning its playhead.
        self.release_window_input(true, cx);
        let Some(mut viewport) = self.viewport.take() else {
            return;
        };
        let request = viewport.begin_export(kind, self.export.options, &self.studio);
        let progress = Arc::new(Progress::for_device(viewport.lost.clone()));
        self.export.job = Some(Job {
            total: request.total(),
            progress: progress.clone(),
        });
        self.imports.begin();
        let focus = window.focused(cx);
        self.settings_view.focus("export-cancel").focus(window, cx);
        let core = viewport.core.0.clone();
        self.export.parked = Some(viewport);
        let picker = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: Some("Choisir le dossier d’export".into()),
        });
        cx.spawn_in(window, async move |this, cx| {
            let destination = match picker.await {
                Ok(Ok(Some(mut paths))) if paths.len() == 1 => Ok(paths.remove(0)),
                Ok(Err(e)) => Err(e.to_string()),
                Err(e) => Err(e.to_string()),
                _ => Err("Export annulé.".into()),
            };
            let worker_progress = progress.clone();
            let result = cx
                .background_executor()
                .spawn(async move {
                    let folder = destination?;
                    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        request.run(&core, &folder, &worker_progress)
                    }))
                    .map_err(|_| "Le moteur a interrompu l’export.".to_string())?
                })
                .await;
            let _ = this.update_in(cx, |shell, window, cx| {
                shell.finish_export(result, &progress, window, cx);
                if let Some(focus) = focus {
                    focus.focus(window, cx);
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }
}
