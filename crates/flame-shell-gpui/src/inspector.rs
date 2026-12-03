use crate::{Shell, controls::PROFILES};
use gpui::{
    InteractiveElement, IntoElement, ParentElement, Role, StatefulInteractiveElement, Styled, div,
    px, rgb,
};

pub(crate) fn render(shell: &Shell) -> impl IntoElement {
    let studio = &shell.studio;
    let profile = PROFILES
        .iter()
        .find(|(id, _)| *id == studio.profile)
        .map_or(studio.profile, |(_, label)| label);
    let preset = studio.document().preset();
    let recipe = flame_core::recipe::native_catalogue()
        .iter()
        .find(|entry| entry.id == preset)
        .map_or(preset, |entry| &entry.label);
    let mut items = vec![format!("Recette · {recipe}")];
    if matches!(studio.selected(), crate::session::Selection::Decor(_)) {
        items.push(format!("Décor · {}", studio.selected().label()));
    }
    items.push(format!("Profil · {profile}"));
    let tier = studio.document().tier();
    if let Some(viewport) = &shell.viewport {
        if let Some(volume) = viewport.core.volumetric() {
            let [x, y, z] = volume.grid.dims;
            items.push(format!("Grille · {tier:?} · {x} × {y} × {z}"));
            items.push(format!("Pas spatial · {:.5} m", volume.grid.cell_size));
        } else {
            items.push(format!("Grille · {tier:?} au retour en volume"));
            items.push("Pas spatial · sans grille volumique".into());
        }
        items.push(format!(
            "Pas simulé · {} · 1/60 s",
            viewport.core.simulation_step()
        ));
        if viewport.clock.speed() > 1. {
            items.push(format!(
                "Gouverneur · {} pas/image au maximum",
                viewport.clock.budget()
            ));
        } else {
            items.push("Gouverneur · inactif, profil fixe".into());
        }
        if viewport.clock.speed() != 1. {
            if let Some(rate) = viewport.clock.achieved {
                items.push(format!("Vitesse atteinte · {rate:.2}×"));
                if viewport.clock.speed() > 1. && rate < 0.9 * viewport.clock.speed() {
                    items.push("Pour accélérer, choisissez un profil plus léger.".into());
                }
            }
            items.push("Audio en silence à cette vitesse".into());
        }
        if viewport.lost.load(std::sync::atomic::Ordering::Relaxed) != 0 {
            items.push("GPU perdu".into());
        }
    } else {
        items.push(format!("Grille · {tier:?}"));
        items.push("Pas · aperçu indisponible".into());
        items.push("Gouverneur · aperçu indisponible".into());
    }
    div()
        .id("inspecteur")
        .role(Role::Group)
        .aria_label("Inspecteur de scène")
        .flex()
        .flex_col()
        .gap_1()
        .text_size(px(12.))
        .text_color(rgb(0xc8c8d0))
        .child(div().text_color(rgb(0xf0eeeb)).child("Inspecteur"))
        .children(
            items
                .into_iter()
                .enumerate()
                .map(|(index, line)| div().id(("inspection", index)).child(line)),
        )
}
