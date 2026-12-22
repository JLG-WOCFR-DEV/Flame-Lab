// C184a: exhaustive matrix checks for pure studio action capabilities.
import assert from 'node:assert/strict';
import { ACTION_IDS, resolveActionCapability, resolveAllActionCapabilities } from '../src/app/actionCapabilities.ts';
import { TSL_ONLY_PRESETS } from '../src/core/engine/select.ts';
import { PRESETS } from '../src/core/presets.ts';
import { RENDER_PROFILE_IDS } from '../src/core/renderProfiles.ts';
import { spectacleScore } from '../src/app/studioSpectacle.ts';

const ENGINES = ['tsl', 'approx', 'wasm'];
const PHASES = ['loading', 'warming', 'ready', 'error'];
let combinations = 0;

for (const preset of PRESETS) {
  for (const engine of ENGINES) {
    for (const profile of RENDER_PROFILE_IDS) {
      for (const hasPositions of [false, true]) {
        for (const phase of PHASES) {
          for (const exporting of [false, true]) {
            for (const paddleActive of [false, true]) {
              const ctx = {
                engine,
                preset: preset.id,
                profile,
                phase,
                hasPositions,
                paddleActive,
                exporting,
                firstPerson: Boolean(preset.firstPerson),
                paperEnabled: true,
                paperSheets: 0,
                mediaRecorderAvailable: true,
              };
              const caps = resolveAllActionCapabilities(ctx);
              combinations += 1;

              for (const id of ACTION_IDS) {
                const cap = caps[id];
                assert.equal(cap.action, id);
                assert.ok(['available', 'simplified', 'unavailable'].includes(cap.state));
                if (cap.state === 'unavailable') {
                  assert.ok(typeof cap.reason === 'string' && cap.reason.trim().length > 0,
                    `Raison vide pour ${id} (${preset.id}/${engine}/${phase})`);
                }
                if (phase !== 'ready') assert.equal(cap.state, 'unavailable');
              }

              if (phase !== 'ready') continue;

              // Basique (approx) never inherits TSL_ONLY_PRESETS restrictions on tools.
              if (engine === 'approx') {
                assert.equal(caps.arrosoir.state, 'simplified', `approx arrosoir sur ${preset.id}`);
                assert.equal(caps.souffle.state, 'simplified', `approx souffle sur ${preset.id}`);
                assert.notEqual(caps.arrosoir.state, 'unavailable');
                assert.notEqual(caps.souffle.state, 'unavailable');
              }

              // wasm honours TSL_ONLY_PRESETS on tools and disables TSL-only actions.
              if (engine === 'wasm') {
                if (TSL_ONLY_PRESETS.has(preset.id)) {
                  assert.equal(caps.arrosoir.state, 'unavailable');
                  assert.equal(caps.souffle.state, 'unavailable');
                } else {
                  assert.equal(caps.arrosoir.state, 'simplified');
                  assert.equal(caps.souffle.state, 'available');
                }
                for (const id of ['buches', 'papier', 'export-sheet', 'palette', 'pyro', 'workshop', 'spectacle', 'grimoire']) {
                  assert.equal(caps[id].state, 'unavailable', `wasm doit refuser ${id}`);
                }
              }

              // Photo works on all three engines outside exporting.
              assert.equal(caps['export-photo'].state, exporting ? 'unavailable' : 'available');
              // Clip works outside exporting when MediaRecorder is available.
              assert.equal(caps['export-clip'].state, exporting ? 'unavailable' : 'available');

              // hasPositions disables buches without blocking arrosoir, souffle, or export-photo.
              if (engine === 'tsl' && preset.id === 'bois' && !exporting) {
                if (hasPositions) {
                  assert.equal(caps.buches.state, 'unavailable');
                  assert.equal(caps.arrosoir.state, 'available');
                  assert.equal(caps.souffle.state, 'available');
                  assert.equal(caps['export-photo'].state, 'available');
                } else {
                  assert.equal(caps.buches.state, paddleActive ? 'unavailable' : 'available');
                }
              }

              // Spectacle agrees with spectacleScore on tsl and approx outside exporting.
              const hasScore = Boolean(spectacleScore(preset.id, paddleActive));
              if (engine === 'tsl' && !exporting) {
                assert.equal(caps.spectacle.state, hasScore ? 'available' : 'unavailable');
              } else if (engine === 'approx' && !exporting) {
                assert.equal(caps.spectacle.state, hasScore ? 'simplified' : 'unavailable');
              }
            }
          }
        }
      }
    }
  }
}

// Specific edge cases for papier and mediaRecorderAvailable=false.
const base = {
  engine: 'tsl', preset: 'bois', profile: 'balanced', phase: 'ready',
  hasPositions: false, paddleActive: false, exporting: false, firstPerson: false,
  paperEnabled: true, paperSheets: 2, mediaRecorderAvailable: true,
};
assert.equal(resolveActionCapability('papier', base).state, 'available');
assert.equal(resolveActionCapability('papier', { ...base, paperSheets: 3 }).state, 'unavailable');
assert.equal(resolveActionCapability('papier', { ...base, paperEnabled: false }).state, 'unavailable');
assert.equal(resolveActionCapability('export-clip', { ...base, mediaRecorderAvailable: false }).state, 'unavailable');
assert.ok(resolveActionCapability('export-clip', { ...base, mediaRecorderAvailable: false }).reason);

// TSL_ONLY_PRESETS must never leak into approx even on recipes with firstPerson.
for (const id of TSL_ONLY_PRESETS) {
  assert.equal(resolveActionCapability('souffle', { ...base, engine: 'approx', preset: id }).state, 'simplified');
  assert.equal(resolveActionCapability('arrosoir', { ...base, engine: 'approx', preset: id }).state, 'simplified');
}

console.log(`[app:capabilities] ${combinations} combinaisons vérifiées ; approx indépendant de TSL_ONLY_PRESETS ; raisons complètes.`);
