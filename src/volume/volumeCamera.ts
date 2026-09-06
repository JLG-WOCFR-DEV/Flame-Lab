/**
 * Default Volume3D framing + free navigation (Orbit truck / free-fly).
 *
 * Keyboard (physical codes, AZERTY + QWERTY):
 * - Forward: W (QWERTY) or Z (AZERTY)
 * - Back: S
 * - Left: A (QWERTY), Q (AZERTY), or ←
 * - Right: D or →  (classic ZQSD / WASD)
 * - Up (height): R or PageUp (E secondary)
 * - Down (height): F or PageDown (C secondary)
 * - Boost: Shift (with another move key)
 * - Toggle free-fly: V
 *
 * Space is free (play/pause). Debug-view cycle lives on N in the workbench
 * so D stays available for strafe right after backend/mode switches.
 *
 * Free-fly moves along the camera look axes and re-anchors the orbit target.
 * Orbit truck moves camera and target together for inspect framing.
 */

import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';

/** Matches `VOLUME_FLOOR_Y` in domain.ts — floor plane of the volume domain. */
export const VOLUME_CAMERA_FLOOR_Y = 0.8;

/**
 * Static fallback framing for ground-flame on 16:9.
 * Prefer `computeVolumeHomeCamera()` once domain metrics are known.
 *
 * Hero shot: side-on, low look-at at the plume foot, close enough that the
 * fire fills the frame (previous far/high framing left only the tip visible).
 */
export const DEFAULT_VOLUME_CAMERA = {
  /** ~45° azimuth, low elevation, close side view of the base. */
  position: [8.6, 1.55, 9.4] as const,
  /** Near domain floor (0.8) so the flame base sits mid-frame, not the tip. */
  target: [0, 1.05, 0] as const,
  fov: 48,
  near: 0.1,
  far: 140,
  /** Allow approaching the plume; polar angle clamp forbids under-floor views. */
  minDistance: 0.65,
  maxDistance: 64,
  dampingFactor: 0.07,
} as const;

/** Compact legend for continuous HUD (always visible in the viewport). */
export const VOLUME_CAMERA_SHORTCUTS = [
  { keys: 'Z/W S Q/A D ←→', label: 'Déplacer' },
  { keys: 'R/F · PgUp/PgDn', label: 'Hauteur' },
  { keys: 'V', label: 'Vol libre' },
  { keys: '1 2 3', label: 'Vues A B C' },
  { keys: '⇧', label: 'Boost' },
  { keys: 'N', label: 'Debug' },
  { keys: 'Espace', label: 'Pause' },
] as const;

export interface VolumeHomeDomainHint {
  centerX?: number;
  centerZ?: number;
  bottomY?: number;
  height?: number;
  width?: number;
  depth?: number;
}

/** Cached world AABB of the selected emitter — never computed via setFromObject here. */
/** Serializable orbit pose — numbers only, no Three objects. */
export interface VolumeCameraPose {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  freeFly: boolean;
}

