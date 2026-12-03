//! C123 history. Only fields edited by a step are restored.
use flame_core::document::{SceneDocument, parse};
use serde_json::Value;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

const CAPACITY: usize = 100;
const KEY_GAP: Duration = Duration::from_millis(500);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Direction {
    Undo,
    Redo,
}
impl Direction {
    pub fn verb(self) -> &'static str {
        match self {
            Self::Undo => "Annuler",
            Self::Redo => "Rétablir",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Gesture(u64);

#[derive(Default)]
pub(crate) struct Gestures {
    next: u64,
    key: Option<(&'static str, String, Instant, Gesture)>,
}

impl Gestures {
    pub fn start(&mut self) -> Gesture {
        self.key = None;
        self.next += 1;
        Gesture(self.next)
    }

    pub fn key(&mut self, control: &'static str, key: &str, now: Instant, held: bool) -> Gesture {
        let group = match &self.key {
            Some((previous, name, time, group))
                if *previous == control
                    && name == key
                    && (held || now.duration_since(*time) < KEY_GAP) =>
            {
                *group
            }
            _ => self.start(),
        };
        self.key = Some((control, key.to_owned(), now, group));
        group
    }

    pub fn seal(&mut self) {
        self.key = None;
    }
}

#[derive(Clone)]
struct Field {
    group: &'static str,
    key: String,
    old: Option<Value>,
    new: Option<Value>,
}
impl Field {
    fn at<'a>(&self, doc: &'a Value) -> Option<&'a Value> {
        if self.group.is_empty() {
            doc.get(&self.key)
        } else {
            doc[self.group].get(&self.key)
        }
    }
    fn write(&self, doc: &mut Value, value: &Option<Value>) {
        let target = if self.group.is_empty() {
            doc
        } else {
            &mut doc[self.group]
        };
        let target = target.as_object_mut().expect("document validé");
        if let Some(value) = value {
            target.insert(self.key.clone(), value.clone());
        } else {
            target.remove(&self.key);
        }
    }
}

fn changes(old: &SceneDocument, new: &SceneDocument) -> Vec<Field> {
    let (old, new) = (old.value(), new.value());
    let mut fields = Vec::new();
    for key in ["tier", "camera", "gust", "windOrientation", "toolRadii"] {
        if old.get(key) != new.get(key) {
            fields.push(Field {
                group: "",
                key: key.into(),
                old: old.get(key).cloned(),
                new: new.get(key).cloned(),
            });
        }
    }
    for group in ["combustion", "flow", "render"] {
        let a = old[group].as_object().expect("document validé");
        let b = new[group].as_object().expect("document validé");
        for key in a.keys().chain(b.keys().filter(|key| !a.contains_key(*key))) {
            if a.get(key) != b.get(key) {
                fields.push(Field {
                    group,
                    key: key.clone(),
                    old: a.get(key).cloned(),
                    new: b.get(key).cloned(),
                });
            }
        }
    }
    fields
}

struct Step {
    label: &'static str,
    group: Option<Gesture>,
    fields: Vec<Field>,
}

#[derive(Default)]
pub(crate) struct History {
    undo: VecDeque<Step>,
    redo: Vec<Step>,
}
impl History {
    fn step(&self, direction: Direction) -> Option<&Step> {
        match direction {
            Direction::Undo => self.undo.back(),
            Direction::Redo => self.redo.last(),
        }
    }

    pub fn label(&self, direction: Direction) -> Option<&'static str> {
        self.step(direction).map(|step| step.label)
    }

    pub fn record(
        &mut self,
        label: &'static str,
        group: Option<Gesture>,
        old: &SceneDocument,
        new: &SceneDocument,
    ) {
        let fields = changes(old, new);
        if fields.is_empty() {
            return;
        }
        self.redo.clear();
        if let Some(step) = self
            .undo
            .back_mut()
            .filter(|step| group.is_some() && group == step.group)
        {
            for field in fields {
                if let Some(previous) = step
                    .fields
                    .iter_mut()
                    .find(|f| f.key == field.key && f.group == field.group)
                {
                    previous.new = field.new;
                } else {
                    step.fields.push(field);
                }
            }
            step.fields.retain(|field| field.old != field.new);
            if step.fields.is_empty() {
                self.undo.pop_back();
            }
        } else {
            self.undo.push_back(Step {
                label,
                group,
                fields,
            });
            if self.undo.len() > CAPACITY {
                self.undo.pop_front();
            }
        }
    }

    pub fn prepare(
        &mut self,
        direction: Direction,
        current: &SceneDocument,
    ) -> Result<Option<SceneDocument>, String> {
        let Some(step) = self.step(direction) else {
            return Ok(None);
        };
        let mut next = current.value().clone();
        for field in &step.fields {
            let (expected, desired) = match direction {
                Direction::Undo => (&field.new, &field.old),
                Direction::Redo => (&field.old, &field.new),
            };
            if field.at(&next) != expected.as_ref() {
                *self = Self::default();
                return Err("Historique effacé : la scène a changé hors de l’historique.".into());
            }
            field.write(&mut next, desired);
        }
        parse(&next.to_string())
            .map(Some)
            .map_err(|error| error.to_string())
    }

    pub fn commit(&mut self, direction: Direction) {
        match direction {
            Direction::Undo => {
                let mut step = self.undo.pop_back().expect("pas préparé");
                step.group = None;
                self.redo.push(step);
            }
            Direction::Redo => self.undo.push_back(self.redo.pop().expect("pas préparé")),
        }
    }
}
