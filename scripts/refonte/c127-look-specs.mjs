// C127: look.mjs specifications for the second detail octave, with the complete settings of the
// Détaillé and Ultra profiles (resolveProfileRenderPatch on the recipe: steps, scale, light steps,
// bloom scale, gains). One file per recipe and view: the Brasier marches 96 steps in these profiles (C86).
//
//   node --experimental-strip-types scripts/refonte/c127-look-specs.mjs <dossier>
//
// Variants per profile, all on the same field and jitter phase:
//   volume          two octaves read in the 64³ volume (detailNoise 'volume'): the reference
//   volume-bis      the same again (repeatability of the capture)
//   treillis        two octaves read in the lattices (detailNoise 'lattice'): the profile as delivered
//   1oct            one octave in the volume: Détaillé since C83, and Ultra's fallback
//   treillis-1oct   one octave in the lattices: the governor's fallback of the delivered profiles
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getPreset } from '../../src/core/presets.ts';
import { DEFAULT_RENDER } from '../../src/core/render/flameShading.ts';
import { RENDER_PROFILES, resolveProfileRenderPatch } from '../../src/core/renderProfiles.ts';

export const CLOSE_UP = {
  bois: { camera: { position: [0, 0.65, 1.7], target: [0, 0.5, 0], fov: 40 } },
  brasier: { camera: { position: [0, 0.9, 2.6], target: [0, 0.7, 0], fov: 40 } },
};
export const PROFILE_LABEL = { detailed: 'detaille', ultra: 'ultra' };

/** Look variant of one profile on one recipe: bench quality plus the profile's render patch. */
export function profileVariant(id, profile, label, { detailNoise, detailOctaves }) {
  const base = { ...DEFAULT_RENDER, ...getPreset(id).render };
  const { renderScale, raySteps, lightSteps, ...look } = resolveProfileRenderPatch(profile, base, id);
  return { label: `${PROFILE_LABEL[profile]}-${label}`, scale: renderScale, steps: raySteps, lightSteps,
    bloomScale: RENDER_PROFILES[profile].bloomScale, detailNoise, render: { ...look, detailOctaves } };
}

/** Seconds added to the rendered time by the « temps-long » specs: a little over an hour of session. */
export const LONG_SESSION = 3700;

/** The specs whose captures the equivalence verdict needs, all of them (c127-image-diff.mjs --campaign). */
export const imageSpecNames = () => Object.entries(specs()).filter(([, spec]) => spec.mode === 'images').map(([name]) => name);

export const VARIANTS = {
  volume: { detailNoise: 'volume', detailOctaves: 2 },
  'volume-bis': { detailNoise: 'volume', detailOctaves: 2 },
  treillis: { detailNoise: 'lattice', detailOctaves: 2 },
  '1oct': { detailNoise: 'volume', detailOctaves: 1 },
  'treillis-1oct': { detailNoise: 'lattice', detailOctaves: 1 },
};

/** Normal view at 2 and 8 s, close-up at 8 s, per recipe; `sequence` specs hold one variant each (look.mjs). */
export function specs() {
  const out = {};
  // Review of C127: the same comparison with the volume drawn an hour later (LONG_SESSION seconds added to
  // the rendered time, field unchanged): the noise coordinates then pass 2¹⁷ for the recipes that scroll
  // fastest, where single precision loses a half texel of the volume. The Torche is the reviewer's case.
  for (const id of ['bois', 'brasier', 'torche']) {
    const variants = ['detailed', 'ultra'].flatMap((profile) => Object.entries(VARIANTS).map(([label, render]) => profileVariant(id, profile, label, render)));
    out[`temps-long-${id}`] = { mode: 'images', ids: [id], times: [8], settle: 48, reducedMotion: true, renderTimeOffset: LONG_SESSION, variants };
  }
  for (const id of ['bois', 'brasier']) {
    const variants = ['detailed', 'ultra'].flatMap((profile) => Object.entries(VARIANTS).map(([label, render]) => profileVariant(id, profile, label, render)));
    out[`phase-${id}`] = { mode: 'images', ids: [id], times: [2, 8], settle: 48, reducedMotion: true, variants };
    out[`gros-plan-${id}`] = { mode: 'images', ids: [id], times: [8], settle: 48, reducedMotion: true, drive: { [id]: CLOSE_UP[id] }, variants };
    // 24 consecutive images of the running simulation, jitter and temporal history on, in close-up.
    for (const profile of ['detailed', 'ultra']) for (const label of ['volume', 'treillis', '1oct']) {
      out[`sequence-${id}-${PROFILE_LABEL[profile]}-${label}`] = { mode: 'sequence', ids: [id], times: [8], frames: 24, settle: 48,
        drive: { [id]: CLOSE_UP[id] }, variants: [profileVariant(id, profile, label, VARIANTS[label])] };
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir] = process.argv.slice(2);
  if (!dir) throw new Error('Usage : c127-look-specs.mjs <dossier>');
  await mkdir(dir, { recursive: true });
  for (const [name, spec] of Object.entries(specs())) await writeFile(join(dir, `${name}.json`), JSON.stringify(spec, null, 1) + '\n');
}
