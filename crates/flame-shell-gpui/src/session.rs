//! Settings slots, document transactions and dispatch to the native command layer.
use crate::{
    controls::{self, LIMIT, Slider},
    history::{Direction, Gesture, Gestures, History},
    input::{Metal, Piece, Tool},
    wind::{self, Wind},
};
use flame_core::{
    document::SceneDocument,
    grid::Tier,
    recipe::{self, DocumentRecipe},
    render::CameraPose,
    scene::studio_decors,
    session::Command,
};
use serde_json::Value;
use std::{collections::BTreeMap, path::PathBuf};

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Selection {
    Recipe(String),
    Decor(String),
}
impl Selection {
    fn for_document(document: &SceneDocument) -> Self {
        document.moved_decor().map_or_else(
            || Self::Recipe(document.preset().into()),
            |decor| Self::Decor(decor.id.clone()),
        )
    }

    pub fn label(&self) -> &str {
        match self {
            Self::Recipe(id) => recipe::native_catalogue()
                .iter()
                .find(|entry| entry.id == *id)
                .map_or(id.as_str(), |entry| &entry.label),
            Self::Decor(id) => studio_decors()
                .iter()
                .find(|entry| entry.id == *id)
                .map_or(id.as_str(), |entry| &entry.label),
        }
    }

    fn default_document(&self, tier: Tier) -> Result<SceneDocument, String> {
        match self {
            Self::Recipe(id) => controls::default_document(id, tier, None),
            Self::Decor(id) => {
                let decor = studio_decors()
                    .iter()
                    .find(|decor| decor.id == *id)
                    .ok_or_else(|| format!("Décor inconnu : {id}"))?;
                controls::default_document(&decor.preset, tier, Some(&decor.camera))
            }
        }
    }
}

#[derive(Clone)]
pub(crate) enum Edit {
    Slider(Slider, i16),
    Wind(wind::Change),
    ToolRadius(&'static str, f64),
    Tool(Tool),
    Metal(Metal),
    Grid(Tier),
    Profile(&'static str),
    Select(Selection),
    History(Direction),
}

pub(crate) fn profile_for_document<'a>(document: &SceneDocument, profile: &'a str) -> &'a str {
    let value = document.value();
    if profile == "basic" && (value.get("emitters").is_some() || value.get("obstacles").is_some()) {
        "balanced"
    } else {
        profile
    }
}

pub(crate) fn settings_commands(
    before: &SceneDocument,
    after: &SceneDocument,
) -> Result<Vec<Command>, String> {
    // Validate the combined C78 edit before either group reaches the core.
    DocumentRecipe::validate_settings(after)?;
    let (mut simulation, render) = controls::delta(before, after);
    let wind_changed = ["gust", "windOrientation"]
        .into_iter()
        .any(|key| before.value().get(key) != after.value().get(key))
        || before.value()["flow"].get("wind") != after.value()["flow"].get("wind");
    if let Some(fields) = simulation.get_mut("flow").and_then(Value::as_object_mut) {
        fields.remove("wind");
        if fields.is_empty() {
            simulation.remove("flow");
        }
    }
    let mut commands = Vec::new();
    if !simulation.is_empty() {
        commands.push(Command::Simulation {
            patch: Value::Object(simulation),
        });
    }
    if !render.is_empty() {
        commands.push(Command::Render {
            patch: Value::Object(render),
        });
    }
    if wind_changed {
        commands.push(Command::Wind {
            document: after.value().clone(),
        });
    }
    Ok(commands)
}

struct Slot {
    document: SceneDocument,
    path: Option<PathBuf>,
    history: History,
    wind: Wind,
}
impl Slot {
    fn new(document: SceneDocument, path: Option<PathBuf>) -> Self {
        Self {
            wind: Wind::read(&document, None),
            document,
            path,
            history: History::default(),
        }
    }
}

pub(crate) struct Studio {
    selected: Selection,
    slots: BTreeMap<Selection, Slot>,
    pub profile: &'static str,
    pub gestures: Gestures,
    positions: [Option<i16>; 5],
}

