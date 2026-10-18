import type * as THREE from 'three/webgpu';
import { VOLUMETRIC_LAYER } from './volumeEngineConstants.ts';
export interface SharedVolumeContext {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  cameraTarget?: THREE.Vector3;
}
/** The caller owns the renderer, device, camera, animation loop; layer 10 is reserved for the volume. */
export function assertSharedVolumeContext(context: SharedVolumeContext, device: GPUDevice, canvas: HTMLCanvasElement): void {
  const backend = context.renderer.backend as unknown as { device?: GPUDevice; isWebGPUBackend?: boolean; destroyAttribute?: unknown };
  if (!context.renderer.initialized || backend.device !== device || !backend.isWebGPUBackend || typeof backend.destroyAttribute !== 'function' || context.renderer.domElement !== canvas
    || !context.scene.isScene || !context.camera.isPerspectiveCamera) throw new Error('Le contexte Three.js partagé doit être initialisé avec le même canvas et GPUDevice WebGPU.');
  context.scene.updateWorldMatrix(true, false);
  if (context.scene.matrixWorld.elements.some((v,i) => v !== (i % 5 === 0 ? 1 : 0))) throw new Error('Le domaine Flame Lab exige une scène hôte sans transformation globale.');
  let occupied = false;
  context.scene.traverse(object => { if (object.layers.isEnabled(VOLUMETRIC_LAYER)) occupied = true; });
  if (occupied) throw new Error(`Le layer ${VOLUMETRIC_LAYER} est réservé au volume Flame Lab.`);
}

interface DeviceLossState {
  gpuDeviceLost: boolean;
  lookComparisonCaptureInProgress: boolean;
  lookComparisonEngineLock: boolean;
  lookComparisonInvalidated: string | null;
}
const deviceObservers = new WeakMap<GPUDevice, Set<WeakRef<DeviceLossState>>>();
/** A persistent shared device must not retain every previously disposed engine. */
export function observeVolumeDeviceLoss(device: GPUDevice, host: DeviceLossState): () => void {
  let observers = deviceObservers.get(device);
  if (!observers) {
    observers = new Set(); deviceObservers.set(device, observers);
    const active = observers;
    void device.lost.then(info => {
      for (const reference of active) {
        const state = reference.deref(); if (!state) continue;
        state.gpuDeviceLost = true;
        if (state.lookComparisonCaptureInProgress || state.lookComparisonEngineLock) state.lookComparisonInvalidated = info.reason === 'destroyed' ? 'dispose' : 'device-lost';
      }
      active.clear(); deviceObservers.delete(device);
    });
  }
  const reference = new WeakRef(host); observers.add(reference);
  return () => { observers.delete(reference); };
}
