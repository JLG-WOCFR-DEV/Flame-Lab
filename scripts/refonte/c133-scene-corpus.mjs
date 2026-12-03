import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSceneSaves } from '../../src/app/sceneSaves.ts';
import { getStudioScene } from '../../src/app/scenes/catalogue.ts';
import { readStudioScene } from '../../src/app/startupScene.ts';
import {
  SceneDocumentError, decodeSceneHash, loadAutosave, parseSceneDocument,
  readSceneFromUrl, serializeSceneDocument,
} from '../../src/core/persistence/index.ts';
import { PRESETS } from '../../src/core/presets.ts';

const fixtures = {
  valid: new URL('../fixtures/scene-v1/valid.json', import.meta.url),
  legacy: new URL('../fixtures/scene-v1/legacy.json', import.meta.url),
  neutral: new URL('../fixtures/scene-v1/neutral.json', import.meta.url),
  edited: new URL('../fixtures/scene-v1/edited.json', import.meta.url),
  corrupt: new URL('../fixtures/scene-v1/corrupt.json', import.meta.url),
  share: new URL('../fixtures/scene-v1/share.json', import.meta.url),
  autosave: new URL('../fixtures/scene-v1/autosave.json', import.meta.url),
  positions: new URL('../fixtures/scene-v1/positions.json', import.meta.url),
};

