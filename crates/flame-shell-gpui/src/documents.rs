//! Admission and persistence without a window, renderer or GPU device.
use flame_core::{
    document::{self, DocumentError, MAX_SLOT_JSON_UNITS, SceneDocument},
    grid::Tier,
    recipe::{self, DocumentRecipe},
    render::NativeLook,
};
use serde_json::{Value, json, value::RawValue};
use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

pub struct OpenScene {
    pub document: SceneDocument,
    pub path: Option<PathBuf>,
    // A valid scene remains editable as a file even if its preview is unsupported.
    pub preview: Result<DocumentRecipe, String>,
}
impl OpenScene {
    fn new(document: SceneDocument, path: Option<PathBuf>) -> Self {
        let preview = DocumentRecipe::prepare(&document);
        Self {
            document,
            path,
            preview,
        }
    }
    pub fn initial(tier: Tier) -> Self {
        let recipe = recipe::get("bois").expect("versioned recipe");
        let look = NativeLook::reference("bois").expect("versioned native look");
        let value = json!({"version":document::SCENE_VERSION,"preset":"bois","tier":tier,"camera":recipe.camera,
            "combustion":{},"flow":{},"render":look});
        Self::new(
            document::parse(&value.to_string()).expect("versioned camera"),
            None,
        )
    }
}
pub fn load(path: &Path) -> Result<OpenScene, String> {
    use std::os::unix::fs::OpenOptionsExt;
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(path)
        .map_err(|e| e.to_string())?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("Fichier ordinaire requis".into());
    }
    // A UTF-16 code unit needs at most three UTF-8 bytes. Bound the read
    // itself even if the file grows between metadata() and read_to_end().
    const MAX_BYTES: usize = document::MAX_JSON_UNITS * 3;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("json-size (JSON)".into());
    }
    let text = std::str::from_utf8(&bytes).map_err(|_| "json-syntax (JSON)")?;
    Ok(OpenScene::new(
        document::parse(text).map_err(|e| e.to_string())?,
        Some(path.to_owned()),
    ))
}