export interface VolumeHomeEmitterHint {
  centerX: number;
  centerY: number;
  centerZ: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export function isUsableHomeEmitter(
  emitter?: VolumeHomeEmitterHint | null,
): emitter is VolumeHomeEmitterHint {
  if (!emitter) return false;
  const values = [
    emitter.centerX, emitter.centerY, emitter.centerZ,
    emitter.sizeX, emitter.sizeY, emitter.sizeZ,
  ];
  if (!values.every((value) => Number.isFinite(value))) return false;
  return Math.max(emitter.sizeX, emitter.sizeY, emitter.sizeZ) > 1e-3;
}

/**
 * Domain-aware home pose, optionally framed on a selected emitter.
 * Looks at the lower plume / emitter base, side-on — never domain mid-height.
 */
export function computeVolumeHomeCamera(
  domain?: VolumeHomeDomainHint | null,
  emitter?: VolumeHomeEmitterHint | null,
): {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  near: number;
  far: number;
  minDistance: number;
  maxDistance: number;
  dampingFactor: number;
  framedOnEmitter: boolean;
} {
  const bottomY = Number.isFinite(domain?.bottomY)
    ? Number(domain!.bottomY)
    : VOLUME_CAMERA_FLOOR_Y;
  const height = Math.max(6, Number.isFinite(domain?.height) ? Number(domain!.height) : 12);
  const width = Math.max(6, Number.isFinite(domain?.width) ? Number(domain!.width) : 12);
  const depth = Math.max(8, Number.isFinite(domain?.depth) ? Number(domain!.depth) : 24);
  const domainCx = Number.isFinite(domain?.centerX) ? Number(domain!.centerX) : 0;
  const domainCz = Number.isFinite(domain?.centerZ) ? Number(domain!.centerZ) : 0;
  const azimuth = Math.PI * 0.23;

  let cx = domainCx;
  let cz = domainCz;
  let targetY = bottomY + Math.min(0.95, Math.max(0.4, height * 0.055));
  let planRadius = Math.max(7.2, Math.hypot(width, depth) * 0.31);
  let camY = bottomY + Math.min(1.45, Math.max(0.7, height * 0.075));
  let framedOnEmitter = false;

  if (isUsableHomeEmitter(emitter)) {
    framedOnEmitter = true;
    const sizeX = Math.max(0.35, emitter.sizeX);
    const sizeY = Math.max(0.35, emitter.sizeY);
    const sizeZ = Math.max(0.35, emitter.sizeZ);
    cx = emitter.centerX;
    cz = emitter.centerZ;
    const baseY = emitter.centerY - Math.min(0.85, Math.max(0.2, sizeY * 0.28));
    targetY = Math.max(bottomY + 0.18, baseY + Math.min(0.55, sizeY * 0.12));
    planRadius = Math.max(4.2, Math.hypot(sizeX, sizeZ) * 1.45, sizeY * 1.15);
    camY = Math.max(bottomY + 0.55, targetY + Math.min(1.1, Math.max(0.45, sizeY * 0.22)));
  }

  const position: [number, number, number] = [
    cx + planRadius * Math.sin(azimuth),
    camY,
    cz + planRadius * Math.cos(azimuth),
  ];
  const target: [number, number, number] = [cx, targetY, cz];

  return {
    position,
    target,
    fov: DEFAULT_VOLUME_CAMERA.fov,
    near: DEFAULT_VOLUME_CAMERA.near,
    far: DEFAULT_VOLUME_CAMERA.far,
    minDistance: DEFAULT_VOLUME_CAMERA.minDistance,
    maxDistance: Math.max(
      DEFAULT_VOLUME_CAMERA.maxDistance,
      Math.hypot(width, height, depth) * 1.75,
    ),
    dampingFactor: DEFAULT_VOLUME_CAMERA.dampingFactor,
    framedOnEmitter,
  };
}

const FORWARD_CODES = new Set(['KeyW', 'KeyZ']);
const BACK_CODES = new Set(['KeyS']);
const LEFT_CODES = new Set(['KeyA', 'KeyQ', 'ArrowLeft']);
// KeyD is ZQSD/WASD right; debug views use KeyN in useWorkbenchChrome.
const RIGHT_CODES = new Set(['KeyD', 'ArrowRight']);
// Dedicated height: R/F + PageUp/PageDown. E/C kept as secondary. No Space (pause).
const UP_CODES = new Set(['KeyR', 'PageUp', 'KeyE']);
const DOWN_CODES = new Set(['KeyF', 'PageDown', 'KeyC']);
const BOOST_CODES = new Set(['ShiftLeft', 'ShiftRight']);
const TOGGLE_FREE_FLY = 'KeyV';

const MOVE_CODES = new Set([
  ...FORWARD_CODES,
  ...BACK_CODES,
  ...LEFT_CODES,
  ...RIGHT_CODES,
  ...UP_CODES,
  ...DOWN_CODES,
]);

export function isCameraTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const element = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = element.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (element.isContentEditable) return true;
  if (typeof element.closest === 'function') {
    return Boolean(element.closest('[contenteditable="true"], input, textarea, select'));
  }
  return false;
}

export interface VolumeOrbitControlsLike {
  target: Vector3;
  enabled: boolean;
  update: () => boolean;
}

export interface VolumeCameraNavigatorOptions {
  /** World units per second at nominal speed. */
  moveSpeed?: number;
  /** Multiplier while Shift is held with a move key. */
  boostMultiplier?: number;
}

/**
 * Soft-follow an orbit pivot toward a world point while keeping the camera
 * offset (user framing). Pure helper — no GPU side effects.
 */
export function followOrbitTarget(
  cameraPosition: Vector3,
  orbitTarget: Vector3,
  desiredTarget: Vector3,
  deltaSeconds: number,
  responsiveness = 4.5,
  deadZone = 0,
): boolean {
  if (!(deltaSeconds > 0)) return false;
  const distanceSq = orbitTarget.distanceToSquared(desiredTarget);
  const zone = Math.max(0, deadZone);
  if (distanceSq <= Math.max(1e-8, zone * zone)) return false;
  const alpha = 1 - Math.exp(-Math.max(0, responsiveness) * deltaSeconds);
  if (alpha <= 0) return false;
  const offsetX = cameraPosition.x - orbitTarget.x;
  const offsetY = cameraPosition.y - orbitTarget.y;
  const offsetZ = cameraPosition.z - orbitTarget.z;
  orbitTarget.lerp(desiredTarget, alpha);
  cameraPosition.set(
    orbitTarget.x + offsetX,
    orbitTarget.y + offsetY,
    orbitTarget.z + offsetZ,
  );
  return true;
}

