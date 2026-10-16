import type { VolumeControls, VolumeSceneDocument } from '../types';
import { sanitizeVolumeSceneDocument, VOLUME_SCENE_SCHEMA_VERSION } from '../scene/sceneDocument';
import type { LookImageCameraState, LookImageCanvasState } from '../diagnostics/lookImageComparison';

export const TAKE_COMPARISON_METHOD = 'paused-scene-takes-image-comparison-v1' as const;
export const TAKE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const TAKE_REPORT_MAX_BYTES = 2 * 1024 * 1024;
export const TAKE_CAPTURE_OPTIONS = {
  raySteps: 96, renderScale: 1, denoise: false, seed: 0x464c,
  still: { width: 640, height: 360, framing: 'contain', background: 'solid', backgroundColor: '#050508' },
} as const;
export interface TakeBuild { method: 'flame-lab-build-identity-v1'; sourceSha256: string; recipeSha256: string; buildId: string; buildNonce: string; }
export interface SceneTake {
  schemaVersion: 1;
  method: typeof TAKE_COMPARISON_METHOD;
  label: string;
  capturedAt: string;
  document: VolumeSceneDocument;
  build: TakeBuild | null;
  camera: LookImageCameraState;
  canvas: LookImageCanvasState;
  image: { fileName: 'a.png' | 'b.png'; bytes: number; sha256: string; width: 640; height: 360 };
  protocol: typeof TAKE_CAPTURE_OPTIONS;
  statePolicy: 'images-and-logical-settings-not-a-simulation-checkpoint';
}
export interface SceneTakePair {
  schemaVersion: 1;
  method: typeof TAKE_COMPARISON_METHOD;
  a: SceneTake;
  b: SceneTake;
}
export interface TakeDifference { path: string; a: string; b: string; }
export function canonicalTakeValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalTakeValue).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${canonicalTakeValue(v)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
const invalid = (): never => { throw new Error('Prise invalide ou hors limites.'); };
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const record = (x: unknown): x is Record<string,unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
export function parseSceneTake(value: unknown, defaults: VolumeControls): SceneTake {
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > TAKE_REPORT_MAX_BYTES) return invalid();
  if (!record(value) || value.schemaVersion !== 1 || value.method !== TAKE_COMPARISON_METHOD
    || value.statePolicy !== 'images-and-logical-settings-not-a-simulation-checkpoint'
    || typeof value.label !== 'string' || !value.label.trim() || value.label.length > 80
    || typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt))
    || canonicalTakeValue(value.protocol) !== canonicalTakeValue(TAKE_CAPTURE_OPTIONS)) return invalid();
  const raw = value.document;
  if (!record(raw) || raw.schemaVersion !== VOLUME_SCENE_SCHEMA_VERSION || !finite(raw.simulationTime) || raw.simulationTime < 0
    || !record(raw.controls) || raw.controls.paused !== true) return invalid();
  const document = sanitizeVolumeSceneDocument(raw, defaults);
  if (canonicalTakeValue(raw) !== canonicalTakeValue(document)) return invalid();
  const build = value.build;
  if (build !== null && (!record(build) || build.method !== 'flame-lab-build-identity-v1' || typeof build.buildNonce !== 'string' || build.buildNonce.length > 80
    || !['sourceSha256','recipeSha256','buildId'].every(key=>typeof build[key]==='string' && /^[a-f0-9]{64}$/.test(build[key] as string)))) return invalid();
  const image = value.image, camera = value.camera, canvas = value.canvas;
  if (!record(image) || !['a.png','b.png'].includes(String(image.fileName)) || !Number.isSafeInteger(image.bytes)
    || (image.bytes as number) <= 0 || (image.bytes as number) > TAKE_IMAGE_MAX_BYTES
    || typeof image.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(image.sha256) || image.width !== 640 || image.height !== 360) return invalid();
  if (!record(camera) || camera.projection !== 'perspective' || !['position','target'].every(key=>Array.isArray(camera[key]) && (camera[key] as unknown[]).length===3 && (camera[key] as unknown[]).every(finite))
    || !finite(camera.fovOrSize) || camera.fovOrSize <= 0 || camera.fovOrSize >= 180 || !finite(camera.near) || camera.near <= 0 || !finite(camera.far) || camera.far <= camera.near) return invalid();
  if (!record(canvas) || !Number.isSafeInteger(canvas.width) || (canvas.width as number)<1 || (canvas.width as number)>16384
    || !Number.isSafeInteger(canvas.height) || (canvas.height as number)<1 || (canvas.height as number)>16384 || !finite(canvas.devicePixelRatio) || canvas.devicePixelRatio<=0 || canvas.devicePixelRatio>8) return invalid();
  return JSON.parse(JSON.stringify({ schemaVersion:1, method:TAKE_COMPARISON_METHOD, label:value.label.trim(), capturedAt:value.capturedAt,
    document, build, camera, canvas, image, protocol:TAKE_CAPTURE_OPTIONS, statePolicy:value.statePolicy })) as SceneTake;
}
export function parseSceneTakePair(text: string, defaults: VolumeControls): SceneTakePair {
  if (new TextEncoder().encode(text).byteLength > TAKE_REPORT_MAX_BYTES) return invalid();
  const value: unknown = JSON.parse(text);
  if (!record(value) || value.schemaVersion !== 1 || value.method !== TAKE_COMPARISON_METHOD) return invalid();
  const a=parseSceneTake(value.a,defaults),b=parseSceneTake(value.b,defaults);
  if (a.image.fileName!=='a.png' || b.image.fileName!=='b.png') return invalid();
  return {schemaVersion:1,method:TAKE_COMPARISON_METHOD,a,b};
}
export function serializeSceneTakePair(a: SceneTake, b: SceneTake, defaults: VolumeControls): { pair: SceneTakePair; text: string } {
  const pair = parseSceneTakePair(JSON.stringify({ schemaVersion: 1, method: TAKE_COMPARISON_METHOD, a, b }), defaults);
  const text = JSON.stringify(pair) + '\n';
  if (new TextEncoder().encode(text).byteLength > TAKE_REPORT_MAX_BYTES) return invalid();
  return { pair, text };
}
export function takeDocumentFingerprint(document: VolumeSceneDocument): string {
  const {savedAt:_timestamp,...logical}=document;
  return canonicalTakeValue(logical);
}
export function compareSceneTakes(a: SceneTake, b: SceneTake) {
  const differences: TakeDifference[]=[];
  const visit=(x: unknown,y: unknown,path:string):void=>{
    if(canonicalTakeValue(x)===canonicalTakeValue(y))return;
    if(record(x)&&record(y)){for(const key of [...new Set([...Object.keys(x),...Object.keys(y)])].sort())visit(x[key],y[key],path?`${path}.${key}`:key);return;}
    if(Array.isArray(x)&&Array.isArray(y)&&x.length===y.length){x.forEach((v,i)=>visit(v,y[i],`${path}[${i}]`));return;}
    differences.push({path,a:canonicalTakeValue(x),b:canonicalTakeValue(y)});
  };
  const {savedAt:_a,simulationTime:_ta,...da}=a.document;
  const {savedAt:_b,simulationTime:_tb,...db}=b.document;
  visit(da,db,'');
  return {differences, sameTime:Math.abs(a.document.simulationTime-b.document.simulationTime)<=1e-9,
    sameCamera:canonicalTakeValue(a.camera)===canonicalTakeValue(b.camera), sameCanvas:canonicalTakeValue(a.canvas)===canonicalTakeValue(b.canvas),
    sameBuild:canonicalTakeValue(a.build)===canonicalTakeValue(b.build),
    sameProfile:a.document.quality===b.document.quality, sameProtocol:canonicalTakeValue(a.protocol)===canonicalTakeValue(b.protocol)};
}
