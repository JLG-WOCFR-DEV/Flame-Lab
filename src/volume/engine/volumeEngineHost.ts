/**
 * Typed host surface for Volume3D render ops (T5.1 pilot).
 * Declares the engine members that `volumeRenderOps` reads or writes.
 * Other mixins stay on `@ts-nocheck` until their own tranche.
 */
import type { Texture, Vector3 } from 'three';
import type * as THREE from 'three/webgpu';
import type { VolumeControls, VolumeDebugView, VolumeSliceAxis } from '../../types';
import type { VolumeQualityProfile } from '../quality';
import type { FlameVolumeMaterial } from '../render/FlameVolumetricLightingModel';

/**
 * Shared TSL stand-in. `ReturnType<typeof float>` is too narrow: r185 types
 * float/vec/pass as incompatible generics, which is unusable for this graph.
 * One alias beats scattered `any`.
 */
export type TslNode = any;

export type TslUniform = TslNode;
export type TslTexture3DNode = TslNode;
export type TslPassNode = TslNode;
export type TslBloomNode = TslNode;

/** Fields the mixin writes that the nocheck material class does not declare. */
export type FlameVolumeMaterialHost = FlameVolumeMaterial & {
  steps: number;
  offsetNode: TslNode;
  scatteringNode: TslNode;
  scatteringEmissiveNode: TslNode;
  flameCompositeMode: 'legacy' | 'transmittance';
  depthNode: TslNode | null;
};

export interface VolumeRenderEmitterRecord {
  pointLight: THREE.Light;
}

export interface VolumeRenderHost {
  profile: VolumeQualityProfile;
  controlsSnapshot: VolumeControls;
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  textures: Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  volumeCenter: Vector3;
  volumeWorldSize: Vector3;
  gridX: number;
  gridY: number;
  gridZ: number;
  keyLight: THREE.Light;
  emitters: Map<string, VolumeRenderEmitterRecord>;

  velocityA: THREE.Texture;
  pressureA: THREE.Texture;
  divergence: THREE.Texture;
  curlNoise: THREE.Texture;
  dyeReadNode: TslTexture3DNode;
  coarseDensityNode: TslTexture3DNode | null;
  solidFieldNode: TslTexture3DNode | null;
  solidGeometryFieldNode: TslTexture3DNode | null;
  solidApertureFieldNode: TslTexture3DNode;

  blackbodyLutTexture: THREE.DataTexture | null;
  blueNoiseTexture: THREE.DataTexture | null;
  volumeMaterial: FlameVolumeMaterialHost | null;
  volumeMesh: THREE.Mesh | null;
  volumeShadowMesh: THREE.Mesh | null;
  renderPipeline: THREE.RenderPipeline | null;
  scenePass: TslPassNode | null;
  volumePass: TslPassNode | null;
  blurredVolumePass: TslNode | null;
  bloomPass: TslBloomNode | undefined;
  temporalPass: TslNode | undefined;
  sharpenPass: TslNode | undefined;
  lastPostState: string;

  uVolumeCenter: TslNode;
  uVolumeWorldSize: TslNode;
  uVolumeEdgeSoftness: TslNode;
  uVolumeDiagonal: TslNode;
  uCoarseEmptyThreshold: TslNode;
  uEmptySpaceDensityDetail: TslNode;
  uEmptySpaceDensityScatter: TslNode;
  uEmptySpaceDensityEmissive: TslNode;
  uRenderFrameIndex: TslNode;
  uKeyLightPosition: TslNode;
  uShadowAbsorption: TslNode;
  uShadowAmbient: TslNode;
  uMultiScattering: TslNode;
  uPowderStrength: TslNode;
  uAsymmetry: TslNode;
  uFireEndColor: TslNode;
  uFireMidColor: TslNode;
  uFireStartColor: TslNode;
  uFireBlackbodyTemperature: TslNode;
  uFireBlackbodyMix: TslNode;
  uFireIntensity: TslNode;
  uFireGlowSpread: TslNode;
  uSaturation: TslNode;
  uFireHue: TslNode;
  uDenoiseStrength: TslUniform;
  uSlicePosition: TslNode;
  uCollisionCurrentToReference: TslNode;
  uCollisionReferenceToCurrent: TslNode;
  uCollisionMotionEnabled: TslNode;
  uDiagnosticGain: TslNode;
  uToneContrast: TslNode;
  uToneLift: TslNode;
}

export type VolumeRenderOpsCtor = { prototype: object };

export type { VolumeControls, VolumeDebugView, VolumeSliceAxis };
