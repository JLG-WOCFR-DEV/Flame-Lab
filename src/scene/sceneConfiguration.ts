/** Versioned recipe configuration paired with the existing checksummed scene bundle. */
import type { VolumeCameraPose, VolumeControls, VolumeSceneSessionSnapshot } from '../types.ts';
import type { FlameRuntimeOptions } from '../volume/engine/volumeFlameOps';
import type { FlameRenderOptions } from '../volume/flameOptics.ts';
import type { InteractionStrokeV1 } from '../interactions/interactionStroke.ts';
import { sha256Hex, SHA256_HEX_PATTERN } from './checksum.ts';
import { decodeVolumeSceneBundle, encodeVolumeSceneBundle } from './scenePersistence.ts';

export const SCENE_CONFIGURATION_KIND = 'flame-lab-configuration' as const;
export const SCENE_CONFIGURATION_SCHEMA = 1 as const;
export const CONFIGURATION_RUNTIME_CONTRACT = 'volume3d-tsl-shared-renderer-v1' as const;
export const CONFIGURATION_SOURCE_POLICY = 'paused-recipe-restart-empty-fields-v1' as const;
export const MAX_CONFIGURATION_BYTES = 65536;
export interface SceneConfigurationLook {
  flame: FlameRuntimeOptions;
  optics: FlameRenderOptions;
  postEmissionFusion: boolean;
  sceneLights: boolean;
}
export interface SceneConfiguration {
  kind: typeof SCENE_CONFIGURATION_KIND;
  schemaVersion: typeof SCENE_CONFIGURATION_SCHEMA;
  runtimeContract: typeof CONFIGURATION_RUNTIME_CONTRACT;
  sourcePolicy: typeof CONFIGURATION_SOURCE_POLICY;
  appVersion: string;
  camera: VolumeCameraPose;
  look: SceneConfigurationLook;
  heldInteraction: InteractionStrokeV1 | null;
  bundle: { fileName: string; schemaVersion: 2; bytes: number; sha256: string };
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Objet de configuration invalide.');
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, expected: string[]): void {
  if (Object.keys(value).length !== expected.length || expected.some(k => !(k in value))) throw new Error('Champs de configuration inconnus ou absents.');
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('Valeur numérique de configuration invalide.');
  return value;
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Booléen de configuration invalide.');
  return value;
}
function tuple(value: unknown): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) throw new Error('Position de configuration invalide.');
  return value.map(v => number(v, -1e6, 1e6)) as [number, number, number];
}
function parseHeldInteraction(value: unknown): InteractionStrokeV1 | null {
  if (value === null) return null;
  const s = record(value), allowed = ['schemaVersion','id','kind','startedAtSimulationTime','radius','amountPerSecond','seed','points','direction','streamLength','sustain','targetEmitterId','flamethrowerEnvelope','cameraShake','waterResponse'];
  if (Object.keys(s).some(k => !allowed.includes(k)) || s.schemaVersion !== 1 || s.sustain !== true || s.startedAtSimulationTime !== 0
    || typeof s.id !== 'string' || !s.id.trim() || s.id.length > 256
    || !['ignition','water','liquid-fuel','flamethrower'].includes(String(s.kind))) throw new Error('Source interactive de configuration invalide.');
  number(s.radius, .05, 3); number(s.amountPerSecond, .05, 4); number(s.seed, 0, 4294967295);
  if (!Number.isInteger(s.seed) || !Array.isArray(s.points) || !s.points.length || s.points.length > 64) throw new Error('Points de source interactive invalides.');
  const point = (v: unknown) => { const p = record(v); keys(p,['x','y','z']); for (const x of Object.values(p)) number(x,-1e6,1e6); };
  s.points.forEach(point); if (s.direction !== undefined) point(s.direction);
  if (s.streamLength !== undefined) number(s.streamLength, .001, 1000);
  if (s.targetEmitterId !== undefined && (typeof s.targetEmitterId !== 'string' || !s.targetEmitterId.trim())) throw new Error('Référence de source invalide.');
  if (s.flamethrowerEnvelope !== undefined && (s.kind !== 'flamethrower' || s.flamethrowerEnvelope !== 'smooth-flamethrower-v1')) throw new Error('Enveloppe de lance VFX invalide.');
  if (s.cameraShake !== undefined && (s.kind !== 'flamethrower' || typeof s.cameraShake !== 'boolean')) throw new Error('Option de caméra de lance invalide.');
  if(s.waterResponse!==undefined&&(s.waterResponse!=='visual-water-steam-v1'||s.kind!=='water'))throw new Error('Réponse visuelle de l’eau invalide.');
  return structuredClone(s) as unknown as InteractionStrokeV1;
}
export function parseSceneConfiguration(value: unknown): SceneConfiguration {
  const c = record(value); keys(c,['kind','schemaVersion','runtimeContract','sourcePolicy','appVersion','camera','look','heldInteraction','bundle']);
  if (c.kind !== SCENE_CONFIGURATION_KIND || c.schemaVersion !== 1 || c.runtimeContract !== CONFIGURATION_RUNTIME_CONTRACT || c.sourcePolicy !== CONFIGURATION_SOURCE_POLICY) throw new Error('Version ou contrat de configuration non pris en charge.');
  if (typeof c.appVersion !== 'string' || !c.appVersion || c.appVersion.length > 64) throw new Error('Version applicative de configuration invalide.');
  const cam = record(c.camera); keys(cam,['position','target','fov','freeFly']);
  const camera = {position:tuple(cam.position),target:tuple(cam.target),fov:number(cam.fov,5,150),freeFly:bool(cam.freeFly)};
  const l=record(c.look); keys(l,['flame','optics','postEmissionFusion','sceneLights']);
  const f=record(l.flame); keys(f,['enabled','activeBox','lifespanSeconds','smokePerSecond','heatTarget','heatStrengthPerSecond','expansionPerSecond','shreddingPerSecond']);
  bool(f.enabled);bool(f.activeBox);number(f.lifespanSeconds,0,3600);number(f.heatTarget,0,12);
  for(const k of ['smokePerSecond','heatStrengthPerSecond','expansionPerSecond','shreddingPerSecond'])number(f[k],0,10000);
  const o=record(l.optics);keys(o,['enabled','opacity','brightness','reconstruction','depthMode']);bool(o.enabled);number(o.opacity,0,4);number(o.brightness,0,32);
  if(!['linear','quadratic'].includes(String(o.reconstruction))||!['historical','camera-forward'].includes(String(o.depthMode)))throw new Error('Rendu de configuration inconnu.');
  bool(l.postEmissionFusion);bool(l.sceneLights);
  const b=record(c.bundle);keys(b,['fileName','schemaVersion','bytes','sha256']);
  if(typeof b.fileName!=='string'||!/^[-a-zA-Z0-9_]{1,96}\.flame-scene$/.test(b.fileName)||b.schemaVersion!==2||typeof b.sha256!=='string'||!SHA256_HEX_PATTERN.test(b.sha256))throw new Error('Référence de bundle de configuration invalide.');
  number(b.bytes,16,600*1024*1024);if(!Number.isSafeInteger(b.bytes))throw new Error('Taille de bundle invalide.');
  return { ...structuredClone(c), camera, heldInteraction:parseHeldInteraction(c.heldInteraction) } as unknown as SceneConfiguration;
}
export function restartConfigurationSnapshot(snapshot: VolumeSceneSessionSnapshot): VolumeSceneSessionSnapshot {
  return { document: { ...structuredClone(snapshot.document), simulationTime:0,timelineClearTriggered:false,fieldMigrationMode:'reset',
    controls:{...snapshot.document.controls,paused:true},
    emitters:snapshot.document.emitters.map(e=>{const author=structuredClone(e);delete author.materialVfxState;return {...author,timelineIgniteTriggered:false,timelineExtinguishTriggered:false,
      lifecycle:e.settings.timelineEnabled||e.lifecycle==='off'?'off':'burning',envelope:e.settings.timelineEnabled||e.lifecycle==='off'?0:1};}) },assets:snapshot.assets };
}
export async function createSceneConfiguration(snapshot: VolumeSceneSessionSnapshot, look: SceneConfigurationLook, heldInteraction: InteractionStrokeV1 | null = null) {
  if(!snapshot.cameraPose)throw new Error('Caméra absente de la configuration.');
  const bundle=await encodeVolumeSceneBundle(restartConfigurationSnapshot(snapshot),{includeFields:false});
  const config=parseSceneConfiguration({kind:SCENE_CONFIGURATION_KIND,schemaVersion:1,runtimeContract:CONFIGURATION_RUNTIME_CONTRACT,sourcePolicy:CONFIGURATION_SOURCE_POLICY,
    appVersion:snapshot.document.appVersion,camera:snapshot.cameraPose,look,
    heldInteraction:heldInteraction?{...structuredClone(heldInteraction),startedAtSimulationTime:0}:null,
    bundle:{fileName:'scene.flame-scene',schemaVersion:2,bytes:bundle.size,sha256:await sha256Hex(bundle)}});
  const json=new Blob([JSON.stringify(config,null,2)+'\n'],{type:'application/json'});
  if(json.size>MAX_CONFIGURATION_BYTES)throw new Error('Configuration trop volumineuse.');
  return {configuration:config,json,bundle,jsonFileName:'flame-lab.config.json',bundleFileName:config.bundle.fileName};
}
/** All validation occurs before a caller may allocate a GPU engine or mutate an asset store. */
export async function decodeSceneConfiguration(json: Blob, bundle: Blob, defaultControls: VolumeControls) {
  if(json.size>MAX_CONFIGURATION_BYTES)throw new Error('Configuration trop volumineuse.');
  const configuration=parseSceneConfiguration(JSON.parse(await json.text()));
  if(bundle.size!==configuration.bundle.bytes||await sha256Hex(bundle)!==configuration.bundle.sha256)throw new Error('Bundle de configuration absent, tronqué ou corrompu.');
  const prefix=await bundle.slice(0,16).arrayBuffer();if(prefix.byteLength!==16||new DataView(prefix).getUint32(8,true)!==2)throw new Error('Version de bundle de configuration incompatible.');
  const snapshot=await decodeVolumeSceneBundle(bundle,defaultControls);
  if(snapshot.fields||snapshot.woodVfx||snapshot.visualFloorStain||snapshot.document.emitters.some(e=>e.materialVfxState!==undefined)||snapshot.document.simulationTime!==0||!snapshot.document.controls.paused||snapshot.document.fieldMigrationMode!=='reset'||snapshot.document.timelineClearTriggered)throw new Error('La configuration ne contient pas un redémarrage de recette.');
  if(snapshot.document.appVersion!==configuration.appVersion||snapshot.document.emitters.some(e=>e.timelineIgniteTriggered||e.timelineExtinguishTriggered||e.envelope!==(e.settings.timelineEnabled||e.lifecycle==='off'?0:1)||e.settings.timelineEnabled&&e.lifecycle!=='off'))throw new Error('État transitoire de source incompatible avec la recette.');
  const id=configuration.heldInteraction?.targetEmitterId;if(id&&!snapshot.document.emitters.some(e=>e.id===id))throw new Error('Émetteur de source interactive absent.');
  snapshot.cameraPose=configuration.camera;
  return {configuration,snapshot};
}
