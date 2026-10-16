import * as THREE from 'three/webgpu';
import { bumpMap, color, float, Fn, mix, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { FloorStainModel } from '../interactions/floorStainModel';
import { FLOOR_FILM_SURFACE_METHOD, FLOOR_FILM_SURFACE_PACKING, packFloorFilmSurfaceState, packFloorFilmInitialFootprint } from '../interactions/floorFilmAppearance.ts';
import type { VolumeEngineCoreHost, VolumeEmitterRecord, TslNode } from './engine/volumeEngineHost';

type Binding = { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; groups: number[];
  originalGeometry: THREE.BufferGeometry | null; materials: THREE.Material[] };

// Named art direction for the guided film, independent of simulated fuel/heat.
const SURFACE_STYLE = {
  cold: 0x412d14, residue: 0x101113, hot: 0x803514, water: 0x18333b,
  liquidRoughness: .08, residueRoughness: .88, neutralFill: .22,
  reflectionStrength: 1.8, reflectionWidth: .24, reflectionHeight: .025,
  reflectionFeather: .075, edgeNormalScale: .03,
} as const;

/** One shared render texture and a fixed world floor plate, independent of decorative geometry. */
export class FloorFilmPresentation {
  readonly rgba: Uint8Array;
  readonly initial: Float32Array;
  readonly texture: THREE.DataTexture;
  readonly overlay: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalNodeMaterial>;
  private readonly bindings = new Map<THREE.Mesh, Binding>();
  private footprintKey = '';
  private readonly resolution: number;
  private readonly center: TslNode;
  private readonly size: TslNode;
  constructor(resolution: number, center: TslNode, size: TslNode) {
    this.resolution = resolution; this.center = center; this.size = size;
    this.rgba = new Uint8Array(resolution * resolution * 4);
    this.initial = new Float32Array(resolution * resolution);
    this.texture = new THREE.DataTexture(this.rgba, resolution, resolution, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.name = FLOOR_FILM_SURFACE_PACKING;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.flipY = false;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.overlayMaterial());
    this.overlay.name = 'fixed-world-floor-film-presentation-v1';
    this.overlay.rotation.x = -Math.PI / 2;
    this.overlay.receiveShadow = true;
  }

  private overlayMaterial() {
    const uvw = positionWorld.sub(this.center).div(this.size).add(.5);
    const uv = vec2(uvw.x, uvw.z).clamp(0, 1).mul((this.resolution - 1) / this.resolution).add(.5 / this.resolution);
    const packed = texture(this.texture, uv);
    // Epsilon lies below alphaTest so every visible filtered edge can decode its state.
    const state = packed.rgb.div(packed.a.max(.00001)).clamp(0, 1);
    const inside = smoothstep(0, .005, uvw.x).mul(smoothstep(0, .005, uvw.z))
      .mul(smoothstep(0, .005, uvw.x.oneMinus())).mul(smoothstep(0, .005, uvw.z.oneMinus()));
    const coverage = packed.a.mul(inside);
    const material = new THREE.MeshPhysicalNodeMaterial({
      side: THREE.DoubleSide, roughness: .08, metalness: 0, ior: 1.4,
      transparent: true, alphaTest: .001, depthWrite: true,
    });
    material.name = FLOOR_FILM_SURFACE_METHOD;
    // A cold amber film is glossy; spent dry material is dark and matte.
    // The same wet state makes the residue glossy again, without restoring fuel.
    const liquid = state.r.max(state.b);
    const dry = mix(color(SURFACE_STYLE.residue), color(SURFACE_STYLE.cold), state.r);
    const warm = mix(dry, color(SURFACE_STYLE.hot), state.g.mul(state.b.oneMinus()));
    const albedo = mix(warm, color(SURFACE_STYLE.water), state.b);
    material.colorNode = albedo;
    material.roughnessNode = mix(SURFACE_STYLE.residueRoughness, SURFACE_STYLE.liquidRoughness, liquid);
    // A render-only meniscus from the authored coverage, disappearing with dry stock.
    // Bump mapping samples the same state texture twice more; positions stay fixed.
    material.normalNode = bumpMap(packed.a.mul(liquid), float(SURFACE_STYLE.edgeNormalScale));
    material.opacityNode = coverage;
    material.emissiveNode = albedo.mul(coverage).mul(SURFACE_STYLE.neutralFill);
    material.envNode = this.previewEnvironment();
    return material;
  }

  /** Surface-only art-directed studio reflection, stable across quality profiles.
   * No map, PMREM pass, added light, transmission capture or simulated radiance.
   * Uses the r185 EnvironmentNode's radiance/irradiance sampling context. */
  private previewEnvironment(): TslNode {
    return Fn((builder) => {
      const context = builder.context as { getUV: () => TslNode; getTextureLevel: () => TslNode };
      const direction = context.getUV();
      const blur = context.getTextureLevel();
      const across = vec3(.746, 0, -.666).normalize();
      const width = float(SURFACE_STYLE.reflectionWidth).add(blur.mul(.38));
      const height = float(SURFACE_STYLE.reflectionHeight).add(blur.mul(.3));
      const strip = (axis: TslNode) => smoothstep(width, width.add(SURFACE_STYLE.reflectionFeather), direction.dot(across).abs()).oneMinus()
        .mul(smoothstep(height, height.add(SURFACE_STYLE.reflectionFeather), direction.dot(axis.cross(across).normalize()).abs()).oneMinus())
        .mul(direction.dot(axis).max(0).pow(12));
      const upper = strip(vec3(-.58, .48, -.65).normalize()).mul(SURFACE_STYLE.reflectionStrength);
      const lower = strip(vec3(-.58, .26, -.65).normalize());
      return vec3(.1, .095, .085).add(vec3(1, .97, .92).mul(upper.add(lower)));
    })();
  }

  private hiddenMaterial(original: THREE.Material) {
    const material = new THREE.MeshStandardNodeMaterial({ side: original.side,
      transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    material.name = 'Authored floor source proxy, reversible';
    material.userData.flameLabFloorSourceProxy = true;
    return material;
  }

  sync(host: VolumeEngineCoreHost): void {
    const desired = new Map<THREE.Mesh, Set<number>>();
    const sources = [];
    let floorY = host.domainBottomY + .02;
    for (const record of host.emitters.values()) {
      if (!record.settings.floorFilmSource) continue;
      sources.push(record.settings.floorFilmSource);
      if (Number.isFinite(record.worldBoundsCenter?.y)) floorY = Math.max(floorY, record.worldBoundsCenter.y + .002);
      for (const primitive of record.catalog.primitives) if (record.selectedPrimitiveIds.includes(primitive.info.id)) {
        const slots = desired.get(primitive.mesh) ?? new Set<number>();
        slots.add(primitive.info.groupIndex); desired.set(primitive.mesh, slots);
      }
    }
    const domain = { minX: host.domainMinimum.x, maxX: host.domainMaximum.x, minZ: host.domainMinimum.z, maxZ: host.domainMaximum.z };
    const key = JSON.stringify([sources, domain]);
    if (key !== this.footprintKey) {
      packFloorFilmInitialFootprint(host.floorStain!, sources, domain, this.initial);
      this.footprintKey = key;
      this.overlay.position.set((domain.minX + domain.maxX) / 2, floorY, (domain.minZ + domain.maxZ) / 2);
      this.overlay.scale.set(domain.maxX - domain.minX, domain.maxZ - domain.minZ, 1);
      this.overlay.updateMatrixWorld(true);
    }
    if (this.overlay.parent !== host.scene) host.scene.add(this.overlay);
    for (const [mesh, binding] of this.bindings) {
      const slots = desired.get(mesh);
      if (!slots || binding.groups.length !== slots.size || binding.groups.some(group => !slots.has(group))) this.release(mesh);
    }
    for (const [mesh, selected] of desired) {
      if (this.bindings.has(mesh)) continue;
      const original = mesh.material;
      const groups = [...selected];
      const materials: THREE.Material[] = [];
      const bases = Array.isArray(original) ? original : [original];
      let originalGeometry: THREE.BufferGeometry | null = null;
      if (mesh.geometry.groups.length && mesh.geometry.groups.some((_, group) => !selected.has(group))) {
        // Shared material slots can belong to both source and decor groups.
        // Clone only this presentation geometry, preserving the catalog and other instances.
        originalGeometry = mesh.geometry;
        const geometry = mesh.geometry.clone();
        const replacement = [...bases];
        const appended = new Map<number, number>();
        geometry.groups.forEach((group, index) => {
          const baseSlot = Array.isArray(original) ? group.materialIndex ?? 0 : 0;
          if (!selected.has(index)) { group.materialIndex = baseSlot; return; }
          if (!appended.has(baseSlot)) {
            const material = this.hiddenMaterial(bases[baseSlot] ?? bases[0]);
            materials.push(material); appended.set(baseSlot, replacement.length); replacement.push(material);
          }
          group.materialIndex = appended.get(baseSlot);
        });
        mesh.geometry = geometry;
        mesh.material = replacement;
      } else {
        const replacement = bases.map(base => {
          const material = this.hiddenMaterial(base); materials.push(material); return material;
        });
        mesh.material = Array.isArray(original) ? replacement : replacement[0];
      }
      this.bindings.set(mesh, { mesh, original, groups, originalGeometry, materials });
    }
    this.update(host.floorStain!);
  }

  update(model: FloorStainModel): void {
    packFloorFilmSurfaceState(model, this.initial, this.rgba);
    this.texture.needsUpdate = true;
  }

  private release(mesh: THREE.Mesh): void {
    const binding = this.bindings.get(mesh);
    if (!binding) return;
    mesh.material = binding.original;
    if (binding.originalGeometry) { mesh.geometry.dispose(); mesh.geometry = binding.originalGeometry; }
    for (const material of binding.materials) material.dispose();
    this.bindings.delete(mesh);
  }

  releaseRoot(root: THREE.Object3D): void {
    root.traverse(object => { if ((object as THREE.Mesh).isMesh) this.release(object as THREE.Mesh); });
  }

  dispose(): void {
    for (const mesh of this.bindings.keys()) this.release(mesh);
    this.overlay.removeFromParent();
    this.overlay.geometry.dispose();
    this.overlay.material.dispose();
    this.texture.dispose();
  }
}

export function syncFloorFilmPresentation(host: VolumeEngineCoreHost): void {
  if (!host.interactiveMaterialsEnabled) { host.floorFilmPresentation?.dispose(); host.floorFilmPresentation = null; return; }
  // CPU-only test hosts and cancelled initialization may not have the studio resources yet.
  if (!host.floorStain || !host.uVolumeCenter || !host.uVolumeWorldSize || !host.domainMinimum || !host.domainMaximum || !host.scene) return;
  const active = [...host.emitters.values()].some((record: VolumeEmitterRecord) => record.settings.floorFilmSource);
  if (!active) { host.floorFilmPresentation?.dispose(); host.floorFilmPresentation = null; return; }
  host.floorFilmPresentation ??= new FloorFilmPresentation(host.floorStain.resolution, host.uVolumeCenter, host.uVolumeWorldSize);
  host.floorFilmPresentation.sync(host);
}