/// Tickets are issued when a picker opens, before either selection or I/O.
/// Both admission and the GPU callback run on the owning UI thread.
#[derive(Default, Clone, Copy)]
pub struct Imports(u64);
impl Imports {
    pub fn current(&self) -> u64 {
        self.0
    }
    pub fn begin(&mut self) -> u64 {
        self.0 = self.0.checked_add(1).unwrap();
        self.0
    }
    pub fn complete<T>(
        &self,
        ticket: u64,
        read: Result<OpenScene, String>,
        open: impl FnOnce(OpenScene) -> Result<T, String>,
    ) -> Option<Result<T, String>> {
        (ticket == self.0).then(|| read.and_then(open))
    }
}
pub fn save(path: &Path, doc: &SceneDocument) -> io::Result<()> {
    replace(path, |file| file.write_all(doc.serialize().as_bytes()))
}
fn replace(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let (tmp, mut file) = loop {
        let tmp = path.with_file_name(format!(
            ".flame-{}-{}.tmp",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        if tmp == path {
            continue;
        }
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)
        {
            Ok(f) => break (tmp, f),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    };
    let result = write(&mut file)
        .and_then(|_| file.sync_all())
        .and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

/// Read only the fragment. The URL query identifies a studio décor and never
/// overrides the document. System registration of deep links belongs to C146.
pub fn read_url(url: &str) -> Result<Option<SceneDocument>, DocumentError> {
    let url = gpui::http_client::Url::parse(url).map_err(|_| DocumentError {
        code: "url-required",
        path: String::new(),
    })?;
    match url.fragment() {
        Some(fragment) if !fragment.is_empty() => document::read_hash(&format!("#{fragment}")),
        _ => Ok(None),
    }
}

pub const AUTOSAVE: &str = "flame-core:scene:v1";

pub struct ReadOnlySlot<'a> {
    pub code: &'static str,
    pub raw: &'a str,
}

pub struct RecoveredSlot<'a> {
    pub document: Option<SceneDocument>,
    /// Keep the original envelope read-only, even if a fallback succeeded.
    pub read_only: Option<ReadOnlySlot<'a>>,
}
fn slot_error(code: &'static str) -> DocumentError {
    DocumentError {
        code,
        path: String::new(),
    }
}

/// Read an exported recipe slot and its older fallbacks without modifying storage.
pub fn recover_preset<'a>(
    preset: &str,
    entries: &'a BTreeMap<String, String>,
) -> Result<RecoveredSlot<'a>, DocumentError> {
    let mut error = None;
    let mut read_only = None;
    if let Some(raw) = entries.get(&format!("flame-studio:scene:v1:preset:{preset}")) {
        match read_envelope(raw, preset) {
            Ok(document) => {
                return Ok(RecoveredSlot {
                    document: Some(document),
                    read_only: None,
                });
            }
            Err(e) => {
                if matches!(e.code, "future-slot" | "slot-size") {
                    read_only = Some(ReadOnlySlot { code: e.code, raw });
                }
                error = Some(e);
            }
        }
    }
    for key in [
        AUTOSAVE.to_owned(),
        format!("flame-studio:palette:scene:v1:{preset}"),
    ] {
        if let Some(raw) = entries.get(&key) {
            match document::parse(raw) {
                Ok(doc) if doc.preset() == preset => {
                    return Ok(RecoveredSlot {
                        document: Some(doc),
                        read_only,
                    });
                }
                _ if key != AUTOSAVE => {
                    return Err(error
                        .filter(|e| matches!(e.code, "future-slot" | "slot-size" | "corrupt-slot"))
                        .unwrap_or_else(|| slot_error("corrupt-slot")));
                }
                Err(e) if error.is_none() => error = Some(e),
                _ => (),
            }
        }
    }
    match error {
        Some(e) => Err(e),
        None => Ok(RecoveredSlot {
            document: None,
            read_only,
        }),
    }
}
/// An envelope key decoded with serde_json's byte semantics (lone surrogates
/// become WTF-8 bytes instead of an error).
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct EnvelopeKey(Vec<u8>);
impl std::borrow::Borrow<[u8]> for EnvelopeKey {
    fn borrow(&self) -> &[u8] {
        &self.0
    }
}
impl<'de> serde::Deserialize<'de> for EnvelopeKey {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Bytes;
        impl serde::de::Visitor<'_> for Bytes {
            type Value = EnvelopeKey;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a JSON object key")
            }
            fn visit_bytes<E>(self, v: &[u8]) -> Result<EnvelopeKey, E> {
                Ok(EnvelopeKey(v.to_vec()))
            }
            fn visit_str<E>(self, v: &str) -> Result<EnvelopeKey, E> {
                Ok(EnvelopeKey(v.as_bytes().to_vec()))
            }
        }
        d.deserialize_bytes(Bytes)
    }
}
fn read_envelope(raw: &str, preset: &str) -> Result<SceneDocument, DocumentError> {
    let corrupt = || slot_error("corrupt-slot");
    // Preserve oversized entries without inspecting their version or payload.
    if raw.encode_utf16().take(MAX_SLOT_JSON_UNITS + 1).count() > MAX_SLOT_JSON_UNITS {
        return Err(slot_error("slot-size"));
    }
    let envelope: &RawValue = serde_json::from_str(raw).map_err(|_| corrupt())?;
    let unique = document::check_unique_keys(envelope);
    // Keys stay raw bytes: JSON.parse accepts an escaped lone surrogate in an
    // unknown key, so a future envelope must not turn corrupt because one of
    // its keys is not valid UTF-8 once decoded (C166 review).
    let map: BTreeMap<EnvelopeKey, &RawValue> =
        serde_json::from_str(envelope.get()).map_err(|_| corrupt())?;
    let field = |name: &str| map.get(name.as_bytes());
    let version = field("version").and_then(|v| v.get().parse::<f64>().ok());
    if version.is_some_and(|v| v.is_finite() && v.fract() == 0. && v > 1.) {
        return Err(slot_error("future-slot"));
    }
    if version != Some(1.) || map.len() != 3 {
        return Err(corrupt());
    }
    unique.map_err(|_| corrupt())?;
    let rev: Value = serde_json::from_str(field("revision").ok_or_else(corrupt)?.get())
        .map_err(|_| corrupt())?;
    if rev.as_object().is_none_or(|o| o.len() != 2)
        || !rev["time"]
            .as_f64()
            .is_some_and(|n| n.fract() == 0. && (1.0..=9_007_199_254_740_991.).contains(&n))
        || !rev["tab"].as_str().is_some_and(|s| {
            s.len() == 32
                && s.bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        })
    {
        return Err(corrupt());
    }
    let raw = field("document").ok_or_else(corrupt)?;
    let doc = document::parse_slot_document(raw).map_err(|_| corrupt())?;
    if doc.preset() != preset {
        return Err(corrupt());
    }
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::RefCell, sync::mpsc, thread};

    #[test]
    fn new_wood_uses_its_native_look_and_old_wood_stays_neutral() {
        let scene = OpenScene::initial(Tier::M);
        let reference = json!(NativeLook::reference("bois").unwrap());
        for (key, value) in reference.as_object().unwrap() {
            assert_eq!(
                scene.document.value()["render"][key].as_f64(),
                value.as_f64()
            );
            assert_eq!(
                scene.preview.as_ref().unwrap().recipe.render[key].as_f64(),
                value.as_f64()
            );
        }
        let mut old = scene.document.value().clone();
        old["render"] = json!({});
        let file = document::parse(&old.to_string()).unwrap();
        let plan = DocumentRecipe::prepare(&file).unwrap();
        for key in ["fireGlow", "edgeFade", "sharpen"] {
            assert_eq!(plan.recipe.render[key], 0);
        }
    }

    fn input_text(input: &Value) -> String {
        if let Some(s) = input.as_str() {
            return s.to_owned();
        }
        let mut s = input["text"].as_str().unwrap().to_owned();
        if let Some(unit) = input["suffix"]["unit"].as_str() {
            s.push_str(&unit.repeat(input["suffix"]["count"].as_u64().unwrap() as usize));
        }
        s
    }
    fn transport(input: &Value) -> Result<Value, DocumentError> {
        let doc = match input["kind"].as_str().unwrap() {
            "hash" => document::read_hash(&input_text(input))?,
            "url" => read_url(&input_text(input))?,
            "autosave" => input["entries"]
                .get(AUTOSAVE)
                .map(|v| document::parse(&input_text(v)))
                .transpose()?,
            "studio-slot" => {
                let entries = input["entries"]
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(k, v)| (k.to_owned(), input_text(v)))
                    .collect();
                let preset = input["preset"].as_str().unwrap();
                let slot = recover_preset(preset, &entries)?;
                if let Some(read_only) = slot.read_only {
                    assert_eq!(
                        read_only.raw,
                        entries[&format!("flame-studio:scene:v1:preset:{preset}")]
                    );
                    return Ok(
                        json!({"document":slot.document.unwrap().value(),"warning":read_only.code}),
                    );
                }
                slot.document
            }
            k => panic!("unexpected transport {k}"),
        };
        Ok(json!({"document":doc.as_ref().map(SceneDocument::value)}))
    }
    #[test]
    fn corpus_transports() {
        let mut tested = 0;
        let mut browser = Vec::new();
        for category in ["share", "autosave", "positions"] {
            let path = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join(format!("../../scripts/fixtures/scene-v1/{category}.json"));
            let fixture: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
            for entry in fixture["cases"].as_array().unwrap() {
                let input = &entry["input"];
                if matches!(input["kind"].as_str(), Some("scene" | "scene-text")) {
                    continue;
                }
                let id = entry["id"].as_str().unwrap();
                if input["kind"] == "studio-start" || input.get("decor").is_some() {
                    browser.push(id.to_owned());
                    continue;
                }
                let actual = transport(input).unwrap_or_else(|e| {
                    let mut reject = json!({"code":e.code});
                    if !e.path.is_empty() {
                        reject["path"] = e.path.into();
                    }
                    json!({"reject":reject})
                });
                let mut expected = entry["expected"].clone();
                if expected["document"].is_object() {
                    expected["document"]["version"] = 2.into();
                }
                assert_eq!(actual, expected, "{id}");
                tested += 1;
            }
        }
        assert_eq!(tested, 44);
        assert_eq!(
            browser,
            [
                "studio-charge-le-slot-du-decor",
                "studio-lien-prioritaire-sur-autosave",
                "studio-ancien-decor-sans-identite",
                "studio-ancien-decor-avec-identite"
            ]
        );
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            static NEXT: AtomicU64 = AtomicU64::new(0);
            loop {
                let path = std::env::temp_dir().join(format!(
                    "flame-c143-test-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
                match fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(e) => panic!("{e}"),
                }
            }
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn duplicate_in_a_slot_is_corrupt_even_if_the_last_value_is_valid() {
        let doc = OpenScene::initial(Tier::S).document;
        let envelope =
            json!({"version":1,"revision":{"time":1,"tab":"a".repeat(32)},"document":doc.value()})
                .to_string();
        let raw = envelope.replace("\"flow\":{}", "\"flow\":{\"drag\":1e309,\"drag\":1}");
        assert_eq!(
            read_envelope(&raw, "bois").unwrap_err().code,
            "corrupt-slot"
        );
    }

    #[test]
    fn failed_write_preserves_previous_file_until_rename() {
        let dir = TempDir::new();
        let path = dir.0.join("scène.json");
        let a = OpenScene::initial(Tier::S).document;
        let b = OpenScene::initial(Tier::L).document;
        save(&path, &a).unwrap();
        let partial = replace(&path, |f| {
            f.write_all(b"{\"version\":")?;
            assert_eq!(load(&path).unwrap().document, a);
            Err(io::Error::other("injected write failure"))
        });
        assert!(partial.is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), a.serialize());
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
        save(&path, &b).unwrap();
        assert_eq!(load(&path).unwrap().document, b);
    }

    #[test]
    fn delayed_open_and_errors_never_reach_the_allocator() {
        let dir = TempDir::new();
        let path = dir.0.join("scene.json");
        let mut imports = Imports::default();
        let allocations = RefCell::new(Vec::new());
        let allocate = |scene: OpenScene| {
            allocations
                .borrow_mut()
                .push(scene.preview.unwrap().grid.tier);
            Ok(())
        };

        save(&path, &OpenScene::initial(Tier::S).document).unwrap();
        let ticket_a = imports.begin();
        let (resume, wait) = mpsc::channel();
        let (started, ready) = mpsc::channel();
        let a = path.clone();
        let delayed = thread::spawn(move || {
            let read = load(&a);
            started.send(()).unwrap();
            wait.recv().unwrap();
            read
        });
        ready.recv().unwrap();
        let ticket_b = imports.begin();
        save(&path, &OpenScene::initial(Tier::L).document).unwrap();
        imports
            .complete(ticket_b, load(&path), allocate)
            .unwrap()
            .unwrap();
        resume.send(()).unwrap();
        assert!(
            imports
                .complete(ticket_a, delayed.join().unwrap(), allocate)
                .is_none()
        );
        assert!(
            imports
                .complete(ticket_a, Err("stale error".into()), allocate)
                .is_none()
        );
        for corrupt in [
            b"broken".as_slice(),
            b"{}",
            &[0xff],
            &vec![b' '; document::MAX_JSON_UNITS * 3 + 1],
        ] {
            let ticket = imports.begin();
            fs::write(&path, corrupt).unwrap();
            assert!(
                imports
                    .complete(ticket, load(&path), allocate)
                    .unwrap()
                    .is_err()
            );
        }
        assert_eq!(*allocations.borrow(), [Tier::L]);
    }

    #[test]
    fn arena_preview_preserves_the_whole_valid_file() {
        let dir = TempDir::new();
        let mut value = OpenScene::initial(Tier::M).document.value().clone();
        value["preset"] = "arene".into();
        value["gust"] = json!({"frequency":2,"peak":[0,1,0]});
        let doc = document::parse(&value.to_string()).unwrap();
        let path = dir.0.join("arene.json");
        save(&path, &doc).unwrap();
        let scene = load(&path).unwrap();
        assert_eq!(scene.preview.as_ref().unwrap().recipe.id, "arene");
        let copy = dir.0.join("copie.json");
        save(&copy, &scene.document).unwrap();
        assert_eq!(load(&copy).unwrap().document, doc);
    }
}
