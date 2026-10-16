/**
 * Look A/B fingerprinting for authoring comparisons.
 * Pure / CPU-only: no GPU, no scene assets, no field payloads.
 */

import type { VolumeControls } from '../types';
import { sanitizeFlameColorControls } from '../volume/flameColorModel.ts';
import { sanitizeFlickerAmount } from '../volume/flameFlicker.ts';
import { sanitizeEmbers } from '../interactions/ambientEmbers.ts';
import { sanitizeFlameDetail } from '../volume/flameDetailModel.ts';
import { sanitizeStudioScale } from '../volume/studioBackdrop.ts';
import { sanitizeToneMapper } from '../volume/volumeToneMapping.ts';
import { sanitizeVolumeEmissionGain } from '../volume/volumeEmissionGain.ts';
import { sanitizeStudioAmbient } from '../volume/studioSurfaceLighting.ts';

export const LOOK_SNAPSHOT_METHOD = 'flame-lab-look-snapshot-v1' as const;
export const LOOK_COMPARISON_METHOD = 'flame-lab-look-comparison-v1' as const;

/** Controls that affect beauty look without changing collision topology. */
export const LOOK_FINGERPRINT_KEYS = [
  'qualityPolicy',
  'raySteps',
  'renderScale',
  'denoise',
  'denoiseStrength',
  'denoiseMode',
  'emissionReconstruction',
  'temporalDenoise',
  'temporalDenoiseDamp',
  'sharpen',
  'sharpenAmount',
  'toneLut',
  'toneMapper',
  'bloom',
  'bloomStrength',
  'bloomRadius',
  'bloomThreshold',
  'fireIntensity',
  'volumeEmissionGain',
  'studioAmbient',
  'embers',
  'studioScale',
  'isolateVolumeBackground',
  'flameDetail',
  'emissionGamma',
  'flameBlueStrength',
  'sootStrength',
  'glowSpread',
  'shadowAbsorption',
  'shadowAmbient',
  'asymmetry',
  'powderStrength',
  'multiScattering',
  'saturation',
  'fireHue',
  'fireColorMode',
  'blackbodyTemperatureK',
  'compositeMode',
  'fireStartColor',
  'fireMidColor',
  'fireEndColor',
  'exposure',
  'pointLightIntensity',
  'flickerAmount',
  'keyLightIntensity',
] as const satisfies readonly (keyof VolumeControls)[];

export type LookFingerprintKey = (typeof LOOK_FINGERPRINT_KEYS)[number];

export type LookFingerprint = {
  method: typeof LOOK_SNAPSHOT_METHOD;
  values: { [Key in LookFingerprintKey]: VolumeControls[Key] };
};

export interface LookSnapshot {
  method: typeof LOOK_SNAPSHOT_METHOD;
  schemaVersion: 1;
  label: string;
  capturedAt: string;
  fingerprint: LookFingerprint;
  note?: string;
  /** Optional PNG file name when a capture was paired. */
  captureFileName?: string | null;
}

export interface LookFieldDelta {
  key: LookFingerprintKey;
  a: VolumeControls[LookFingerprintKey];
  b: VolumeControls[LookFingerprintKey];
}

