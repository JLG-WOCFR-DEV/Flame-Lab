#!/usr/bin/env node
/**
 * Static React/backend lifecycle guard.
 *
 * A browser run is deliberately not attempted here: this repository does not
 * ship a local browser harness as a dependency. The guard checks the race
 * boundaries that make a Volume3D → Planar2D switch safe during async init.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readAppShellSources } from './app-shell-sources.mjs';

const root = resolve(new URL('..', import.meta.url).pathname);
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const failures = [];
const requirePattern = (label, source, pattern) => {
  if (!pattern.test(source)) failures.push(label);
};
const forbidPattern = (label, source, pattern) => {
  if (pattern.test(source)) failures.push(label);
};

const appShell = readAppShellSources(read);
const workspace = read('src/hooks/useVolumeSceneWorkspace.ts');
const app = [appShell, workspace].join('\n');
const volume = read('src/components/VolumeFireViewport.tsx');
const planar = read('src/components/FlameViewport.tsx');

// Both backends own a DisposableScope, stop async work after disposal, and
// dispose through the effect cleanup path.
for (const [label, source] of [['Volume3D', volume], ['Planar2D', planar]]) {
  requirePattern(`${label}: DisposableScope`, source, /new\s+DisposableScope\(\)/);
  requirePattern(`${label}: disposed guard`, source, /if\s*\(scope\.isDisposed\)\s*return/);
  requirePattern(`${label}: async init catch`, source, /void\s+initialize\(\)\.catch\(\(error:\s*unknown\)/);
  requirePattern(`${label}: cleanup disposes scope`, source, /return\s*\(\)\s*=>\s*(?:\{[\s\S]*?scope\.dispose\(\)|scope\.dispose\(\))/);
}

// A late initialization failure must not publish an error after unmount. This
// is the key static proxy for the browser-only "no AbortError after switch"
// assertion; no AbortError is manufactured by either viewport catch handler.
for (const [label, source] of [['Volume3D', volume], ['Planar2D', planar]]) {
  requirePattern(`${label}: catch ignores disposed scope`, source, /initialize\(\)\.catch\(\(error:\s*unknown\)\s*=>\s*\{\s*if\s*\(scope\.isDisposed\)\s*return/);
}

// The App shell and its workspace retain the Volume3D snapshot before switching and remount Volume3D
// with a generation/key, preventing stale backend resources from surviving.
for (const token of [
  "setBackend('planar2d')",
  "setBackend('volume3d')",
  'captureCurrentScene(',
  'cachedSnapshotRef.current = snapshot',
  'key={`volume-${state.runtimeGeneration}`}',
  '<FlameViewport',
  '<VolumeFireViewport',
]) {
  if (!app.includes(token)) failures.push(`switch Volume3D↔Planar2D: ${token}`);
}

// Backend engines and their control surfaces stay behind lazy boundaries so
// the inactive backend cannot silently return to the main application chunk.
for (const [component, path] of [
  ['FlameViewport', '../components/FlameViewport'],
  ['PlanarControlPanel', '../components/PlanarControlPanel'],
  ['VolumeControlPanel', '../components/VolumeControlPanel'],
  ['VolumeFireViewport', '../components/VolumeFireViewport'],
]) {
  requirePattern(
    `${component}: lazy backend chunk`,
    appShell,
    new RegExp(`const\\s+${component}\\s*=\\s*lazy\\(async\\s*\\(\\)\\s*=>\\s*\\{[\\s\\S]*?import\\('${path.replaceAll('.', '\\.')}'\\)`),
  );
}
requirePattern('viewport lazy fallback', appShell, /<Suspense\s+fallback=\{<BackendViewportFallback\s+isVolume=\{isVolume\}\s*\/>\}>/);
requirePattern('control panel lazy fallback', appShell, /<Suspense\s+fallback=\{<ControlPanelFallback\s*\/>\}>/);
forbidPattern(
  'Planar2D viewport must not use a static runtime import',
  appShell,
  /import\s+\{\s*FlameViewport\s*\}\s+from\s+['"](?:\.\.\/|\.\/)components\/FlameViewport['"]/,
);
forbidPattern(
  'Volume3D viewport must not use a static runtime import',
  appShell,
  /import\s+(?!type\b)[^;]*\bVolumeFireViewport\b[^;]*from\s+['"](?:\.\.\/|\.\/)components\/VolumeFireViewport['"]/,
);

if (failures.length) {
  console.error('[backend-lifecycle:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[backend-lifecycle:check] Lifecycle et chunks paresseux Volume3D↔Planar2D confirmés; aucune assertion navigateur exécutée (pas de harness local).');
