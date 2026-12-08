// Pass the TS oracle's canonical documents through Rust and back through the real TS reader.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSceneDocument, serializeSceneDocument } from '../../src/core/persistence/sceneDocument.ts';

const dir = mkdtempSync(join(tmpdir(), 'flame-c143-'));
try {
  const output = join(dir, 'roundtrip.json');
  const documents = {};
  for (const category of ['valid', 'legacy', 'neutral', 'edited', 'corrupt', 'share', 'autosave', 'positions']) {
    const file = new URL(`../fixtures/scene-v1/${category}.json`, import.meta.url);
    for (const { id, expected, engine } of JSON.parse(readFileSync(file, 'utf8')).cases) {
      if (expected.document && engine !== 'tsl') documents[id] = serializeSceneDocument(expected.document);
    }
  }
  writeFileSync(output, JSON.stringify(documents));
  execFileSync(process.execPath, ['scripts/rust/cargo.mjs', 'test', '-p', 'flame-core',
    '--test', 'scene_v1_corpus', '--', '--exact', 'scene_v1_corpus'], {
    env: { ...process.env, C143_ROUNDTRIP: output }, stdio: 'inherit',
  });
  const result = JSON.parse(readFileSync(output, 'utf8'));
  const count = Object.keys(documents).length;
  assert.equal(Object.keys(result).length, count);
  for (const [id, source] of Object.entries(documents)) {
    const back = parseSceneDocument(result[id]);
    assert.deepEqual(back, parseSceneDocument(source), id);
    assert.equal(serializeSceneDocument(back), source, id);
  }
  console.log(`[C143] ${count} documents TS → Rust → TS identiques.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
