/** First-party ZIP store writer. PNG already compresses its pixels. Explicit export only.
 * Format reference: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
 */
import type { DeterministicBakeSidecar } from './deterministicBake';
import {parsePngAlphaMethod} from './deterministicBake.ts';
export const PNG_SEQUENCE_METHOD = 'deterministic-png-alpha-sequence-zip-v1' as const;
export const MAX_PNG_SEQUENCE_BYTES = 256 * 1024 * 1024;
export const MAX_PNG_SEQUENCE_ENTRIES = 258;
export interface PngSequenceFrame { fileName: string; blob: Blob; }
export interface PngSequenceManifest {
  schemaVersion: 1;
  method: typeof PNG_SEQUENCE_METHOD;
  alphaMethod: DeterministicBakeSidecar['alphaMethod'];
  applicationVersion: string;
  generatedAt: string;
  frameSize: readonly [number, number];
  fps: number;
  frameCount: number;
  durationSeconds: number;
  capturedTimeRange: readonly [number, number];
  camera: DeterministicBakeSidecar['camera'];
  effectiveQuality: DeterministicBakeSidecar['effectiveQuality'];
  controlsFingerprint: string;
  seed: number;
  transientLifetimePolicy: 'not-a-simulation-checkpoint';
  frames: Array<DeterministicBakeSidecar['frames'][number] & {fileName: string}>;
}
export function pngSequenceFrameName(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= 256) throw new Error('Numéro d’image de séquence invalide.');
  return `frames/flame_${String(index + 1).padStart(4, '0')}.png`;
}
export function createPngSequenceManifest(sidecar: DeterministicBakeSidecar): PngSequenceManifest {
  if(sidecar.frames.length<1||sidecar.frames.length>256||sidecar.frames.length!==sidecar.options.frameCount)throw new Error('Calendrier de séquence invalide.');
  return {schemaVersion:1,method:PNG_SEQUENCE_METHOD,alphaMethod:parsePngAlphaMethod(sidecar.alphaMethod),
    applicationVersion:sidecar.applicationVersion,generatedAt:sidecar.generatedAt,
    frameSize:[...sidecar.frameSize],fps:sidecar.options.fps,frameCount:sidecar.frames.length,
    durationSeconds:sidecar.frames.length/sidecar.options.fps,
    capturedTimeRange:[sidecar.frames[0].simulationTime,sidecar.frames.at(-1)!.simulationTime],
    camera:sidecar.camera,effectiveQuality:sidecar.effectiveQuality,controlsFingerprint:sidecar.controlsFingerprint,
    seed:sidecar.options.seed,transientLifetimePolicy:'not-a-simulation-checkpoint',
    frames:sidecar.frames.map(frame=>({...frame,fileName:pngSequenceFrameName(frame.index)}))};
}
const crcTable = Uint32Array.from({length:256},(_,index)=>{
  let value=index;for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;return value>>>0;
});
function active(signal?: AbortSignal): void { if(signal?.aborted)throw new DOMException('Export annulé.','AbortError'); }
async function blobCrc32(blob: Blob, signal?: AbortSignal): Promise<number> {
  const reader=blob.stream().getReader();let crc=0xffffffff,processed=0;
  try {while(true){active(signal);const {done,value}=await reader.read();active(signal);if(done)break;
    for(const byte of value)crc=crcTable[(crc^byte)&255]^(crc>>>8);
    processed+=value.length;if(processed>=1024*1024){processed=0;await new Promise(resolve=>setTimeout(resolve,0));}
  }return (crc^0xffffffff)>>>0;}
  finally {await reader.cancel();reader.releaseLock();}
}
function header(size: number) { const bytes=new ArrayBuffer(size);return {bytes,view:new DataView(bytes)}; }
export async function createStoredZip(entries: readonly PngSequenceFrame[], signal?: AbortSignal): Promise<Blob> {
  active(signal);
  if(entries.length<1||entries.length>MAX_PNG_SEQUENCE_ENTRIES)throw new Error('Nombre de fichiers ZIP hors limites.');
  const names=new Set<string>();let expectedBytes=22;
  for(const entry of entries){
    if(entry.fileName.length>240||!Number.isSafeInteger(entry.blob.size)||entry.blob.size<0||!/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(entry.fileName)||entry.fileName.split('/').some(s=>!s||s==='.'||s==='..')||names.has(entry.fileName))throw new Error('Nom de fichier ZIP invalide ou dupliqué.');
    names.add(entry.fileName);expectedBytes+=entry.blob.size+76+2*entry.fileName.length;
    if(expectedBytes>MAX_PNG_SEQUENCE_BYTES)throw new Error('La séquence dépasse la limite de 256 Mio. Réduisez le nombre d’images ou la taille du viewport.');
  }
  const local: BlobPart[]=[],central: BlobPart[]=[];let offset=0,centralSize=0;
  for(const entry of entries){
    active(signal);const name=new TextEncoder().encode(entry.fileName),crc=await blobCrc32(entry.blob,signal);
    const h=header(30),v=h.view;v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);
    v.setUint32(14,crc,true);v.setUint32(18,entry.blob.size,true);v.setUint32(22,entry.blob.size,true);v.setUint16(26,name.length,true);
    const d=header(46),w=d.view;w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,0x21,true);
    w.setUint32(16,crc,true);w.setUint32(20,entry.blob.size,true);w.setUint32(24,entry.blob.size,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);
    local.push(h.bytes,name.buffer,entry.blob);central.push(d.bytes,name.buffer);
    offset+=30+name.length+entry.blob.size;centralSize+=46+name.length;
  }
  active(signal);const end=header(22),v=end.view;v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
  return new Blob([...local,...central,end.bytes],{type:'application/zip'});
}
export async function createPngSequenceArchive(sidecar: DeterministicBakeSidecar,frames: readonly PngSequenceFrame[],signal?: AbortSignal) {
  if(frames.length!==sidecar.frames.length||frames.some((f,i)=>f.fileName!==pngSequenceFrameName(i)))throw new Error('La séquence d’images est incomplète.');
  const manifest=createPngSequenceManifest(sidecar);
  const alphaDescription=sidecar.alphaMethod==='scene-coverage-transmittance-max-emission-v1'
    ? 'L’alpha combine couverture de scène, transmittance du volume et support de la lumière émissive en PNG LDR.'
    : 'Le fond transparent est estimé depuis une plaque noire.';
  const readme='Flame Lab — séquence PNG\n\nImporter frames/flame_0001.png comme séquence d’images.\nLa cadence, les dimensions et les temps simulés figurent dans sequence.json.\n'+alphaDescription+' Ce fichier ne contient pas les champs de simulation.\n';
  const blob=await createStoredZip([
    {fileName:'sequence.json',blob:new Blob([JSON.stringify(manifest,null,2)+'\n'],{type:'application/json'})},
    {fileName:'README.txt',blob:new Blob([readme],{type:'text/plain;charset=utf-8'})},...frames],signal);
  return {blob,manifest};
}
