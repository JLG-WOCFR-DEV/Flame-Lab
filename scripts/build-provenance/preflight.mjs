import assert from 'node:assert/strict';
import { resolveConfig } from 'vite';
import {
  assertRendererBuildIdentity, attestBuild, buildRecipe,
  resolvedOutputDirectory, verifyBuildManifest,
} from './identity.mjs';

export async function verifyCurrentDesktopBuild(rootDir) {
  assert.ok(!process.env.FLAME_LAB_DEV_SERVER_URL,
    'Une campagne attestée ne peut pas utiliser FLAME_LAB_DEV_SERVER_URL.');
  // Matches the explicit desktop:build command, not options copied from an untrusted manifest.
  const config = await resolveConfig(
    { root: rootDir, base: './', logLevel: 'silent' }, 'build', 'production', 'production',
  );
  return verifyBuildManifest(rootDir, resolvedOutputDirectory(config), buildRecipe(config));
}

export async function verifyRendererForCampaign(window, manifest) {
  const renderer = await window.evaluate(() => window.__FLAME_LAB_BUILD_IDENTITY__ ?? null);
  assertRendererBuildIdentity(manifest.identity, renderer);
  return renderer;
}

export async function finishCampaignBuildVerification(rootDir, window, before) {
  const after = await verifyCurrentDesktopBuild(rootDir);
  assertRendererBuildIdentity(before.identity, after.identity);
  assert.equal(after.outputs.value, before.outputs.value,
    'Build modifié pendant la campagne : aucun rapport passant ne sera écrit.');
  const renderer = await verifyRendererForCampaign(window, before);
  return attestBuild(after, renderer);
}