impl Studio {
    pub fn new(document: SceneDocument) -> Self {
        let selected = Selection::for_document(&document);
        let positions = Slider::ALL.map(|slider| slider.position(&document));
        let slots = BTreeMap::from([(selected.clone(), Slot::new(document, None))]);
        Self {
            selected,
            slots,
            profile: "balanced",
            gestures: Gestures::default(),
            positions,
        }
    }

    fn current(&self) -> &Slot {
        &self.slots[&self.selected]
    }

    pub fn selected(&self) -> &Selection {
        &self.selected
    }

    pub fn document(&self) -> &SceneDocument {
        &self.current().document
    }

    pub fn wind(&self) -> Wind {
        self.current().wind
    }

    pub fn save_piece(&mut self, piece: Piece) -> Result<(), String> {
        let slot = self
            .slots
            .get_mut(&self.selected)
            .expect("emplacement actif");
        let mut doc = slot.document.value().clone();
        doc["paddleSettings"] = piece.settings();
        slot.document =
            flame_core::document::parse(&doc.to_string()).map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn path(&self) -> Option<&PathBuf> {
        self.current().path.as_ref()
    }

    pub fn store(&mut self, document: SceneDocument, path: PathBuf) {
        let slot = self
            .slots
            .get_mut(&self.selected)
            .expect("emplacement actif");
        slot.document = document;
        slot.path = Some(path);
    }

    pub fn admit(&mut self, document: SceneDocument, path: Option<PathBuf>) {
        self.selected = Selection::for_document(&document);
        self.positions = Slider::ALL.map(|slider| slider.position(&document));
        self.slots
            .insert(self.selected.clone(), Slot::new(document, path));
        self.gestures.seal();
    }

    pub fn position(&self, slider: Slider) -> Option<i16> {
        self.positions[slider as usize]
    }

    pub fn history_label(&self, direction: Direction) -> Option<&'static str> {
        self.current().history.label(direction)
    }

    pub fn camera(&mut self, pose: &CameraPose) -> Result<(), String> {
        let slot = self
            .slots
            .get_mut(&self.selected)
            .expect("emplacement actif");
        let current: CameraPose = serde_json::from_value(slot.document.value()["camera"].clone())
            .map_err(|error| error.to_string())?;
        if current == *pose {
            return Ok(());
        }
        let next = slot
            .document
            .with_view(slot.document.tier(), pose)
            .map_err(|error| error.to_string())?;
        if next != slot.document {
            self.gestures.seal();
            slot.history.record("Caméra", None, &slot.document, &next);
            slot.document = next;
        }
        Ok(())
    }

