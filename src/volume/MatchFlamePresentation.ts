import * as THREE from 'three/webgpu';
import { MATCH_FLAME_SCALE, type MatchInteractionState } from '../interactions/matchProximity.ts';
import { flickerGain } from './flameFlicker.ts';

interface MatchAtlas {
  options: { frameCount: number; columns: number; fps: number };
  worldSize: [number, number]; anchor: [number, number];
}
function parseAtlas(value: unknown): MatchAtlas {
  const v = value as Partial<MatchAtlas> & {method?: unknown; matchScale?: unknown};
  if (v?.method !== 'candle-rendered-match-atlas-v1' || v.matchScale !== MATCH_FLAME_SCALE
    || v.options?.frameCount !== 16 || v.options.columns !== 4 || v.options.fps !== 10
    || !Array.isArray(v.worldSize) || v.worldSize.length !== 2
    || !v.worldSize.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 8)
    || !Array.isArray(v.anchor) || v.anchor.length !== 2
    || !v.anchor.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) {
    throw new Error('Atlas de flamme Allumette invalide.');
  }
  return v as unknown as MatchAtlas;
}

/** Optical cursor from the actual candle bake; no second simulation volume. */
export class MatchFlamePresentation {
  readonly group = new THREE.Group();
  readonly light = new THREE.PointLight(0xffce8e, 0, 2.4, 2);
  private readonly sprite: THREE.Sprite;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private disposed = false;
  private frame = -1;
  constructor(scene: THREE.Scene, private readonly atlas: THREE.Texture, private readonly metadata: MatchAtlas) {
    this.group.name = 'visual-match-candle-presentation-v1';
    this.group.visible = false;
    const stickGeometry = new THREE.BoxGeometry(.027, .34, .027);
    const stickMaterial = new THREE.MeshStandardMaterial({ color: 0xb78b54, roughness: .9 });
    const stick = new THREE.Mesh(stickGeometry, stickMaterial);
    stick.rotation.z = -.4; stick.position.set(-.066, -.156, 0);
    const headGeometry = new THREE.SphereGeometry(.028, 10, 6);
    const headMaterial = new THREE.MeshBasicMaterial({ color: 0xcc4b21, toneMapped: false });
    const head = new THREE.Mesh(headGeometry, headMaterial);
    const flameMaterial = new THREE.SpriteMaterial({ map: atlas, transparent: true,
      depthWrite: false, toneMapped: false, fog: false });
    this.sprite = new THREE.Sprite(flameMaterial);
    this.sprite.center.fromArray(metadata.anchor);
    this.sprite.scale.set(metadata.worldSize[0]*MATCH_FLAME_SCALE, metadata.worldSize[1]*MATCH_FLAME_SCALE, 1);
    this.light.castShadow = false;
    this.geometries.push(stickGeometry, headGeometry);
    this.materials.push(stickMaterial, headMaterial, flameMaterial);
    this.group.add(stick, head, this.sprite, this.light);
    scene.add(this.group);
  }
  update(state: MatchInteractionState | null, simulationTime: number): void {
    if (this.disposed) return;
    this.group.visible = Boolean(state?.point);
    if (!state?.point) { this.light.intensity = 0; return; }
    this.group.position.fromArray(state.point);
    const frame = Math.floor(Math.max(0, simulationTime-state.startedAt)*this.metadata.options.fps)
      % this.metadata.options.frameCount;
    if (frame !== this.frame) {
      this.atlas.repeat.set(.25, .25);
      this.atlas.offset.set((frame%4)/4, 1-(Math.floor(frame/4)+1)/4);
      this.frame = frame;
    }
    this.light.intensity = .7*flickerGain(simulationTime, 0, .6).gain;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.group.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.atlas.dispose();
  }
}

export async function loadMatchFlamePresentation(scene: THREE.Scene, alive: () => boolean): Promise<MatchFlamePresentation> {
  const response = await fetch('/interaction-vfx/match-candle-v1.json');
  if (!response.ok) throw new Error('La flamme de l’Allumette n’a pas pu être chargée.');
  const metadata = parseAtlas(await response.json());
  const texture = await new THREE.TextureLoader().loadAsync('/interaction-vfx/match-candle-v1.png');
  if (!alive()) { texture.dispose(); throw new DOMException('Préparation de l’Allumette annulée.', 'AbortError'); }
  texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter;
  return new MatchFlamePresentation(scene, texture, metadata);
}