/** Exponential follow rate: snappy for small emitters, slower for large ones. */
export function followOrbitResponsiveness(characteristicSize: number): number {
  const size = Number.isFinite(characteristicSize) ? characteristicSize : 1;
  const t = Math.min(1, Math.max(0, (size - 0.35) / 2.8));
  return 6.4 - t * 4.0;
}

/** Ignore sub-threshold pivot noise; stays smaller than typical tip/base lift. */
export function followOrbitDeadZone(characteristicSize: number): number {
  const size = Number.isFinite(characteristicSize) ? characteristicSize : 1;
  return Math.min(0.18, Math.max(0.035, size * 0.03));
}

export type EmitterFollowAnchor = 'base' | 'tip';

/**
 * Vertical look-at offset. Degenerate AABBs (ground disc Y ≈ 0) borrow the
 * horizontal span so tip/base stay distinguishable after the floor clamp.
 */
export function emitterFollowLift(worldSizeY = 1, characteristicSize = worldSizeY): number {
  const rawY = Number.isFinite(worldSizeY) ? Math.max(0, worldSizeY) : 0;
  const char = Number.isFinite(characteristicSize) ? Math.max(0, characteristicSize) : 0;
  const span = rawY > 0.05 ? rawY : Math.max(char, 1.2);
  return Math.min(0.85, Math.max(0.22, span * 0.28));
}

/** Base keeps the plume foot framed; tip lifts toward the mesh top. */
export function emitterFollowTarget(
  worldCenter: { x: number; y: number; z: number },
  worldSizeY = 1,
  out = new Vector3(),
  anchor: EmitterFollowAnchor = 'base',
  characteristicSize = worldSizeY,
): Vector3 {
  const lift = emitterFollowLift(worldSizeY, characteristicSize);
  const y = anchor === 'tip' ? worldCenter.y + lift : worldCenter.y - lift;
  return out.set(worldCenter.x, y, worldCenter.z);
}

/**
 * Keyboard-driven camera navigator for the volume canvas.
 * Does not own the camera — apply deltas each frame from the animation loop.
 */
export class VolumeCameraNavigator {
  freeFly = false;
  private readonly pressed = new Set<string>();
  private readonly moveSpeed: number;
  private readonly boostMultiplier: number;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly delta = new Vector3();
  private readonly worldUp = new Vector3(0, 1, 0);
  private readonly panRight = new Vector3();
  private readonly panUp = new Vector3();
  private readonly panDelta = new Vector3();
  /** Optional domain hint used by resetPose for home framing. */
  private homeDomain: VolumeHomeDomainHint | null = null;
  /** Cached selected-emitter AABB; never owns GPU or scene graphs. */
  private homeEmitter: VolumeHomeEmitterHint | null = null;

  constructor(options: VolumeCameraNavigatorOptions = {}) {
    this.moveSpeed = options.moveSpeed ?? 5.2;
    this.boostMultiplier = options.boostMultiplier ?? 2.35;
  }

  setHomeDomain(domain: VolumeHomeDomainHint | null | undefined): void {
    this.homeDomain = domain ?? null;
  }

  setHomeEmitter(emitter: VolumeHomeEmitterHint | null | undefined): void {
    this.homeEmitter = isUsableHomeEmitter(emitter) ? { ...emitter } : null;
  }

  handleKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.altKey) return;
    if (isCameraTypingTarget(event.target)) return;
    // Never steal Space — play/pause owns it.
    if (event.code === 'Space') return;
    // Never steal N — workbench debug-view cycle.
    if (event.code === 'KeyN') return;
    if (event.code === TOGGLE_FREE_FLY) {
      if (!event.repeat) this.freeFly = !this.freeFly;
      event.preventDefault();
      return;
    }
    if (BOOST_CODES.has(event.code)) {
      this.pressed.add(event.code);
      return;
    }
    if (!MOVE_CODES.has(event.code)) return;
    this.pressed.add(event.code);
    if (
      event.code === 'ArrowLeft'
      || event.code === 'ArrowRight'
      || event.code === 'PageUp'
      || event.code === 'PageDown'
    ) {
      event.preventDefault();
    }
  };

  handleKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  blur = (): void => {
    this.pressed.clear();
  };

  get active(): boolean {
    for (const code of this.pressed) {
      if (MOVE_CODES.has(code)) return true;
    }
    return false;
  }

  /**
   * Pan an orbit camera from a pointer delta using the same perspective scale
   * as OrbitControls. Scratch vectors are retained by the navigator so a drag
   * does not allocate on every pointer sample.
   */
  panByPixels(
    deltaX: number,
    deltaY: number,
    viewportHeight: number,
    camera: PerspectiveCamera,
    orbit: VolumeOrbitControlsLike,
  ): boolean {
    if (
      !Number.isFinite(deltaX)
      || !Number.isFinite(deltaY)
      || !Number.isFinite(viewportHeight)
      || viewportHeight <= 0
      || (deltaX === 0 && deltaY === 0)
    ) return false;

    const distance = camera.position.distanceTo(orbit.target);
    const halfFovRadians = camera.fov * Math.PI / 360;
    const worldUnitsPerPixel = (
      2 * distance * Math.tan(halfFovRadians)
    ) / viewportHeight;
    if (!Number.isFinite(worldUnitsPerPixel) || worldUnitsPerPixel <= 0) return false;

    camera.updateMatrix();
    this.panRight
      .setFromMatrixColumn(camera.matrix, 0)
      .multiplyScalar(-deltaX * worldUnitsPerPixel);
    this.panUp
      .setFromMatrixColumn(camera.matrix, 1)
      .multiplyScalar(deltaY * worldUnitsPerPixel);
    this.panDelta.copy(this.panRight).add(this.panUp);
    if (this.panDelta.lengthSq() < 1e-12) return false;

    camera.position.add(this.panDelta);
    orbit.target.add(this.panDelta);
    return true;
  }

  /**
   * Apply movement for this frame. Returns true when the camera or target moved
   * (so paused idle culling still re-renders).
   */
  update(
    deltaSeconds: number,
    camera: PerspectiveCamera,
    orbit: VolumeOrbitControlsLike,
  ): boolean {
    if (!(deltaSeconds > 0) || !this.active) return false;

    let forwardAmount = 0;
    let rightAmount = 0;
    let upAmount = 0;
    let boostHeld = false;
    for (const code of this.pressed) {
      if (FORWARD_CODES.has(code)) forwardAmount += 1;
      else if (BACK_CODES.has(code)) forwardAmount -= 1;
      else if (RIGHT_CODES.has(code)) rightAmount += 1;
      else if (LEFT_CODES.has(code)) rightAmount -= 1;
      else if (UP_CODES.has(code)) upAmount += 1;
      else if (DOWN_CODES.has(code)) upAmount -= 1;
      else if (BOOST_CODES.has(code)) boostHeld = true;
    }
    if (forwardAmount === 0 && rightAmount === 0 && upAmount === 0) return false;

    const speed = this.moveSpeed
      * deltaSeconds
      * (boostHeld ? this.boostMultiplier : 1);

    camera.getWorldDirection(this.forward);
    if (!this.freeFly) {
      this.forward.y = 0;
      if (this.forward.lengthSq() < 1e-8) this.forward.set(0, 0, -1);
      else this.forward.normalize();
    } else {
      this.forward.normalize();
    }
    this.right.crossVectors(this.forward, this.worldUp);
    if (this.right.lengthSq() < 1e-8) this.right.set(1, 0, 0);
    else this.right.normalize();

    this.delta
      .set(0, 0, 0)
      .addScaledVector(this.forward, forwardAmount)
      .addScaledVector(this.right, rightAmount)
      .addScaledVector(this.up, upAmount);
    if (this.delta.lengthSq() < 1e-10) return false;
    this.delta.normalize().multiplyScalar(speed);

    camera.position.add(this.delta);
    if (this.freeFly) {
      const distance = Math.max(1.2, camera.position.distanceTo(orbit.target));
      orbit.target.copy(camera.position).addScaledVector(this.forward, distance);
    } else {
      orbit.target.add(this.delta);
    }
    // Soft floor for free navigation (engine also clamps after orbit update).
    const floorY = VOLUME_CAMERA_FLOOR_Y + 0.12;
    if (camera.position.y < floorY) camera.position.y = floorY;
    if (orbit.target.y < floorY) orbit.target.y = floorY;
    return true;
  }

  resetPose(
    camera: PerspectiveCamera,
    orbit: VolumeOrbitControlsLike,
  ): void {
    const home = computeVolumeHomeCamera(this.homeDomain, this.homeEmitter);
    camera.position.set(home.position[0], home.position[1], home.position[2]);
    camera.fov = home.fov;
    camera.near = home.near;
    camera.far = home.far;
    camera.updateProjectionMatrix();
    orbit.target.set(home.target[0], home.target[1], home.target[2]);
    this.freeFly = false;
    this.pressed.clear();
  }
}
