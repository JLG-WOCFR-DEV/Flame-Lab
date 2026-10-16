import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, resolve } from 'node:path';

export const CAPTURE_PHASES = [
  'initial', 'heated', 'igniter-off', 'intervention', 'after-water', 'pause-stable',
];
export const CAPTURE_MODES = ['visual', 'diagnostic'];

const SCHEMA = 'flame-lab-liquid-visual-captures-v1';
const FIELDS = ['role', 'phase', 'mode', 'checkpointLabel', 'image', 'time', 'steps', 'fieldSha256'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keyOf = (role, phase, mode) => `${role}\0${phase}\0${mode}`;

function expectedLabels(role, phase) {
  if (phase === 'heated') return ['heated', 'display-visual', 'display-diagnostic'];
  if (phase === 'intervention') return [role === 'water' ? 'water-added' : 'water-free-control'];
  return [phase];
}

function captureImagePath(image, manifestDir) {
  if (typeof image !== 'string' || !image || image.includes('\0') || image.includes('\\')
    || isAbsolute(image) || image.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(image)
    || extname(image).toLowerCase() !== '.png') {
    throw new Error('image doit être un chemin PNG local relatif au manifeste.');
  }
  return resolve(manifestDir, image);
}

export function loadCaptureManifest(input, reports) {
  const file = resolve(input);
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`Manifeste de captures illisible ou JSON invalide (${error.message})`); }
  if (!object(data) || data.schema !== SCHEMA || !Array.isArray(data.captures)
    || Object.keys(data).some(key => !['schema', 'captures'].includes(key))) {
    throw new Error('Manifeste de captures v1 incomplet ou schéma non pris en charge.');
  }
  if (reports.water.data.config.waterControl !== false || reports.control.data.config.waterControl !== true) {
    throw new Error('Les rapports --water et --control ne correspondent pas à leurs rôles.');
  }
  const captures = new Map();
  const images = [];
  for (const [index, record] of data.captures.entries()) {
    const where = `Capture ${index + 1}`;
    if (!object(record) || FIELDS.some(key => !(key in record))
      || Object.keys(record).some(key => !FIELDS.includes(key))) {
      throw new Error(`${where} : champs v1 incomplets ou inconnus.`);
    }
    const { role, phase, mode, checkpointLabel, time, steps, fieldSha256 } = record;
    if (!['water', 'control'].includes(role) || !CAPTURE_PHASES.includes(phase)
      || !CAPTURE_MODES.includes(mode)) throw new Error(`${where} : rôle, phase ou mode invalide.`);
    if (!expectedLabels(role, phase).includes(checkpointLabel)
      || (checkpointLabel === 'display-visual' && mode !== 'visual')
      || (checkpointLabel === 'display-diagnostic' && mode !== 'diagnostic')) {
      throw new Error(`${where} : checkpoint incompatible avec rôle, phase ou mode.`);
    }
    const key = keyOf(role, phase, mode);
    if (captures.has(key)) throw new Error(`${where} : doublon rôle/phase/mode.`);
    const report = reports[role];
    const checkpoint = report.data.checkpoints.find(item => item.label === checkpointLabel);
    if (!checkpoint || typeof fieldSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(fieldSha256)
      || !Number.isFinite(time) || time < 0 || !Number.isSafeInteger(steps) || steps < 0
      || time !== checkpoint.time || steps !== checkpoint.steps || fieldSha256 !== checkpoint.fieldSha256) {
      throw new Error(`${where} : time, steps et fieldSha256 doivent être exactement ceux du checkpoint du même rapport.`);
    }
    const path = captureImagePath(record.image, dirname(file));
    if (!report.shots.some(shot => shot.path === path)) {
      throw new Error(`${where} : PNG absent de screenshots[] dans le rapport du même rôle.`);
    }
    try { if (!statSync(path).isFile()) throw new Error('pas un fichier régulier'); }
    catch (error) { throw new Error(`${where} : PNG absent ou invalide (${error.message}).`); }
    captures.set(key, { ...record, path, checkpoint });
    images.push(path);
  }
  return { file, images, get: (role, phase, mode) => captures.get(keyOf(role, phase, mode)) };
}
