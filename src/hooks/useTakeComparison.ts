import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { RuntimeStatus, VolumeControls } from '../types';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { VolumeOperationController } from './useVolumeOperationController';
import { TAKE_CAPTURE_OPTIONS, TAKE_COMPARISON_METHOD, TAKE_IMAGE_MAX_BYTES, parseSceneTake, serializeSceneTakePair, takeDocumentFingerprint, compareSceneTakes, canonicalTakeValue, type SceneTake } from '../workbench/takeComparison';
import { createStoredZip } from '../volume/pngSequenceArchive';
import { downloadBlob } from '../utils/downloadBlob';

type Slot = 'a' | 'b';
export interface TakeView { metadata: SceneTake; url: string; }
export interface TakeComparisonController {
  open: boolean; busy: boolean; error: string | null; disabledReason: string | null;
  a: TakeView | null; b: TakeView | null;
  show(): void; close(): void; capture(slot:Slot): void; rename(slot:Slot,label:string): void;
  clear(slot:Slot): void; matchCameraA(): void; download(): void;
}
export function useTakeComparison(input:{isVolume:boolean;status:RuntimeStatus;volumeControls:VolumeControls;operations:VolumeOperationController;viewportRef:MutableRefObject<VolumeFireViewportHandle|null>}):TakeComparisonController {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [slots,setSlots]=useState<Record<Slot,TakeView|null>>({a:null,b:null});
  const resources=useRef<Record<Slot,{blob:Blob;url:string}|null>>({a:null,b:null});
  const revision=useRef(0),mounted=useRef(true),exportAbort=useRef<AbortController|null>(null);
  const captureActive=useRef(false),trigger=useRef<HTMLElement|null>(null);
  useEffect(()=>{if(!open&&trigger.current){const target=trigger.current?.isConnected?trigger.current:document.querySelector<HTMLElement>('.workbench-app-bar button');target?.focus({preventScroll:true});}},[open]);
  const release=(slot:Slot)=>{const previous=resources.current[slot];if(previous)URL.revokeObjectURL(previous.url);resources.current[slot]=null;};
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;revision.current++;exportAbort.current?.abort();for(const slot of ['a','b'] as const){const previous=resources.current[slot];if(previous)URL.revokeObjectURL(previous.url);resources.current[slot]=null;}};},[]);
  useEffect(()=>{if(!input.isVolume){revision.current++;exportAbort.current?.abort();setOpen(false);}},[input.isVolume]);
  const disabledReason=!input.isVolume?'Les prises nécessitent Volume 3D.':input.status.phase!=='ready'?'Le volume est en préparation.':input.operations.busy.any||busy?'Une opération est en cours.':!input.volumeControls.paused?'Mettez la simulation en pause pour capturer cet instant.':null;
  const close=()=>{revision.current++;exportAbort.current?.abort();setOpen(false);setError(null);};
  const capture=(slot:Slot)=>{
    if(disabledReason||captureActive.current)return;
    const viewport=input.viewportRef.current;if(!viewport?.isReady())return;
    const token=input.operations.tryBegin('look-comparison');if(!token)return;
    const version=++revision.current;captureActive.current=true;setBusy(true);setError(null);
    void (async()=>{
      const view=viewport.getLookComparisonView();if(!view)throw new Error('Caméra indisponible.');
      const before=await viewport.captureSceneSnapshot({includeFields:false,fieldMigrationMode:'reset'});
      if(!before.document.controls.paused)throw new Error('La simulation doit rester en pause.');
      const image=await viewport.captureHighQualityFrameBlob(TAKE_CAPTURE_OPTIONS);
      if(image.blob.size>TAKE_IMAGE_MAX_BYTES)throw new Error('La prise dépasse la limite de 2 Mio.');
      const after=await viewport.captureSceneSnapshot({includeFields:false,fieldMigrationMode:'reset'});
      const finalView=viewport.getLookComparisonView();
      if(takeDocumentFingerprint(before.document)!==takeDocumentFingerprint(after.document)||canonicalTakeValue(view)!==canonicalTakeValue(finalView))throw new Error('La scène ou la caméra a changé pendant la capture ; prise écartée.');
      const bytes=await image.blob.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
      const metadata=parseSceneTake({schemaVersion:1,method:TAKE_COMPARISON_METHOD,label:slots[slot]?.metadata.label??`Prise ${slot.toUpperCase()}`,capturedAt:new Date().toISOString(),
        document:before.document,build:window.__FLAME_LAB_BUILD_IDENTITY__??null,camera:view.camera,canvas:view.canvas,image:{fileName:`${slot}.png`,bytes:image.blob.size,sha256:hash,width:640,height:360},
        protocol:TAKE_CAPTURE_OPTIONS,statePolicy:'images-and-logical-settings-not-a-simulation-checkpoint'},input.volumeControls);
      if(!mounted.current||version!==revision.current||input.viewportRef.current!==viewport)return;
      const url=URL.createObjectURL(image.blob);release(slot);resources.current[slot]={blob:image.blob,url};
      setSlots(current=>({...current,[slot]:{metadata,url}}));
    })().catch(reason=>{if(mounted.current&&version===revision.current)setError(reason instanceof Error?reason.message:'Capture impossible.');})
      .finally(()=>{input.operations.finish(token);captureActive.current=false;if(mounted.current)setBusy(false);});
  };
  const download=()=>{
    if(busy||captureActive.current||exportAbort.current||!slots.a||!slots.b)return;
    const a=resources.current.a,b=resources.current.b;if(!a||!b)return;
    let prepared: ReturnType<typeof serializeSceneTakePair>;
    try { prepared=serializeSceneTakePair(slots.a.metadata,slots.b.metadata,input.volumeControls); }
    catch (reason) { setError(reason instanceof Error?reason.message:'Rapport hors limites.'); return; }
    const {pair,text}=prepared;
    const controller=new AbortController(),version=++revision.current;exportAbort.current=controller;setBusy(true);setError(null);
    const comparison=compareSceneTakes(pair.a,pair.b);
    void createStoredZip([{fileName:'takes.json',blob:new Blob([text],{type:'application/json'})},
      {fileName:'comparison.json',blob:new Blob([JSON.stringify(comparison,null,2)+'\n'],{type:'application/json'})},
      {fileName:'a.png',blob:a.blob},{fileName:'b.png',blob:b.blob}],controller.signal)
      .then(blob=>{if(mounted.current&&version===revision.current&&!controller.signal.aborted)downloadBlob(blob,'flame-lab-takes.zip');})
      .catch(reason=>{if(mounted.current&&version===revision.current&&!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Export impossible.');})
      .finally(()=>{if(exportAbort.current===controller)exportAbort.current=null;if(mounted.current)setBusy(false);});
  };
  return {open,busy,error,disabledReason,a:slots.a,b:slots.b,show:()=>{trigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setError(null);setOpen(true);},close,capture,download,
    rename:(slot,label)=>{const clean=label.trim();if(busy||captureActive.current||exportAbort.current||!clean||clean.length>80)return;setSlots(current=>{const take=current[slot];return take?{...current,[slot]:{...take,metadata:{...take.metadata,label:clean}}}:current;});},
    clear:slot=>{if(busy||captureActive.current||exportAbort.current)return;release(slot);setSlots(current=>({...current,[slot]:null}));},
    matchCameraA:()=>{if(disabledReason||captureActive.current||exportAbort.current||!slots.a)return;const c=slots.a.metadata.camera;input.viewportRef.current?.applyCameraPose({position:c.position,target:c.target,fov:c.fovOrSize,freeFly:false});},
  };
}