export interface LookComparisonReport {
  method: typeof LOOK_COMPARISON_METHOD;
  schemaVersion: 1;
  generatedAt: string;
  a: LookSnapshot;
  b: LookSnapshot;
  identical: boolean;
  deltas: LookFieldDelta[];
  summary: string;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function createLookFingerprint(controls: VolumeControls): LookFingerprint {
  const values = {} as LookFingerprint['values'];
  for (const key of LOOK_FINGERPRINT_KEYS) {
    // Additive v1 extension: historical slots did not contain this opt-in.
    values[key] = (key === 'emissionReconstruction' ? controls[key] === true : controls[key]) as never;
  }
  Object.assign(values, sanitizeFlameColorControls(controls));
  values.embers = sanitizeEmbers(controls.embers);
  values.volumeEmissionGain = sanitizeVolumeEmissionGain(controls.volumeEmissionGain);
  values.studioAmbient = sanitizeStudioAmbient(controls.studioAmbient);
  values.studioScale = sanitizeStudioScale(controls.studioScale);
  values.isolateVolumeBackground = controls.isolateVolumeBackground === true;
  values.flameDetail = sanitizeFlameDetail(controls.flameDetail);
  values.flickerAmount = sanitizeFlickerAmount(controls.flickerAmount);
  values.toneMapper = sanitizeToneMapper(controls.toneMapper);
  return { method: LOOK_SNAPSHOT_METHOD, values };
}

export function createLookSnapshot(input: {
  controls: VolumeControls;
  label: string;
  note?: string;
  captureFileName?: string | null;
  capturedAt?: string;
}): LookSnapshot {
  return {
    method: LOOK_SNAPSHOT_METHOD,
    schemaVersion: 1,
    label: String(input.label || 'look').slice(0, 80),
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    fingerprint: createLookFingerprint(input.controls),
    note: input.note ? String(input.note).slice(0, 400) : undefined,
    captureFileName: input.captureFileName ?? null,
  };
}

export function compareLookSnapshots(a: LookSnapshot, b: LookSnapshot): LookComparisonReport {
  const deltas: LookFieldDelta[] = [];
  for (const key of LOOK_FINGERPRINT_KEYS) {
    const left = a.fingerprint.values[key];
    const right = b.fingerprint.values[key];
    const same = typeof left === 'number' && typeof right === 'number'
      ? Math.abs(finite(left, 0) - finite(right, 0)) < 1e-6
      : left === right;
    if (!same) {
      deltas.push({ key, a: left, b: right });
    }
  }
  const identical = deltas.length === 0;
  const summary = identical
    ? 'Looks A et B sont identiques sur les contrôles de rendu.'
    : `${deltas.length} différence(s) look : ${deltas.slice(0, 6).map((d) => d.key).join(', ')}${
      deltas.length > 6 ? '…' : ''
    }`;
  return {
    method: LOOK_COMPARISON_METHOD,
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    a,
    b,
    identical,
    deltas,
    summary,
  };
}

export function parseLookSnapshot(raw: unknown): LookSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<LookSnapshot>;
  if (value.method !== LOOK_SNAPSHOT_METHOD) return null;
  if (value.schemaVersion !== 1) return null;
  if (!value.fingerprint || value.fingerprint.method !== LOOK_SNAPSHOT_METHOD) return null;
  const values = value.fingerprint.values;
  if (!values || typeof values !== 'object') return null;
  try {
    return createLookSnapshot({
      controls: values as VolumeControls,
      label: String(value.label || 'look'),
      note: value.note,
      captureFileName: value.captureFileName ?? null,
      capturedAt: typeof value.capturedAt === 'string' ? value.capturedAt : undefined,
    });
  } catch {
    return null;
  }
}

/** Patch of look-only controls to restore a stored slot. */
export function lookControlsFromSnapshot(snapshot: LookSnapshot): Partial<VolumeControls> {
  return { ...snapshot.fingerprint.values, ...sanitizeFlameColorControls(snapshot.fingerprint.values),
    embers: sanitizeEmbers(snapshot.fingerprint.values.embers),
    volumeEmissionGain: sanitizeVolumeEmissionGain(snapshot.fingerprint.values.volumeEmissionGain),
    studioAmbient: sanitizeStudioAmbient(snapshot.fingerprint.values.studioAmbient),
    studioScale: sanitizeStudioScale(snapshot.fingerprint.values.studioScale),
    isolateVolumeBackground: snapshot.fingerprint.values.isolateVolumeBackground === true,
    flameDetail: sanitizeFlameDetail(snapshot.fingerprint.values.flameDetail),
    flickerAmount: sanitizeFlickerAmount(snapshot.fingerprint.values.flickerAmount),
    toneMapper: sanitizeToneMapper(snapshot.fingerprint.values.toneMapper) };
}

export function lookSnapshotMatchesControls(
  snapshot: LookSnapshot,
  controls: Pick<VolumeControls, LookFingerprintKey> | VolumeControls,
): boolean {
  const values = snapshot.fingerprint.values;
  const current = createLookFingerprint(controls as VolumeControls).values;
  for (const key of LOOK_FINGERPRINT_KEYS) {
    const left = values[key];
    const right = current[key];
    const same = typeof left === 'number' && typeof right === 'number'
      ? Math.abs(finite(left, 0) - finite(right, 0)) < 1e-6
      : left === right;
    if (!same) return false;
  }
  return true;
}

/** Slot to apply for one-click A/B: the one that is not the current look. */
export function nextLookAbSlot(
  slots: { a: LookSnapshot | null; b: LookSnapshot | null },
  controls: Pick<VolumeControls, LookFingerprintKey> | VolumeControls,
): 'a' | 'b' | null {
  if (slots.a && slots.b) {
    if (lookSnapshotMatchesControls(slots.a, controls)
      && !lookSnapshotMatchesControls(slots.b, controls)) {
      return 'b';
    }
    return 'a';
  }
  if (slots.a) return 'a';
  if (slots.b) return 'b';
  return null;
}

export function applyLookSnapshot(
  snapshot: LookSnapshot,
  onChange: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void,
): void {
  const patch = lookControlsFromSnapshot(snapshot);
  for (const key of LOOK_FINGERPRINT_KEYS) {
    onChange(key, patch[key] as VolumeControls[typeof key]);
  }
}

export function lookSnapshotFileName(label: string, timestamp = new Date()): string {
  const safe = String(label || 'look')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'look';
  const stamp = timestamp.toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  return `flame-lab-look-${safe}-${stamp}.json`;
}