    pub fn apply(
        &mut self,
        edit: Edit,
        gesture: Option<Gesture>,
        apply: impl FnOnce(&[Command]) -> Result<(), String>,
    ) -> Result<Option<String>, String> {
        if gesture.is_none() {
            self.gestures.seal();
        }
        let profile = self.profile;
        match edit {
            Edit::Tool(tool) => {
                if !tool.available(self.document())
                    || tool == Tool::selected(self.document())
                        && !(tool == Tool::Orbit
                            && self.document().value()["selectedTool"] == "palette")
                {
                    return Ok(None);
                }
                let slot = self
                    .slots
                    .get_mut(&self.selected)
                    .expect("emplacement actif");
                let mut next = slot.document.value().clone();
                let mut commands = Vec::new();
                let piece = Piece::equipped(&slot.document, profile);
                next["selectedTool"] = serde_json::json!(tool.id());
                next.as_object_mut().unwrap().remove("paddleEquipped");
                if piece.is_some() {
                    match tool {
                        Tool::Orbit if slot.document.value()["paddleEquipped"] == true => {
                            next["selectedTool"] = serde_json::json!("palette");
                        }
                        Tool::Water | Tool::Bellows => {
                            next["paddleEquipped"] = serde_json::json!(true)
                        }
                        _ => commands.push(Command::RemovePaddle),
                    }
                }
                let document = flame_core::document::parse(&next.to_string())
                    .map_err(|error| error.to_string())?;
                apply(&commands)?;
                slot.document = document;
                return Ok(None);
            }
            Edit::Metal(metal) => {
                let slot = self
                    .slots
                    .get_mut(&self.selected)
                    .expect("emplacement actif");
                if !Metal::available(&slot.document, profile) {
                    return Ok(None);
                }
                let previous = Piece::equipped(&slot.document, profile);
                let mut next = slot.document.value().clone();
                let tool = Tool::selected(&slot.document);
                next.as_object_mut().unwrap().remove("paddleEquipped");
                let command = if previous.is_some_and(|piece| piece.metal == metal) {
                    next["selectedTool"] = serde_json::json!(tool.id());
                    Command::RemovePaddle
                } else {
                    let piece = Piece {
                        metal,
                        ..Piece::saved(&slot.document)
                    };
                    next["selectedTool"] = serde_json::json!("palette");
                    next["paddleSettings"] = piece.settings();
                    piece.place()
                };
                let document = flame_core::document::parse(&next.to_string())
                    .map_err(|error| error.to_string())?;
                apply(&[command])?;
                slot.document = document;
                return Ok(None);
            }
            Edit::Profile(id) => {
                let effective = profile_for_document(self.document(), id);
                let fallback = (effective != id)
                    .then(|| "Les positions de cette scène requièrent un profil volumique.".into());
                let id = effective;
                if profile != id {
                    let command =
                        if profile == "basic" && Piece::equipped(self.document(), id).is_some() {
                            Command::RecipeDocument {
                                document: self.document().value().clone(),
                                profile: id.into(),
                            }
                        } else {
                            Command::Profile { id: id.into() }
                        };
                    apply(&[command])?;
                    self.profile = id;
                }
                return Ok(fallback);
            }
            Edit::Select(selection) => {
                if selection == self.selected {
                    return Ok(None);
                }
                let fallback;
                let document = if let Some(slot) = self.slots.get(&selection) {
                    &slot.document
                } else {
                    fallback = selection.default_document(self.document().tier())?;
                    &fallback
                };
                let wire = document.value().clone();
                let profile = profile_for_document(document, profile);
                let command = match &selection {
                    Selection::Recipe(_) => Command::RecipeDocument {
                        document: wire,
                        profile: profile.into(),
                    },
                    Selection::Decor(id) => Command::Decor {
                        id: id.clone(),
                        document: wire,
                        profile: profile.into(),
                    },
                };
                apply(&[command])?;
                self.positions = Slider::ALL.map(|slider| slider.position(document));
                if !self.slots.contains_key(&selection) {
                    self.slots
                        .insert(selection.clone(), Slot::new(document.clone(), None));
                }
                self.selected = selection;
                self.profile = profile;
                return Ok(None);
            }
            _ => {}
        }

        let slot = self
            .slots
            .get_mut(&self.selected)
            .expect("emplacement actif");
        let mut wind_draft = Some(slot.wind);
        let (target, label, direction) = match edit {
            Edit::Slider(slider, position) => {
                let position = position.clamp(-LIMIT, LIMIT);
                if self.positions[slider as usize] == Some(position) {
                    return Ok(None);
                }
                (
                    controls::edit_slider(&slot.document, slider, position)?,
                    slider.label(),
                    None,
                )
            }
            Edit::Wind(change) => {
                let (document, wind) = slot.wind.change(change, &slot.document)?;
                wind_draft = Some(wind);
                (document, "Vent", None)
            }
            Edit::ToolRadius(id, radius) => {
                let mut next = slot.document.value().clone();
                next["toolRadii"][id] = serde_json::json!(radius);
                let document = flame_core::document::parse(&next.to_string())
                    .map_err(|error| error.to_string())?;
                (document, "Rayon d’action", None)
            }
            Edit::Grid(tier) => {
                if tier == slot.document.tier() {
                    return Ok(None);
                }
                let camera = serde_json::from_value(slot.document.value()["camera"].clone())
                    .map_err(|error| error.to_string())?;
                (
                    slot.document
                        .with_view(tier, &camera)
                        .map_err(|error| error.to_string())?,
                    "Grille",
                    None,
                )
            }
            Edit::History(direction) => {
                let Some(label) = slot.history.label(direction) else {
                    return Ok(None);
                };
                let Some(target) = slot.history.prepare(direction, &slot.document)? else {
                    return Ok(None);
                };
                wind_draft = None;
                (target, label, Some(direction))
            }
            Edit::Select(_) | Edit::Profile(_) | Edit::Tool(_) | Edit::Metal(_) => {
                unreachable!("commandes traitées")
            }
        };
        let commands = if target.tier() != slot.document.tier() {
            vec![Command::Grid {
                document: target.value().clone(),
                profile: profile.into(),
            }]
        } else {
            let mut commands = settings_commands(&slot.document, &target)?;
            if target.value()["camera"] != slot.document.value()["camera"] {
                let pose = serde_json::from_value(target.value()["camera"].clone())
                    .map_err(|error| error.to_string())?;
                commands.push(Command::Camera { pose });
            }
            commands
        };
        apply(&commands)?;
        let message = if let Some(direction) = direction {
            slot.history.commit(direction);
            self.positions = Slider::ALL.map(|slider| slider.position(&target));
            Some(format!(
                "{} · {label}",
                if direction == Direction::Undo {
                    "Annulé"
                } else {
                    "Rétabli"
                }
            ))
        } else {
            slot.history.record(label, gesture, &slot.document, &target);
            if let Edit::Slider(slider, position) = edit {
                self.positions[slider as usize] = Some(position.clamp(-LIMIT, LIMIT));
            }
            if matches!(edit, Edit::Wind(_)) {
                self.positions[Slider::Wind as usize] = Slider::Wind.position(&target);
            }
            None
        };
        slot.wind = Wind::read(&target, wind_draft);
        slot.document = target;
        Ok(message)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::documents;
    use std::time::{Duration, Instant};

    fn studio() -> Studio {
        Studio::new(controls::default_document("bois", Tier::M, None).unwrap())
    }

    fn perform(studio: &mut Studio, edit: Edit) {
        studio.apply(edit, None, |_| Ok(())).unwrap();
    }

    #[test]
    fn basic_profile_cannot_hide_authored_positions() {
        let candle = controls::default_document("bougie", Tier::S, None).unwrap();
        let mut authored = candle.value().clone();
        authored["emitters"] = serde_json::json!({"meche": [0.034, 0.075, 0.018]});
        authored["obstacles"] = serde_json::json!({"solide-0": [0.035, 0.025, 0.]});
        let document = flame_core::document::parse(&authored.to_string()).unwrap();
        assert_eq!(profile_for_document(&document, "basic"), "balanced");
        assert_eq!(profile_for_document(&candle, "basic"), "basic");
        let mut studio = Studio::new(document.clone());
        studio
            .apply(Edit::Profile("basic"), None, |commands| {
                assert!(commands.is_empty(), "Basique perd les poses de la Bougie");
                Ok(())
            })
            .unwrap();
        assert_eq!(studio.profile, "balanced");
        perform(&mut studio, Edit::Profile("detailed"));
        studio
            .apply(Edit::Profile("basic"), None, |commands| {
                assert!(matches!(commands, [Command::Profile { id }] if id == "balanced"));
                Ok(())
            })
            .unwrap();
        assert_eq!(studio.profile, "balanced");

        perform(&mut studio, Edit::Select(Selection::Recipe("bois".into())));
        perform(&mut studio, Edit::Profile("basic"));
        assert_eq!(
            studio.profile, "basic",
            "Basique reste disponible sans pose"
        );
        studio
            .apply(
                Edit::Select(Selection::Recipe("bougie".into())),
                None,
                |commands| {
                    assert!(
                        matches!(commands, [Command::RecipeDocument { profile, document: wire }] if
                    profile == "balanced" && wire == document.value())
                    );
                    Ok(())
                },
            )
            .unwrap();
        assert_eq!(studio.profile, "balanced");
    }

    #[test]
    fn sliders_reuse_the_prepared_decor_mask() {
        let initial = controls::default_document("bois", Tier::S, None).unwrap();
        let mut authored = initial.value().clone();
        authored["obstacles"] = serde_json::json!({"decor-piece": [0.21, 0.17, -0.15]});
        let document = flame_core::document::parse(&authored.to_string()).unwrap();
        let count = flame_core::scene::StudioDecor::preparation_count;
        let before = count();
        DocumentRecipe::prepare(&document).unwrap();
        assert_eq!(count(), before + 1);

        let mut studio = Studio::new(document);
        let drag = studio.gestures.start();
        for position in [10, 30, 42] {
            studio
                .apply(
                    Edit::Slider(Slider::Smoke, position),
                    Some(drag),
                    |commands| {
                        assert!(
                            commands
                                .iter()
                                .any(|command| matches!(command, Command::Render { .. }))
                        );
                        Ok(())
                    },
                )
                .unwrap();
        }
        assert_eq!(count(), before + 1, "le curseur doit réutiliser le masque");
        studio
            .apply(Edit::Grid(Tier::M), None, |commands| {
                let [Command::Grid { document, .. }] = commands else {
                    panic!("commande de grille attendue")
                };
                let document = flame_core::document::parse(&document.to_string()).unwrap();
                DocumentRecipe::prepare(&document)?;
                Ok(())
            })
            .unwrap();
        assert_eq!(
            count(),
            before + 2,
            "la nouvelle grille doit préparer son masque"
        );
    }

    #[test]
    fn history_slots_keep_one_drag_and_restore_absent_overrides() {
        let mut studio = studio();
        let initial = studio.document().clone();
        let drag = studio.gestures.start();
        for position in [10, 30, 42] {
            studio
                .apply(
                    Edit::Slider(Slider::Size, position),
                    Some(drag),
                    |commands| {
                        assert!(matches!(commands, [Command::Simulation { .. }]));
                        Ok(())
                    },
                )
                .unwrap();
        }
        let edited = studio.document().clone();
        let decor = &studio_decors()[0];
        perform(
            &mut studio,
            Edit::Select(Selection::Decor(decor.id.clone())),
        );
        assert_eq!(studio.history_label(Direction::Undo), None);
        perform(&mut studio, Edit::Slider(Slider::Smoke, -50));
        perform(&mut studio, Edit::Select(Selection::Recipe("bois".into())));
        assert_eq!(studio.document(), &edited);
        assert_eq!(studio.history_label(Direction::Undo), Some("Taille"));
        studio
            .apply(Edit::History(Direction::Undo), None, |commands| {
                let [Command::Simulation { patch }] = commands else {
                    panic!("commande de retour attendue")
                };
                let base = Slider::Size.patch("bois", 0);
                assert_eq!(patch, &base);
                Ok(())
            })
            .unwrap();
        assert_eq!(studio.document(), &initial);
        assert_eq!(studio.history_label(Direction::Undo), None);
        perform(&mut studio, Edit::History(Direction::Redo));
        assert_eq!(studio.document(), &edited);
        perform(
            &mut studio,
            Edit::Select(Selection::Decor(decor.id.clone())),
        );
        assert_eq!(studio.history_label(Direction::Undo), Some("Fumée"));
    }

    #[test]
    fn history_undoes_the_settled_orbit_before_the_setting() {
        let mut studio = studio();
        let home = studio.document().value()["camera"].clone();
        perform(&mut studio, Edit::Slider(Slider::Size, 25));
        let mut pose: flame_core::render::CameraPose =
            serde_json::from_value(home.clone()).unwrap();
        let expected = pose.clone();
        pose.position[0] += 0.25;
        studio.camera(&pose).unwrap();
        assert_eq!(studio.history_label(Direction::Undo), Some("Caméra"));
        studio
            .apply(Edit::History(Direction::Undo), None, |commands| {
                assert!(matches!(commands, [Command::Camera { pose }] if pose == &expected));
                Ok(())
            })
            .unwrap();
        assert_eq!(studio.position(Slider::Size), Some(25));
        assert_eq!(studio.document().value()["camera"], home);
        perform(&mut studio, Edit::History(Direction::Undo));
        assert_eq!(studio.position(Slider::Size), Some(0));
        perform(&mut studio, Edit::History(Direction::Redo));
        perform(&mut studio, Edit::History(Direction::Redo));
        assert_eq!(studio.position(Slider::Size), Some(25));
        let redone: CameraPose =
            serde_json::from_value(studio.document().value()["camera"].clone()).unwrap();
        assert_eq!(redone, pose);
    }

    #[test]
    fn history_refused_grid_keeps_step_and_undo_preserves_camera_and_profile() {
        let mut studio = studio();
        perform(&mut studio, Edit::Profile("ultra"));
        let mut pose: flame_core::render::CameraPose =
            serde_json::from_value(studio.document().value()["camera"].clone()).unwrap();
        pose.position[0] += 0.25;
        studio.camera(&pose).unwrap();
        perform(&mut studio, Edit::Grid(Tier::L));
        let saved = studio.document().clone();
        let result = studio.apply(Edit::History(Direction::Undo), None, |commands| {
            assert!(matches!(commands, [Command::Grid { profile, .. }] if profile == "ultra"));
            Err("Changement de grille indisponible avec palette active".into())
        });
        assert!(result.unwrap_err().contains("palette"));
        assert_eq!(studio.document(), &saved);
        assert_eq!(studio.history_label(Direction::Undo), Some("Grille"));
        assert_eq!(studio.history_label(Direction::Redo), None);
        perform(&mut studio, Edit::History(Direction::Undo));
        assert_eq!(studio.document().tier(), Tier::M);
        assert_eq!(studio.document().value()["camera"], saved.value()["camera"]);
        assert_eq!(studio.profile, "ultra");
        perform(&mut studio, Edit::History(Direction::Redo));
        assert_eq!(studio.document(), &saved);
    }

    #[test]
    fn history_keys_group_at_500ms_and_new_edit_drops_redo() {
        let mut studio = studio();
        let now = Instant::now();
        for (index, ms, key, held) in [
            (1, 0, "right", false),
            (2, 20, "right", false),
            (3, 700, "right", true),
            (4, 1200, "right", false),
            (3, 1201, "left", false),
        ] {
            let group = studio.gestures.key(
                Slider::Wind.label(),
                key,
                now + Duration::from_millis(ms),
                held,
            );
            studio
                .apply(Edit::Slider(Slider::Wind, index), Some(group), |_| Ok(()))
                .unwrap();
        }
        for position in [4, 3, 0] {
            perform(&mut studio, Edit::History(Direction::Undo));
            assert_eq!(studio.position(Slider::Wind), Some(position));
        }
        assert_eq!(studio.history_label(Direction::Undo), None);
        perform(&mut studio, Edit::Slider(Slider::Wind, -2));
        assert_eq!(studio.history_label(Direction::Redo), None);
    }

    #[test]
    fn history_caps_each_slot_at_one_hundred_steps() {
        let mut studio = studio();
        for position in 1..=100 {
            perform(&mut studio, Edit::Slider(Slider::Color, position));
        }
        perform(&mut studio, Edit::Slider(Slider::Color, -100));
        for _ in 0..100 {
            assert_eq!(studio.history_label(Direction::Undo), Some("Couleur"));
            perform(&mut studio, Edit::History(Direction::Undo));
        }
        assert_eq!(studio.history_label(Direction::Undo), None);
        assert_eq!(studio.position(Slider::Color), Some(1));
    }

    #[test]
    fn edited_v1_round_trips_with_c143_reader_and_writer() {
        let mut studio = studio();
        let mut source = controls::default_document("brasier", Tier::M, None)
            .unwrap()
            .value()
            .clone();
        source["toolRadii"] = serde_json::json!({"eau": 1.5});
        source["paddleEquipped"] = serde_json::json!(true);
        source["selectedTool"] = serde_json::json!("eau");
        source["flow"]["wind"] = serde_json::json!([0.23, 0.14, 0.04]);
        let source = flame_core::document::parse(&source.to_string()).unwrap();
        studio.admit(source, None);
        assert_eq!(studio.position(Slider::Wind), None);
        for (index, slider) in Slider::ALL.into_iter().enumerate() {
            perform(&mut studio, Edit::Slider(slider, index as i16 * 21 - 20));
        }
        perform(&mut studio, Edit::Grid(Tier::S));
        let path =
            std::env::temp_dir().join(format!("flame-c145-settings-{}.json", std::process::id()));
        documents::save(&path, studio.document()).unwrap();
        let reread = documents::load(&path);
        std::fs::remove_file(&path).unwrap();
        let reread = reread.unwrap();
        assert_eq!(reread.document, *studio.document());
        assert_eq!(reread.document.value()["paddleEquipped"], true);
        assert!(reread.preview.is_ok());
        for (index, slider) in Slider::ALL.into_iter().enumerate() {
            assert_eq!(
                slider.position(&reread.document),
                Some(index as i16 * 21 - 20)
            );
        }
        // The profile is read from the session and survives a file admission.
        perform(&mut studio, Edit::Profile("detailed"));
        studio.admit(reread.document, None);
        assert_eq!(studio.profile, "detailed");
    }

    #[test]
    fn wind_presets_keep_calm_orientation_and_restore_gusts() {
        use wind::{Change, Parameter, Preset};
        let mut studio = studio();
        perform(&mut studio, Edit::Wind(Change::Preset(Preset::Storm)));
        let group = studio.gestures.start();
        for change in [
            Change::Value(Parameter::Bearing, 111.),
            Change::Value(Parameter::Elevation, -18.),
        ] {
            studio
                .apply(Edit::Wind(change), Some(group), |commands| {
                    assert!(matches!(commands, [Command::Wind { .. }]));
                    Ok(())
                })
                .unwrap();
        }
        let storm = studio.document().clone();
        assert_eq!(storm.value()["gust"]["frequency"], 38);
        assert_eq!(storm.value()["gust"]["durationVariation"], 55);
        assert_eq!(storm.value()["gust"]["gapVariation"], 60);
        perform(&mut studio, Edit::Wind(Change::Preset(Preset::Calm)));
        let calm = studio.document().clone();
        assert_eq!(calm.value()["flow"]["wind"], serde_json::json!([0, 0, 0]));
        assert!(calm.value().get("gust").is_none());
        assert!(
            (calm.value()["windOrientation"]["bearing"].as_f64().unwrap() - 111.).abs() < 1e-10
        );
        assert!(
            (calm.value()["windOrientation"]["elevation"]
                .as_f64()
                .unwrap()
                + 18.)
                .abs()
                < 1e-10
        );
        perform(&mut studio, Edit::History(Direction::Undo));
        assert_eq!(studio.document(), &storm);
        perform(&mut studio, Edit::History(Direction::Redo));
        assert_eq!(studio.document(), &calm);
        perform(&mut studio, Edit::Wind(Change::Preset(Preset::Breeze)));
        assert!((studio.wind().value(Parameter::Bearing) - 111.).abs() < 1e-10);
        assert!((studio.wind().value(Parameter::Elevation) + 18.).abs() < 1e-10);
        assert!(studio.document().value().get("windOrientation").is_none());
    }

    #[test]
    fn palette_select_switch_and_drag_stay_out_of_history() {
        let mut studio = Studio::new(controls::default_document("brasier", Tier::S, None).unwrap());
        studio
            .apply(Edit::Metal(Metal::Paddle), None, |commands| {
                assert!(matches!(
                    commands,
                    [Command::PlacePaddle { bar: false, .. }]
                ));
                Ok(())
            })
            .unwrap();
        perform(&mut studio, Edit::Tool(Tool::Water));
        assert_eq!(studio.document().value()["paddleEquipped"], true);
        let piece = Piece::equipped(studio.document(), studio.profile).unwrap();
        studio
            .save_piece(Piece {
                target: [0., 0.6, 0.],
                ..piece
            })
            .unwrap();
        perform(&mut studio, Edit::Metal(Metal::Bar));
        assert_eq!(
            studio.document().value()["paddleSettings"]["shape"],
            "barre"
        );
        assert_eq!(
            studio.document().value()["paddleSettings"]["target"],
            serde_json::json!([0, 0.6, 0])
        );
        studio
            .apply(Edit::Tool(Tool::Explosion), None, |commands| {
                assert!(matches!(commands, [Command::RemovePaddle]));
                Ok(())
            })
            .unwrap();
        assert_eq!(studio.history_label(Direction::Undo), None);
    }
}
