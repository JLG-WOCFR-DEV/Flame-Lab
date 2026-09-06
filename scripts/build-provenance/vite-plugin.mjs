import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  BUILD_MANIFEST_FILE, buildRecipe, createBuildIdentity, createBuildManifest,
  fingerprintRuntimeSource, resolvedOutputDirectory,
} from './identity.mjs';

const VIRTUAL_ID = 'virtual:flame-lab-build-identity';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

export function runtimeBuildProvenancePlugin() {
  let config;
  let source;
  let recipe;
  let identity = null;
  let wroteBundle = false;
  let failed = false;
  return {
    name: 'flame-lab-build-provenance',
    configResolved(resolved) { config = resolved; },
    async buildStart() {
      if (config.command !== 'build') return;
      source = await fingerprintRuntimeSource(config.root);
      recipe = buildRecipe(config);
      identity = createBuildIdentity(source, recipe);
    },
    resolveId(id) { return id === VIRTUAL_ID ? RESOLVED_ID : null; },
    load(id) {
      if (id === RESOLVED_ID) return `export default ${JSON.stringify(identity)};`;
      return null;
    },
    buildEnd(error) { failed = Boolean(error); },
    writeBundle() { wroteBundle = true; },
    async closeBundle() {
      if (config.command !== 'build' || failed || !wroteBundle) return;
      const outDir = resolvedOutputDirectory(config);
      const manifest = await createBuildManifest(config.root, outDir, source, recipe, identity);
      await writeFile(resolve(outDir, BUILD_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}