// The production error currently carries a French message. Translate only known
// diagnostics to portable codes. An unexpected exception or diagnostic fails the replay.
const sceneErrors = [
  [/^texte absent ou trop volumineux /, 'json-size'],
  [/^document corrompu ou JSON mal formé\.$/, 'json-syntax'],
  [/^clé JSON dupliquée\.$/, 'duplicate-key'],
  [/^version inconnue /, 'unknown-version'],
  [/^objet attendu\.$/, 'object-required'],
  [/^champ inconnu /, 'unknown-key'],
  [/^champ requis\.$/, 'required-key'],
  [/^nombre fini attendu\.$/, 'finite-number-required'],
  [/^entier attendu\.$/, 'integer-required'],
  [/^booléen attendu\.$/, 'boolean-required'],
  [/^tableau de trois nombres attendu\.$/, 'vec3-required'],
  [/^direction non nulle requise\.$/, 'nonzero-vector-required'],
  [/^(valeur hors bornes \[|distance de visée hors bornes \[|intensité maximale de |nombre de positions hors bornes)/, 'out-of-range'],
  [/^(recette inconnue\.|qualité inconnue |pièce inconnue\.)/, 'unknown-reference'],
  [/^outil indisponible pour cette recette\.$/, 'unavailable-tool'],
  [/^combinaison d’outils inconnue\.$/, 'incompatible-tools'],
  [/^(rayon inconnu|dimensions du domaine inconnues|taille du domaine inconnue)\.$/, 'unsupported-value'],
  [/^le spectacle requiert les dimensions minimales de sa recette\.$/, 'recipe-constraint'],
];

const transportErrors = new Map([
  ['Lien de scène invalide : format ou version inconnus.', 'share-format'],
  ['Lien de scène invalide : document trop volumineux.', 'share-size'],
  ['Lien de scène invalide : encodage corrompu.', 'share-encoding'],
  ['Lien de scène invalide : URL absolue attendue.', 'url-required'],
  ['Sauvegarde locale corrompue.', 'corrupt-slot'],
  ['Sauvegarde locale de version plus récente en lecture seule.', 'future-slot'],
  ['Sauvegarde locale trop volumineuse, conservée en lecture seule.', 'slot-size'],
]);
const readOnlySlots = new Set(['future-slot', 'slot-size']);

function reject(message) {
  const match = /^Scène invalide — (.+) : (clé JSON dupliquée\.)$/s.exec(message)
    ?? /^Scène invalide — (.+?) : (.+)$/.exec(message);
  if (match) {
    const [, path, reason] = match;
    const [, code] = sceneErrors.find(([pattern]) => pattern.test(reason)) ?? [];
    if (code) return { reject: { code, path } };
  }
  const code = transportErrors.get(message);
  assert.ok(code, `Diagnostic inattendu : ${message}`);
  return { reject: { code } };
}

function inputText({ text, suffix }) {
  assert.equal(typeof text, 'string');
  if (suffix === undefined) return text;
  assert.ok(suffix.unit === ' ' || suffix.unit === 'a', 'Suffixe ASCII attendu');
  assert.ok(Number.isInteger(suffix.count) && suffix.count > 0 && suffix.count <= 30_000);
  return text + suffix.unit.repeat(suffix.count);
}

function readStorage(input) {
  let writes = 0;
  const entries = Object.entries(input.entries).map(([key, raw]) =>
    [key, typeof raw === 'string' ? raw : inputText(raw)]);
  const records = new Map(entries);
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem() { writes++; },
    removeItem() { writes++; },
  };
  let result;
  switch (input.kind) {
    case 'autosave': {
      const loaded = loadAutosave(storage);
      result = loaded.ok ? { document: loaded.value } : reject(loaded.message);
      break;
    }
    case 'studio-slot': {
      const scene = input.decor === undefined ? null : getStudioScene(input.decor);
      assert.ok(input.decor === undefined || scene, 'Décor de test absent du catalogue');
      const view = createSceneSaves(storage, input.entryState).inspect(input.preset, scene);
      if (view.message && view.document) {
        // A readable older save can accompany a preserved read-only envelope.
        const { reject: warning } = reject(view.message);
        assert.ok(readOnlySlots.has(warning.code), 'Seul un emplacement préservé peut accompagner un document');
        result = { document: view.document, warning: warning.code };
      } else {
        result = view.message ? reject(view.message) : { document: view.document };
      }
      if (readOnlySlots.has(result.reject?.code ?? result.warning)) assert.equal(view.slot.readOnly, records.get(view.key));
      break;
    }
    case 'studio-start': {
      const loaded = readStudioScene(inputText(input), storage);
      assert.equal(loaded.message, '', 'Avis inattendu à l’ouverture du studio');
      result = { document: loaded.document, decor: loaded.scene?.id ?? null,
        startupTierEligible: loaded.startupTierEligible };
      break;
    }
    default:
      assert.fail(`Type de lecture du stockage inconnu : ${input.kind}`);
  }
  assert.equal(writes, 0, 'La lecture a tenté de modifier le stockage');
  return result;
}

function read(input) {
  switch (input.kind) {
    case 'scene':
      return { document: parseSceneDocument(JSON.stringify(input.value)) };
    case 'scene-text':
      return { document: parseSceneDocument(inputText(input)) };
    case 'hash':
      return { document: decodeSceneHash(inputText(input)) };
    case 'url':
      return { document: readSceneFromUrl(inputText(input)) };
    case 'autosave':
    case 'studio-slot':
    case 'studio-start':
      return readStorage(input);
    default:
      assert.fail(`Type d’entrée inconnu : ${input.kind}`);
  }
}

function replay(input) {
  let result;
  try {
    result = read(input);
  } catch (error) {
    if (!(error instanceof SceneDocumentError)) throw error;
    return reject(error.message);
  }
  if (result.document) {
    const json = serializeSceneDocument(result.document);
    assert.deepEqual(parseSceneDocument(json), result.document, 'Document canonique instable après resérialisation');
  }
  return result;
}

function run(write) {
  const seen = new Set();
  const recipeIds = [];
  const files = [];
  const counts = {};
  const rejections = new Map();
  for (const [category, url] of Object.entries(fixtures)) {
    const source = readFileSync(url, 'utf8');
    const fixture = JSON.parse(source);
    const version = category === 'positions' ? 2 : 1;
    assert.equal(fixture.version, version, `${category} : version du corpus`);
    assert.equal(fixture.category, category);
    assert.ok(Array.isArray(fixture.cases) && fixture.cases.length, `${category} : corpus vide`);
    let accepted = 0;
    for (const entry of fixture.cases) {
      const label = `${category}/${entry.id}`;
      assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      assert.ok(!seen.has(entry.id), `${label} : identifiant en double`);
      seen.add(entry.id);
      let actual;
      try {
        actual = replay(entry.input);
        if (actual.document) {
          assert.equal(actual.document.version, 2, label);
          // Compare the entire historical v1 document after projecting its version.
          if (version === 1) actual.document = { ...actual.document, version };
        }
      } catch (error) {
        throw new Error(`${label} : ${error.message}`, { cause: error });
      }
      if (write) entry.expected = actual;
      else assert.deepEqual(actual, entry.expected, `${label} : attendu canonique ou rejet différent`);
      if (actual.reject) {
        const { code } = actual.reject;
        rejections.set(code, (rejections.get(code) ?? 0) + 1);
      } else {
        accepted++;
        if (category === 'valid') recipeIds.push(actual.document?.preset);
      }
    }
    counts[category] = `${accepted} admis, ${fixture.cases.length - accepted} rejetés`;
    files.push({ url, source, fixture });
  }
  assert.deepEqual(recipeIds.sort(), PRESETS.map(({ id }) => id).sort(), 'Un cas valide par recette du studio');
  if (write) {
    for (const { url, source, fixture } of files) {
      const updated = JSON.stringify(fixture, null, 2) + '\n';
      if (updated !== source) writeFileSync(url, updated);
    }
  }
  console.log(`[C133] ${seen.size} cas ${write ? 'régénérés' : 'vérifiés'} ; ${Object.entries(counts).map(([name, count]) => `${name} : ${count}`).join(' ; ')}.`);
  console.log(`[C133] Rejets par code : ${[...rejections].sort().map(([code, count]) => `${code}=${count}`).join(', ')}.`);
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  const readme = new URL('../fixtures/scene-v1/README.md', import.meta.url);
  console.log(`Usage : npm run c133 -- [--write]\nFormat : ${fileURLToPath(readme)}`);
} else {
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--write'), 'Usage : npm run c133 -- [--write]');
  run(args[0] === '--write');
}
