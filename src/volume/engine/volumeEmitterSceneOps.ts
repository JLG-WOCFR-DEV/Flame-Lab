import { syncDirectionalSources } from './volumeDirectionalSourceOps';
import {burstEmissionGain} from '../../interactions/burstTimeline';
import {rememberMaterialVfxAuthor} from '../woodVfxPresentation';
/**
 * Emitter scene orchestration extracted from VolumeFireEngine.
 * Methods are attached to the engine prototype; `this` remains the engine.
 */
import * as THREE from 'three/webgpu';
import {
  MAX_VOLUME_EMITTERS,
  advanceEmitterLifecycle,
  allocateEmitterSampleBudget,
  beginExtinction,
  beginIgnition,
  createEmitterSettingsFromControls,
  sanitizeEmitterSettings,
  isEmitterSourceActive,
} from '../multiEmitter';
import {
  buildAreaWeightedSurfaceSamples,
  createEmitterModelInfo,
  inspectSurfaceEmitter,
} from '../SurfaceEmitterSampler';
import { loadLocalGltfFiles } from '../LocalGltfAssetLoader';
import { createBuiltinCollisionFixture } from '../BuiltinCollisionFixtures';
import {
  clampSurfaceSampleCount,
  disposeObjectTree,
  safeDispose,
  tryInvertMatrix4,
} from '../volumeEngineHelpers';
import { flamePointLightLocalY } from '../flamePointLight';
import { setEmitterMaterialVisible } from '../emitterMaterialVisibility';
import { syncFloorFilmPresentation } from '../floorFilmPresentation';
import { syncWoodVfxSources, woodVfxHasEmission, woodVfxObservation } from '../woodVfxSourceOps';
import { WOOD_VFX_SURFACE_DOSE_GAIN,MATERIAL_VFX_SOURCE_METHOD,MATERIAL_VFX_SURFACE_DOSE_GAIN } from '../../interactions/woodVfxSource';
import { floorFilmSourceObservation } from '../../interactions/floorFilmSource';
import {
  MAX_EMISSION_SURFACE_AREA,
  SIMULATION_STEP,
  SURFACE_SAMPLE_SEED,
  VOLUMETRIC_LAYER,
} from '../volumeEngineConstants';
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import {
  createSurfaceMaterialAuthorState,
  sanitizeSurfaceMaterialAuthorState,
} from '../../interactions/materialPresets';

import type {
  VolumeBrowserBaselineFixture,
  VolumeControls,
  VolumeEmitterModelInfo,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
} from '../../types';
import type { EmitterLifecycleRuntime } from '../multiEmitter';
import type {
  VolumeCreateEmitterRecordOptions,
  VolumeEmitterAnnounceOptions,
  VolumeEmitterRecord,
  VolumeEngineCoreHost,
  VolumeImportEmitterOptions,
  VolumePrimitiveEmitterShape,
  VolumeRenderOpsCtor,
} from './volumeEngineHost';

function floorFilmObservation(host: VolumeEngineCoreHost, record: VolumeEmitterRecord) {
  const source = record.settings.floorFilmSource;
  if (!source) return {};
  if (!host.interactiveMaterialsEnabled || !host.floorStain) return { floorFilmSourceState: 'unavailable' as const };
  const observed = floorFilmSourceObservation(host.floorStain, source, host.getFloorFilmDomain());
  return { floorFilmSourceState: observed.state, floorFilmStockFraction: observed.stockFraction };
}

export const volumeEmitterSceneOps = {
  allocateEmitterSlot(this: VolumeEngineCoreHost) {
    for (let slot = 0; slot < MAX_VOLUME_EMITTERS; slot += 1) {
      if (![...this.emitters.values()].some((record) => record.slot === slot)) return slot;
    }
    throw new Error(`Volume3D limite actuellement la scène à ${MAX_VOLUME_EMITTERS} émetteurs.`);
  },

  createEmitterId(this: VolumeEngineCoreHost) {
    const id = `emitter-${String(this.nextEmitterSerial).padStart(3, '0')}`;
    this.nextEmitterSerial += 1;
    return id;
  },

  createAssetId(this: VolumeEngineCoreHost) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `asset-${crypto.randomUUID()}`;
    }
    return `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  },

  createEmitterSurfaceMaterial(this: VolumeEngineCoreHost, label = 'Emitter surface material') {
    // Readable against the dark plate AND the additive volume composite
    // (scenePass.max(volume).add(volume) otherwise drowns near-black meshes).
    // Match VolumeFireEngine baseEmissive floor (~0.32 + teapotEmissive * 0.4).
    const material = new THREE.MeshStandardMaterial({
      color: 0xb8a898,
      roughness: 0.55,
      metalness: 0.28,
      emissive: 0x3a2210,
      emissiveIntensity: 0.54,
      side: THREE.DoubleSide,
    });
    material.name = label;
    rememberMaterialVfxAuthor(material);
    return material;
  },

  /**
   * Edge wireframe parented to a mesh so floor contact / orientation is readable
   * even through the volumetric fire (depthTest off).
   */
  attachEmitterWireframe(this: VolumeEngineCoreHost, mesh: THREE.Mesh, color = 0xffd4a0) {
    if (!mesh?.geometry) return null;
    const edges = new THREE.EdgesGeometry(mesh.geometry, 22);
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(edges, material);
    line.name = 'emitter-wireframe';
    line.renderOrder = 50;
    mesh.add(line);
    return line;
  },

  createTeapotModel(this: VolumeEngineCoreHost, name: string) {
    const geometry = new TeapotGeometry(0.8, 28);
    geometry.computeBoundingBox();
    geometry.computeVertexNormals();
    const material = this.createEmitterSurfaceMaterial('Teapot regression material');

    const root = new THREE.Group();
    root.name = name;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Teapot combustible surface';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 5;
    mesh.position.y = -(geometry.boundingBox?.min.y ?? 0);
    root.add(mesh);
    this.attachEmitterWireframe(mesh);
    root.updateMatrixWorld(true);

    const catalog = inspectSurfaceEmitter(root, {
      source: 'teapot',
      name,
      fileNames: [],
    });
    return { root, catalog, emissiveMaterials: [material] };
  },

  /**
   * Flat disk on the domain floor with upward normals — default interactive flame.
   * CircleGeometry is XY (+Z normal); rotated to XZ so normals point +Y into the volume.
   */
  createGroundFlameModel(this: VolumeEngineCoreHost, name = 'Flamme au sol') {
    const radius = 0.85;
    const geometry = new THREE.CircleGeometry(radius, 48);
    geometry.computeVertexNormals();
    const material = this.createEmitterSurfaceMaterial('Ground flame disk material');

    const root = new THREE.Group();
    root.name = name;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Ground flame combustible surface';
    mesh.receiveShadow = true;
    mesh.renderOrder = 5;
    // XY disk → horizontal floor; normals (+Z) become +Y.
    mesh.rotation.x = -Math.PI / 2;
    // Lift into the first fluid cells so +Y samples stay inside the volume.
    mesh.position.y = 0.08;
    root.add(mesh);
    const marker = this.attachEmitterWireframe(mesh, 0xd6b895);
    if (marker && !Array.isArray(marker.material)) marker.material.opacity = 0.45;
    root.updateMatrixWorld(true);

    const catalog = inspectSurfaceEmitter(root, {
      source: 'ground-flame',
      name,
      fileNames: [],
    });
    return { root, catalog, emissiveMaterials: [material] };
  },

  /**
   * Built-in solid primitives (sphere / box / cylinder / cone / torus) for
   * surface emission without importing glTF.
   */
  createPrimitiveModel(this: VolumeEngineCoreHost, shape: VolumePrimitiveEmitterShape, name: string) {
    let geometry;
    switch (shape) {
      case 'sphere':
        geometry = new THREE.SphereGeometry(0.7, 36, 24);
        break;
      case 'box':
        geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
        break;
      case 'cylinder':
        geometry = new THREE.CylinderGeometry(0.55, 0.55, 1.35, 36);
        break;
      case 'cone':
        geometry = new THREE.ConeGeometry(0.72, 1.45, 36);
        break;
      case 'torus':
        geometry = new THREE.TorusGeometry(0.62, 0.22, 18, 48);
        break;
      default:
        throw new Error(`Primitive d’émetteur inconnue : ${String(shape)}`);
    }
    geometry.computeBoundingBox();
    geometry.computeVertexNormals();
    const material = this.createEmitterSurfaceMaterial(`Primitive ${shape} material`);
    const root = new THREE.Group();
    root.name = name;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Primitive ${shape} combustible surface`;
    mesh.receiveShadow = true;
    mesh.renderOrder = 5;
    // Sit on the floor plane (root.y = domainBottomY).
    mesh.position.y = -(geometry.boundingBox?.min.y ?? 0);
    // Torus: lay flat so it reads as a ring on the floor.
    if (shape === 'torus') {
      mesh.rotation.x = Math.PI / 2;
      mesh.position.y = 0.22;
    }
    root.add(mesh);
    this.attachEmitterWireframe(mesh);
    root.updateMatrixWorld(true);

    const catalog = inspectSurfaceEmitter(root, {
      source: shape,
      name,
      fileNames: [],
    });
    return { root, catalog, emissiveMaterials: [material] };
  },

  addPrimitiveEmitter(this: VolumeEngineCoreHost, shape: VolumePrimitiveEmitterShape, { select = true, announce = true }: VolumeEmitterAnnounceOptions = {}) {
    const labels = {
      sphere: 'Sphère',
      box: 'Cube',
      cylinder: 'Cylindre',
      cone: 'Cône',
      torus: 'Tore',
    };
    const baseLabel = labels[shape] ?? String(shape);
    const ordinal = this.emitterOrder.filter((id) => (
      this.emitters.get(id)?.catalog.source === shape
    )).length + 1;
    const name = ordinal === 1 ? baseLabel : `${baseLabel} ${ordinal}`;
    const model = this.createPrimitiveModel(shape, name);
    const baseSettings = createEmitterSettingsFromControls(this.controlsSnapshot);
    const sceneInfo = this.createEmitterRecord({
      ...model,
      select,
      settings: {
        ...baseSettings,
        autoRotate: false,
        smokeDensity: Math.max(baseSettings.smokeDensity, 11),
        temperature: Math.max(baseSettings.temperature, 9),
        surfaceEmissionRate: Math.max(baseSettings.surfaceEmissionRate, 1.1),
        surfaceSampleCount: Math.min(
          Math.max(baseSettings.surfaceSampleCount, 1_536),
          this.profile.maxSurfaceSamples,
        ),
      },
      lifecycle: 'burning',
      envelope: 1,
    });
    if (announce) this.onStatus?.(`${name} ajouté · glisser sur le plancher (Y verrouillé).`);
    return sceneInfo;
  },

  /** Pin emitter root to the domain floor (drag stays on the ground plane). */
  snapEmitterRootToGround(this: VolumeEngineCoreHost, record: VolumeEmitterRecord) {
    if (!record?.root) return false;
    const floorY = Number.isFinite(this.domainBottomY) ? this.domainBottomY : 0;
    if (Math.abs(record.root.position.y - floorY) < 1e-6) return false;
    record.root.position.y = floorY;
    return true;
  },

  /**
   * Apply mesh / wireframe visibility without affecting emission sampling.
   * Wireframe is parented under the mesh: keep mesh.visible true whenever the
   * wireframe alone is requested, otherwise edges disappear with the solid.
   */
  syncEmitterPresentation(this: VolumeEngineCoreHost) {
    syncFloorFilmPresentation(this);
    const controls = this.controlsSnapshot ?? {};
    const showObjects = controls.showEmitterMeshes !== false;
    const showContours = controls.showEmitterWireframe !== false;
    for (const record of this.emitters.values()) {
      if (!record?.root) continue;
      const groundSource = record.catalog.source === 'ground-flame';
      const showMesh = showObjects && !groundSource;
      const showWire = showContours && (!groundSource || record.id === this.selectedEmitterId);
      record.root.visible = true;
      record.root.traverse((object) => {
        if (object.name === 'emitter-wireframe') {
          object.visible = showWire;
          return;
        }
        const mesh = object as THREE.Object3D & {
          isMesh?: boolean;
          material?: THREE.Material | THREE.Material[];
        };
        if (mesh.isMesh) {
          // Solid fill optional; keep the mesh object on when wire is needed
          // so LineSegments children still render.
          // Keep the logical ground surface pickable for tools and dragging;
          // only its color/depth fill is hidden, never its emission geometry.
          mesh.visible = groundSource || showMesh || showWire;
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : mesh.material
              ? [mesh.material]
              : [];
          for (const material of materials) {
            if (!material) continue;
            if (material.userData.flameLabFloorSourceProxy) continue;
            setEmitterMaterialVisible(material, showMesh);
          }
        }
      });
    }
  },

  normalizeImportedEmitter(this: VolumeEngineCoreHost, loadedRoot: THREE.Object3D, modelName: string) {
    const removable: THREE.Object3D[] = [];
    loadedRoot.traverse((object) => {
      const tagged = object as THREE.Object3D & {
        isCamera?: boolean;
        isLight?: boolean;
        isMesh?: boolean;
        castShadow?: boolean;
        receiveShadow?: boolean;
      };
      if (tagged.isCamera || tagged.isLight) removable.push(object);
      if (tagged.isMesh) {
        tagged.castShadow = false;
        tagged.receiveShadow = true;
      }
    });
    for (const object of removable) object.removeFromParent();

    const container = new THREE.Group();
    container.name = `Surface emitter · ${modelName}`;
    container.add(loadedRoot);
    loadedRoot.updateMatrixWorld(true);

    const initialBounds = new THREE.Box3().setFromObject(loadedRoot);
    if (initialBounds.isEmpty()) {
      throw new Error('Le modèle importé ne contient aucune géométrie visible avec des limites finies.');
    }
    const initialSize = initialBounds.getSize(new THREE.Vector3());
    const largestDimension = Math.max(initialSize.x, initialSize.y, initialSize.z);
    if (!Number.isFinite(largestDimension) || largestDimension <= 1e-6) {
      throw new Error('Le modèle importé possède une taille nulle ou non finie.');
    }

    const scale = this.getImportedEmitterTargetSize() / largestDimension;
    loadedRoot.scale.multiplyScalar(scale);
    loadedRoot.updateMatrixWorld(true);
    const scaledBounds = new THREE.Box3().setFromObject(loadedRoot);
    const scaledCenter = scaledBounds.getCenter(new THREE.Vector3());
    loadedRoot.position.x -= scaledCenter.x;
    loadedRoot.position.y -= scaledBounds.min.y;
    loadedRoot.position.z -= scaledCenter.z;
    container.updateMatrixWorld(true);
    return container;
  },

  getDefaultEmitterPosition(this: VolumeEngineCoreHost, index: number) {
    const offsets = [
      [0, 0],
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
    ];
    const offset = offsets[index % offsets.length];
    const spacingX = Math.min(3, this.volumeWorldSize.x * 0.2);
    const spacingZ = Math.min(3, this.volumeWorldSize.z * 0.12);
    return new THREE.Vector3(
      this.volumeCenter.x + offset[0] * spacingX,
      this.domainBottomY,
      this.volumeCenter.z + offset[1] * spacingZ,
    );
  },

  createEmitterRecord(this: VolumeEngineCoreHost, {
    root,
    catalog,
    emissiveMaterials = [],
    settings = createEmitterSettingsFromControls(this.controlsSnapshot),
    select = true,
    id: requestedId = null,
    slot: requestedSlot = null,
    assetId = null,
    sourceFiles = [],
    selectedPrimitiveIds = null,
    material = createSurfaceMaterialAuthorState(),
    lifecycle = 'burning',
    envelope = 1,
    transform = null,
    timelineIgniteTriggered = false,
    timelineExtinguishTriggered = false,
    deferFinalize = false,
  }: VolumeCreateEmitterRecordOptions) {
    this.assertAlive();
    if (this.emitters.size >= MAX_VOLUME_EMITTERS) {
      throw new Error(`La scène contient déjà ${MAX_VOLUME_EMITTERS} émetteurs, limite de ce jalon.`);
    }

    let id = typeof requestedId === 'string' && requestedId.length > 0
      ? requestedId
      : this.createEmitterId();
    if (this.emitters.has(id)) {
      const base = id;
      let suffix = 2;
      while (this.emitters.has(`${base}-${suffix}`)) suffix += 1;
      id = `${base}-${suffix}`;
    }
    const serialMatch = /^emitter-(\d+)$/.exec(id);
    if (serialMatch) this.nextEmitterSerial = Math.max(this.nextEmitterSerial, Number(serialMatch[1]) + 1);

    const requestedSlotAvailable = requestedSlot != null
      && Number.isInteger(requestedSlot)
      && requestedSlot >= 0
      && requestedSlot < MAX_VOLUME_EMITTERS
      && ![...this.emitters.values()].some((record) => record.slot === requestedSlot);
    const slot = requestedSlotAvailable ? requestedSlot : this.allocateEmitterSlot();
    const supportedIds = new Set(catalog.primitives.map((primitive) => primitive.info.id));
    const selection = selectedPrimitiveIds === null
      ? [...supportedIds]
      : [...new Set(selectedPrimitiveIds)].filter((primitiveId) => supportedIds.has(primitiveId));
    const allowedLifecycle = new Set(['off', 'igniting', 'burning', 'extinguishing']);
    const normalizedLifecycle = allowedLifecycle.has(lifecycle) ? lifecycle : 'burning';
    const normalizedEnvelope = Math.max(0, Math.min(1, Number.isFinite(envelope) ? envelope : 1));

    const record = {
      id,
      slot,
      assetId: typeof assetId === 'string' && assetId.length > 0 ? assetId : null,
      sourceFiles: Array.isArray(sourceFiles) ? [...sourceFiles] : [],
      root,
      catalog,
      info: null,
      selectedPrimitiveIds: selection,
      material: sanitizeSurfaceMaterialAuthorState(material),
      settings: sanitizeEmitterSettings(settings),
      lifecycle: normalizedLifecycle,
      envelope: normalizedEnvelope,
      sampleOffset: 0,
      allocatedSampleCount: 0,
      requestedSampleCount: 0,
      localCenter: new THREE.Vector3(),
      localSize: new THREE.Vector3(1, 1, 1),
      worldCenter: new THREE.Vector3(),
      worldBounds: new THREE.Box3(),
      worldBoundsSize: new THREE.Vector3(),
      worldBoundsCenter: new THREE.Vector3(),
      emissionLocalBounds: new THREE.Box3(),
      emissionWorldBounds: new THREE.Box3(),
      emissionWorldCenter: new THREE.Vector3(),
      emissionWorldSize: new THREE.Vector3(),
      emissionRadius: 0,
      previousPosition: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      speed: 0,
      radius: 1,
      // Cache world matrix so static emitters skip setFromObject each substep.
      matrixWorldCache: new Float32Array(16),
      spatialMetadataReady: false,
      timelineIgniteTriggered: Boolean(timelineIgniteTriggered),
      timelineExtinguishTriggered: Boolean(timelineExtinguishTriggered),
      emissiveMaterials,
      // Warm fire light reaches the studio room (default layer) + volume layer.
      pointLight: new THREE.PointLight(0xff7a16, 10, 42, 1.6),
      emitPass: null,
    } as VolumeEmitterRecord;

    if (transform) {
      const position = Array.isArray(transform.position) ? transform.position : [0, 0, 0];
      const quaternion = Array.isArray(transform.quaternion) ? transform.quaternion : [0, 0, 0, 1];
      const scale = Array.isArray(transform.scale) ? transform.scale : [1, 1, 1];
      record.root.position.fromArray(position);
      record.root.quaternion.fromArray(quaternion).normalize();
      record.root.scale.fromArray(scale);
    } else {
      record.root.position.copy(this.getDefaultEmitterPosition(this.emitterOrder.length));
    }
    record.root.updateMatrixWorld(true);
    this.scene.add(record.root);
    this.updateEmitterSpatialMetadata(record);
    record.pointLight.position.copy(record.localCenter);
    record.pointLight.position.y = flamePointLightLocalY(record.localCenter.y, record.root.scale.y, this.controlsSnapshot.flickerAmount);
    record.pointLight.castShadow = false;
    if (!this.profile.cheapVolumeSampling) {
      record.pointLight.layers.enable(VOLUMETRIC_LAYER);
    }
    record.root.add(record.pointLight);
    this.createEmitterPass(record);

    this.emitters.set(id, record);
    this.emitterOrder.push(id);
    syncFloorFilmPresentation(this);
    this.clampEmitterRecordToDomain(record);
    this.updateEmitterSpatialMetadata(record);
    record.previousPosition.copy(record.worldCenter);
    if (select || this.selectedEmitterId === null) this.selectedEmitterId = id;
    if (deferFinalize) return null;
    this.repackEmitterSamples();
    // A newly created mesh has not inherited the controls' visibility yet.
    // A later applyControls can legitimately reuse its unchanged presentation key.
    this.syncEmitterPresentation();
    this.rebuildDragControls();
    this.markCollisionDirty('émetteur ajouté');
    this.bumpEmitterSceneRevision();
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  addTeapotEmitter(this: VolumeEngineCoreHost, { select = true, announce = true }: VolumeEmitterAnnounceOptions = {}) {
    const ordinal = this.emitterOrder.filter((id) => (
      this.emitters.get(id)?.catalog.source === 'teapot'
    )).length + 1;
    const name = ordinal === 1
      ? 'Théière Three.js — fixture de régression'
      : `Théière Three.js ${ordinal}`;
    const model = this.createTeapotModel(name);
    const baseSettings = createEmitterSettingsFromControls(this.controlsSnapshot);
    // Mesh emitters need a stronger seed than the floor disk: large surface area
    // dilutes per-sample atomics, and samples often land off-grid without slot help.
    const sceneInfo = this.createEmitterRecord({
      ...model,
      select,
      settings: {
        ...baseSettings,
        autoRotate: baseSettings.autoRotate,
        smokeDensity: Math.max(baseSettings.smokeDensity, 12),
        temperature: Math.max(baseSettings.temperature, 9.5),
        surfaceEmissionRate: Math.max(baseSettings.surfaceEmissionRate, 1.15),
        surfaceSampleCount: Math.min(
          Math.max(baseSettings.surfaceSampleCount, 2_048),
          this.profile.maxSurfaceSamples,
        ),
      },
      lifecycle: 'burning',
      envelope: 1,
    });
    if (announce) this.onStatus?.(`${name} ajoutée · émission surface + seed volumétrique.`);
    return sceneInfo;
  },

  addGroundFlameEmitter(this: VolumeEngineCoreHost, { select = true, announce = true }: VolumeEmitterAnnounceOptions = {}) {
    const ordinal = this.emitterOrder.filter((id) => (
      this.emitters.get(id)?.catalog.source === 'ground-flame'
    )).length + 1;
    const name = ordinal === 1 ? 'Flamme au sol' : `Flamme au sol ${ordinal}`;
    const model = this.createGroundFlameModel(name);
    const baseSettings = createEmitterSettingsFromControls(this.controlsSnapshot);
    const sceneInfo = this.createEmitterRecord({
      ...model,
      select,
      settings: {
        ...baseSettings,
        autoRotate: false,
        // Strong, readable default plume on the floor disk.
        smokeDensity: Math.max(baseSettings.smokeDensity, 14),
        temperature: Math.max(baseSettings.temperature, 10),
        surfaceEmissionRate: Math.max(baseSettings.surfaceEmissionRate, 1.35),
        // Follow quality budget (Safe default 2k); do not force a higher floor.
        surfaceSampleCount: Math.min(
          Math.max(baseSettings.surfaceSampleCount, 1_024),
          this.profile.defaultSurfaceSamples,
        ),
      },
      lifecycle: 'burning',
      envelope: 1,
    });
    if (announce) this.onStatus?.(`${name} ajoutée · disque d’émission au sol.`);
    return sceneInfo;
  },

  addBuiltinCollisionFixture(this: VolumeEngineCoreHost, fixture: VolumeBrowserBaselineFixture, { replace = true, announce = true }: { replace?: boolean; announce?: boolean } = {}) {
    this.assertAlive();
    if (replace) this.clearEmitterScene({ announce: false });
    if (fixture === 'teapot') {
      return this.addTeapotEmitter({ select: true, announce });
    }
    const model = createBuiltinCollisionFixture(fixture);
    const sceneInfo = this.createEmitterRecord({
      ...model,
      select: true,
      settings: {
        ...createEmitterSettingsFromControls(this.controlsSnapshot),
        autoRotate: false,
      },
    });
    if (announce) {
      this.onStatus?.(`${model.catalog.name} chargée pour la baseline navigateur.`);
    }
    return sceneInfo;
  },

  async importEmitterFiles(this: VolumeEngineCoreHost, files: File[], options: VolumeImportEmitterOptions = {}) {
    this.assertAlive();
    if (this.emitters.size >= MAX_VOLUME_EMITTERS) {
      throw new Error(`Impossible d’importer : limite de ${MAX_VOLUME_EMITTERS} émetteurs atteinte.`);
    }
    const generation = ++this.emitterLoadGeneration;
    this.onStatus?.(`Lecture de ${files.length} fichier(s) glTF/GLB…`);
    const loaded = await loadLocalGltfFiles(files);
    if (this.disposed || generation !== this.emitterLoadGeneration) {
      disposeObjectTree(loaded.root);
      return null;
    }

    let container: THREE.Object3D | undefined;
    try {
      container = this.normalizeImportedEmitter(loaded.root, loaded.name);
      const catalog = inspectSurfaceEmitter(container, {
        source: 'imported',
        name: typeof options.name === 'string' && options.name.trim()
          ? options.name.trim().slice(0, 240)
          : loaded.name,
        fileNames: loaded.fileNames,
      });
      if (catalog.primitives.length === 0) {
        throw new Error('Le modèle ne contient aucune primitive triangulée compatible à brûler.');
      }
      catalog.warnings.push(...loaded.warnings);
      const supportedIds = catalog.primitives.map((primitive) => primitive.info.id);
      buildAreaWeightedSurfaceSamples(
        catalog,
        supportedIds,
        Math.min(128, this.surfaceSampleCapacity),
        SURFACE_SAMPLE_SEED,
      );
      const assetId = options.assetId ?? this.createAssetId();
      const sceneInfo = this.createEmitterRecord({
        root: container,
        catalog,
        select: options.select ?? true,
        id: options.id ?? null,
        slot: options.slot ?? null,
        assetId,
        sourceFiles: files,
        selectedPrimitiveIds: options.selectedPrimitiveIds ?? null,
        material: options.material ?? createSurfaceMaterialAuthorState(),
        settings: options.settings ?? createEmitterSettingsFromControls(this.controlsSnapshot),
        lifecycle: options.lifecycle ?? 'burning',
        envelope: options.envelope ?? 1,
        transform: options.transform ?? null,
        timelineIgniteTriggered: options.timelineIgniteTriggered ?? false,
        timelineExtinguishTriggered: options.timelineExtinguishTriggered ?? false,
        deferFinalize: options.deferFinalize ?? false,
      });
      const created = sceneInfo?.emitters.find(
        (emitter) => emitter.id === sceneInfo.selectedEmitterId,
      );
      if (options.announce ?? true) {
        this.onStatus?.(
          `${loaded.name} ajouté · ${created?.model.selectedTriangles.toLocaleString('fr-FR') ?? 0} triangles · `
          + `${created?.allocatedSampleCount.toLocaleString('fr-FR') ?? 0} points alloués`,
        );
      }
      return sceneInfo;
    } catch (error) {
      if (container) disposeObjectTree(container);
      else disposeObjectTree(loaded.root);
      throw error;
    }
  },


  clearEmitterScene(this: VolumeEngineCoreHost, { announce = false }: { announce?: boolean } = {}) {
    this.assertAlive();
    this.waterSteam=null;
    this.transientFlowForces=[];
    this.breathSerial=0;
    this.burstProcessedTick=-1;
    this.challengeRun=null;
    this.emitterLoadGeneration += 1;
    safeDispose(this.dragControls);
    this.dragControls = undefined;
    this.floorFilmPresentation?.dispose();
    this.floorFilmPresentation = null;
    this.woodVfxPresentation?.dispose();
    this.woodVfxPresentation = null;
    for (const record of this.emitters.values()) {
      safeDispose(record.emitPass);
      disposeObjectTree(record.root);
    }
    this.emitters.clear();
    this.emitterOrder.length = 0;
    this.selectedEmitterId = null;
    this.nextEmitterSerial = 1;
    this.totalSurfaceSampleCount = 0;
    this.bumpEmitterSceneRevision();
    this.totalRequestedSurfaceSamples = 0;
    this.emitterSceneWarnings = [];
    this.surfacePositionAttribute?.array.fill(0);
    this.surfaceNormalAttribute?.array.fill(0);
    if (this.surfacePositionAttribute) this.surfacePositionAttribute.needsUpdate = true;
    if (this.surfaceNormalAttribute) this.surfaceNormalAttribute.needsUpdate = true;
    this.updateAllEmitterUniforms();
    this.markCollisionDirty('scène d’émetteurs vidée');
    this.emitEmitterInfo();
    if (announce) this.onStatus?.('Scène d’émetteurs vidée.');
    return this.getEmitterSceneInfo();
  },

  sanitizeEmitterName(this: VolumeEngineCoreHost, name: unknown, fallback = 'Émetteur') {
    const normalized = String(name ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    return normalized || fallback;
  },

  createUniqueEmitterName(this: VolumeEngineCoreHost, sourceName: string) {
    const base = this.sanitizeEmitterName(sourceName, 'Émetteur');
    const existing = new Set(
      [...this.emitters.values()].map((record) => record.catalog.name.toLocaleLowerCase('fr-FR')),
    );
    let candidate = `${base} — copie`;
    let suffix = 2;
    while (existing.has(candidate.toLocaleLowerCase('fr-FR'))) {
      candidate = `${base} — copie ${suffix}`;
      suffix += 1;
    }
    return candidate;
  },

  renameEmitter(this: VolumeEngineCoreHost, emitterId: string, name: string) {
    this.assertAlive();
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    const nextName = this.sanitizeEmitterName(name, record.catalog.name);
    record.catalog.name = nextName;
    if (record.info) record.info.name = nextName;
    record.root.name = nextName;
    this.emitEmitterInfo();
    this.onStatus?.(`Émetteur renommé : ${nextName}.`);
    return this.getEmitterSceneInfo();
  },

  setEmitterWorldTransform(
    this: VolumeEngineCoreHost,
    input: {
      emitterId?: string | null;
      position?: readonly [number, number, number];
      scale?: readonly [number, number, number];
      quaternion?: readonly [number, number, number, number];
    } = {},
  ) {
    this.assertAlive();
    const emitterId = typeof input.emitterId === 'string' && input.emitterId.length > 0
      ? input.emitterId
      : this.selectedEmitterId;
    const record = emitterId ? this.emitters.get(emitterId) : null;
    if (!record) return false;
    if (Array.isArray(input.position) && input.position.length === 3) {
      record.root.position.fromArray(input.position as number[]);
    }
    if (Array.isArray(input.quaternion) && input.quaternion.length === 4) {
      record.root.quaternion.fromArray(input.quaternion as number[]).normalize();
    }
    if (Array.isArray(input.scale) && input.scale.length === 3) {
      record.root.scale.fromArray(input.scale as number[]);
    }
    record.root.updateMatrixWorld(true);
    this.updateEmitterSpatialMetadata(record, { force: true });
    this.markCollisionDirty('pose émetteur');
    this.domainPressureDirty = true;
    this.emitEmitterInfo();
    return true;
  },

  async duplicateEmitter(this: VolumeEngineCoreHost, emitterId: string) {
    this.assertAlive();
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    if (this.emitters.size >= MAX_VOLUME_EMITTERS) {
      throw new Error(`Impossible de dupliquer : limite de ${MAX_VOLUME_EMITTERS} émetteurs atteinte.`);
    }
    this.updateEmitterSpatialMetadata(record);
    const name = this.createUniqueEmitterName(record.catalog.name);
    const position = record.root.position.clone();
    position.x += Math.max(0.5, record.worldBoundsSize.x * 0.65);
    const transform = {
      position: position.toArray(),
      quaternion: record.root.quaternion.toArray(),
      scale: record.root.scale.toArray(),
    };
    const common = {
      select: true,
      selectedPrimitiveIds: [...record.selectedPrimitiveIds],
      material: {
        ...record.material,
        overrides: { ...record.material.overrides },
      },
      settings: { ...record.settings },
      lifecycle: record.lifecycle,
      envelope: record.envelope,
      transform,
      timelineIgniteTriggered: record.timelineIgniteTriggered,
      timelineExtinguishTriggered: record.timelineExtinguishTriggered,
    };
    let result: VolumeEmitterSceneInfo | null | undefined;
    if (record.catalog.source === 'teapot') {
      const model = this.createTeapotModel(name);
      result = this.createEmitterRecord({ ...model, ...common });
    } else if (record.catalog.source === 'ground-flame') {
      const model = this.createGroundFlameModel(name);
      result = this.createEmitterRecord({ ...model, ...common });
    } else if (
      record.catalog.source === 'sphere'
      || record.catalog.source === 'box'
      || record.catalog.source === 'cylinder'
      || record.catalog.source === 'cone'
      || record.catalog.source === 'torus'
    ) {
      const model = this.createPrimitiveModel(record.catalog.source, name);
      result = this.createEmitterRecord({ ...model, ...common });
    } else {
      if (!record.sourceFiles?.length) {
        throw new Error('Les fichiers source de cet émetteur importé ne sont plus disponibles en session.');
      }
      result = await this.importEmitterFiles(record.sourceFiles, {
        ...common,
        assetId: record.assetId ?? undefined,
        name,
        announce: false,
      });
    }
    const duplicate = result?.emitters.find((emitter) => emitter.id === result.selectedEmitterId);
    this.onStatus?.(`${duplicate?.model.name ?? name} dupliqué dans un slot distinct.`);
    return result ?? this.getEmitterSceneInfo();
  },

  removeEmitter(this: VolumeEngineCoreHost, emitterId: string) {
    this.assertAlive();
    if (this.scriptedRigidMotion?.emitterId === emitterId) {
      this.rigidMotionCampaignGeneration += 1;
      this.stopScriptedRigidMotion({ restoreBase: false, announce: false });
    }
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    safeDispose(record.emitPass);
    this.floorFilmPresentation?.releaseRoot(record.root);
    this.woodVfxPresentation?.releaseRoot(record.root);
    disposeObjectTree(record.root);
    this.emitters.delete(emitterId);
    syncFloorFilmPresentation(this);
    this.emitterOrder = this.emitterOrder.filter((id) => id !== emitterId);
    if (this.selectedEmitterId === emitterId) {
      this.selectedEmitterId = this.emitterOrder[0] ?? null;
    }
    this.repackEmitterSamples();
    this.rebuildDragControls();
    this.markCollisionDirty('émetteur retiré');
    this.bumpEmitterSceneRevision();
    this.emitEmitterInfo();
    this.onStatus?.(`${record.catalog.name} retiré de la scène.`);
    return this.getEmitterSceneInfo();
  },

  selectEmitter(this: VolumeEngineCoreHost, emitterId: string) {
    if (!this.emitters.has(emitterId)) return this.getEmitterSceneInfo();
    if (this.scriptedRigidMotion && this.scriptedRigidMotion.emitterId !== emitterId) {
      this.rigidMotionCampaignGeneration += 1;
      this.stopScriptedRigidMotion({ restoreBase: true, announce: false });
    }
    this.selectedEmitterId = emitterId;
    this.rebuildDragControls();
    if (this.controlsSnapshot.collisionSourceMode === 'selected-emitter') {
      this.markCollisionDirty('émetteur collision sélectionné');
    }
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  setEmitterSelection(this: VolumeEngineCoreHost, emitterId: string, selectedPrimitiveIds: string[]) {
    this.assertAlive();
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    const supported = new Set(record.catalog.primitives.map((primitive) => primitive.info.id));
    record.selectedPrimitiveIds = [...new Set(selectedPrimitiveIds)]
      .filter((id) => supported.has(id));
    this.repackEmitterSamples();
    syncFloorFilmPresentation(this);
    if (this.controlsSnapshot.collisionSourceMode === 'combustible') {
      this.markCollisionDirty('sélection combustible modifiée');
    }
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  updateEmitterSettings(this: VolumeEngineCoreHost, emitterId: string, patch: Partial<VolumeEmitterSettings>) {
    this.assertAlive();
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    const previousSampleCount = record.settings.surfaceSampleCount;
    const previousObjectSequence=record.settings.woodVfxSource?.method===MATERIAL_VFX_SOURCE_METHOD;
    const previousTimeline = [
      record.settings.timelineEnabled,
      record.settings.igniteAt,
      record.settings.extinguishAt,
    ].join('|');
    record.settings = sanitizeEmitterSettings({ ...record.settings, ...patch });
    if('woodVfxSource' in patch && (record.settings.woodVfxSource?.method===MATERIAL_VFX_SOURCE_METHOD
      || previousObjectSequence)){
      this.applyEmitterLifecycleRuntime(record,{state:'off',envelope:0});
      delete record.woodVfxState;
    }
    if ('floorFilmSource' in patch) syncFloorFilmPresentation(this);
    if ('woodVfxSource' in patch) syncWoodVfxSources(this);
    const nextTimeline = [
      record.settings.timelineEnabled,
      record.settings.igniteAt,
      record.settings.extinguishAt,
    ].join('|');
    if (previousTimeline !== nextTimeline) {
      record.timelineIgniteTriggered = false;
      record.timelineExtinguishTriggered = false;
    }
    if (record.settings.surfaceSampleCount !== previousSampleCount) {
      this.repackEmitterSamples();
    }
    this.updateEmitterUniforms(record);
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  updateEmitterMaterial(this: VolumeEngineCoreHost, emitterId: string, patch: Parameters<VolumeEngineCoreHost['updateEmitterMaterial']>[1]) {
    this.assertAlive();
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    record.material = sanitizeSurfaceMaterialAuthorState(patch, record.material);
    if (record.settings.woodVfxSource) {
      syncWoodVfxSources(this);
      this.updateEmitterUniforms(record);
    }
    this.bumpEmitterSceneRevision();
    this.emitEmitterInfo();
    this.onStatus?.(record.settings.woodVfxSource
      ? `${record.catalog.name} · matière modifiée · Repréparer la séquence VFX.`
      : `${record.catalog.name} · matière ${record.material.presetId} préparée (non simulée).`);
    return this.getEmitterSceneInfo();
  },

  /**
   * Lifecycle helpers store `state`/`envelope`; engine records store `lifecycle`/`envelope`.
   * Mapping both ways is required — assigning beginIgnition(record) wrote `state` and left
   * `lifecycle` stale, then advanceEmitterLifecycle(record) read missing `state` and forced
   * envelope=0 every frame (invisible surface flame).
   */
  getEmitterLifecycleRuntime(this: VolumeEngineCoreHost, record: VolumeEmitterRecord) {
    return {
      state: record?.lifecycle ?? record?.state ?? 'off',
      envelope: Number.isFinite(record?.envelope) ? record.envelope : 0,
    };
  },

  applyEmitterLifecycleRuntime(this: VolumeEngineCoreHost, record: VolumeEmitterRecord, runtime: EmitterLifecycleRuntime) {
    if (!record || !runtime) return;
    if (record.settings.floorFilmSource && runtime.state !== record.lifecycle) {
      if (runtime.state === 'igniting') this.igniteAuthoredFloorFilm(record);
      if (runtime.state === 'extinguishing') this.stopAuthoredFloorFilm(record);
    }
    record.lifecycle = runtime.state;
    record.envelope = runtime.envelope;
    if (record.settings.woodVfxSource && record.woodVfxState
      && (runtime.state === 'extinguishing' || runtime.state === 'off')) {
      // User stop also takes effect in pause, without spending stock or time.
      record.woodVfxState.stopped = true;
      record.woodVfxState.gains.fill(0);
    }
    if ('state' in record) delete record.state;
  },

  igniteEmitter(this: VolumeEngineCoreHost, emitterId: string) {
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    this.applyEmitterLifecycleRuntime(
      record,
      beginIgnition(this.getEmitterLifecycleRuntime(record)),
    );
    this.updateEmitterUniforms(record);
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  extinguishEmitter(this: VolumeEngineCoreHost, emitterId: string) {
    const record = this.emitters.get(emitterId);
    if (!record) return this.getEmitterSceneInfo();
    this.applyEmitterLifecycleRuntime(
      record,
      beginExtinction(this.getEmitterLifecycleRuntime(record)),
    );
    this.updateEmitterUniforms(record);
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  igniteAllEmitters(this: VolumeEngineCoreHost) {
    for (const record of this.emitters.values()) {
      this.applyEmitterLifecycleRuntime(
        record,
        beginIgnition(this.getEmitterLifecycleRuntime(record)),
      );
    }
    this.updateAllEmitterUniforms();
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  extinguishAllEmitters(this: VolumeEngineCoreHost) {
    for (const record of this.emitters.values()) {
      this.applyEmitterLifecycleRuntime(
        record,
        beginExtinction(this.getEmitterLifecycleRuntime(record)),
      );
    }
    this.updateAllEmitterUniforms();
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  applyEmitterTemplateToAll(this: VolumeEngineCoreHost, settings: Partial<VolumeEmitterSettings>) {
    for (const record of this.emitters.values()) {
      const previousTimeline = [
        record.settings.timelineEnabled,
        record.settings.igniteAt,
        record.settings.extinguishAt,
      ].join('|');
      record.settings = sanitizeEmitterSettings({ ...record.settings, ...settings });
      const nextTimeline = [
        record.settings.timelineEnabled,
        record.settings.igniteAt,
        record.settings.extinguishAt,
      ].join('|');
      if (previousTimeline !== nextTimeline) {
        record.timelineIgniteTriggered = false;
        record.timelineExtinguishTriggered = false;
      }
    }
    this.repackEmitterSamples();
    this.updateAllEmitterUniforms();
    this.emitEmitterInfo();
    return this.getEmitterSceneInfo();
  },

  rewindTimeline(this: VolumeEngineCoreHost) {
    this.reset({ rewindTimeline: true });
    return this.getEmitterSceneInfo();
  },

  repackEmitterSamples(this: VolumeEngineCoreHost) {
    this.bumpEmitterSceneRevision();
    const records = this.emitterOrder.flatMap((id) => {
      const record = this.emitters.get(id);
      return record ? [record] : [];
    });
    const requests = records.map((record) => ({
      id: record.id,
      requested: clampSurfaceSampleCount(
        record.settings.surfaceSampleCount,
        this.surfaceSampleCapacity,
      ),
      enabled: record.selectedPrimitiveIds.length > 0,
    }));
    const allocation = allocateEmitterSampleBudget(requests, this.surfaceSampleCapacity);
    this.totalRequestedSurfaceSamples = requests.reduce(
      (sum, request) => sum + (request.enabled ? request.requested : 0),
      0,
    );

    this.surfacePositionAttribute?.array.fill(0);
    this.surfaceNormalAttribute?.array.fill(0);
    let offset = 0;
    for (const record of records) {
      const allocated = allocation.get(record.id) ?? 0;
      const sampleSet = buildAreaWeightedSurfaceSamples(
        record.catalog,
        record.selectedPrimitiveIds,
        allocated,
        SURFACE_SAMPLE_SEED ^ this.hashEmitterId(record.id),
      );
      const floatOffset = offset * 4;
      this.surfacePositionAttribute?.array.set(
        sampleSet.positions.subarray(0, sampleSet.sampleCount * 4),
        floatOffset,
      );
      this.surfaceNormalAttribute?.array.set(
        sampleSet.normals.subarray(0, sampleSet.sampleCount * 4),
        floatOffset,
      );
      record.sampleOffset = offset;
      record.allocatedSampleCount = sampleSet.sampleCount;
      record.requestedSampleCount = record.settings.surfaceSampleCount;
      record.selectedPrimitiveIds = [...sampleSet.selectedPrimitiveIds];
      record.info = createEmitterModelInfo(record.catalog, sampleSet, allocated);
      if (sampleSet.sampleCount > 0) {
        record.emissionLocalBounds.set(
          new THREE.Vector3(...sampleSet.boundsMinimum),
          new THREE.Vector3(...sampleSet.boundsMaximum),
        );
      } else {
        record.emissionLocalBounds.makeEmpty();
      }
      // Selection changes invalidate the cached source extent even at a stable pose.
      this.updateEmitterSpatialMetadata(record, { force: true });
      if (sampleSet.selectedArea > MAX_EMISSION_SURFACE_AREA) {
        record.info.warnings.push(
          `Aire ${sampleSet.selectedArea.toFixed(2)} plafonnée à ${MAX_EMISSION_SURFACE_AREA} dans le shader d’émission.`,
        );
      }
      if (allocated < record.settings.surfaceSampleCount && sampleSet.selectedArea > 0) {
        record.info.warnings.push(
          `Budget global : ${allocated.toLocaleString('fr-FR')} points alloués sur ${record.settings.surfaceSampleCount.toLocaleString('fr-FR')} demandés.`,
        );
      }
      offset += sampleSet.sampleCount;
      this.updateEmitterUniforms(record);
    }
    this.totalSurfaceSampleCount = offset;
    if (this.surfacePositionAttribute) this.surfacePositionAttribute.needsUpdate = true;
    if (this.surfaceNormalAttribute) this.surfaceNormalAttribute.needsUpdate = true;
    this.emitterSceneWarnings = this.totalRequestedSurfaceSamples > this.surfaceSampleCapacity
      ? [
        `Budget surfacique partagé : ${this.totalRequestedSurfaceSamples.toLocaleString('fr-FR')} points demandés pour ${this.surfaceSampleCapacity.toLocaleString('fr-FR')} disponibles.`,
      ]
      : [];
    syncWoodVfxSources(this);
    this.updateAllEmitterUniforms();
    return this.totalSurfaceSampleCount;
  },

  hashEmitterId(this: VolumeEngineCoreHost, id: string) {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  },

  cloneEmitterModelInfo(this: VolumeEngineCoreHost, info: VolumeEmitterModelInfo) {
    return {
      ...info,
      fileNames: [...info.fileNames],
      primitives: info.primitives.map((primitive) => ({ ...primitive })),
      selectedPrimitiveIds: [...info.selectedPrimitiveIds],
      warnings: [...info.warnings],
      boundsSize: [...info.boundsSize],
      boundsCenter: [...info.boundsCenter],
    };
  },

  /**
   * @param {{ metrics?: boolean }} [options]
   * metrics=true: reuse structural snapshot and only refresh dynamic fields
   * (envelope/speed/timeline) — avoids setFromObject + deep clone every 500 ms.
   */
  getEmitterSceneInfo(this: VolumeEngineCoreHost, options: { metrics?: boolean } = {}) {
    const forMetrics = Boolean(options.metrics);
    if (
      forMetrics
      && this.metricsEmitterSceneCache
      && this.metricsEmitterSceneCacheRevision === this.emitterSceneRevision
    ) {
      return this.refreshEmitterSceneInfoDynamic(this.metricsEmitterSceneCache);
    }

    this.combinedEmitterBounds.makeEmpty();
    const emitters = this.emitterOrder.flatMap((id) => {
        const record = this.emitters.get(id);
        if (!record) return [];
        this.updateEmitterSpatialMetadata(record);
        if (!record.worldBounds.isEmpty()) this.combinedEmitterBounds.union(record.worldBounds);
        return [{
          id: record.id,
          slot: record.slot,
          assetId: record.assetId ?? null,
          model: this.cloneEmitterModelInfo(record.info ?? {
            source: record.catalog.source,
            name: record.catalog.name,
            fileNames: [...record.catalog.fileNames],
            primitives: record.catalog.primitiveInfo.map((primitive) => ({ ...primitive })),
            selectedPrimitiveIds: [...record.selectedPrimitiveIds],
            totalArea: 0,
            selectedArea: 0,
            totalTriangles: 0,
            selectedTriangles: 0,
            sampleCapacity: 0,
            sampleCount: 0,
            unsupportedObjectCount: record.catalog.unsupportedObjectCount,
            warnings: [...record.catalog.warnings],
            boundsSize: [0, 0, 0],
            boundsCenter: [0, 0, 0],
          }),
          material: {
            ...record.material,
            overrides: { ...record.material.overrides },
          },
          settings: sanitizeEmitterSettings(record.settings),
          lifecycle: record.lifecycle,
          envelope: record.envelope,
          sampleOffset: record.sampleOffset,
          allocatedSampleCount: record.allocatedSampleCount,
          worldBoundsSize: [
            record.worldBoundsSize.x,
            record.worldBoundsSize.y,
            record.worldBoundsSize.z,
          ],
          worldBoundsCenter: [
            record.worldBoundsCenter.x,
            record.worldBoundsCenter.y,
            record.worldBoundsCenter.z,
          ],
          speed: record.speed,
          transform: {
            position: record.root.position.toArray(),
            quaternion: record.root.quaternion.toArray(),
            scale: record.root.scale.toArray(),
          },
          timelineIgniteTriggered: record.timelineIgniteTriggered,
          timelineExtinguishTriggered: record.timelineExtinguishTriggered,
          ...floorFilmObservation(this, record),
          ...woodVfxObservation(record),
        }];
      });
    if (this.combinedEmitterBounds.isEmpty()) {
      this.combinedEmitterSize.set(0, 0, 0);
      this.combinedEmitterCenter.set(0, 0, 0);
    } else {
      this.combinedEmitterBounds.getSize(this.combinedEmitterSize);
      this.combinedEmitterBounds.getCenter(this.combinedEmitterCenter);
    }
    const info = {
      emitters,
      selectedEmitterId: this.selectedEmitterId,
      maxEmitters: MAX_VOLUME_EMITTERS,
      sampleCapacity: this.surfaceSampleCapacity,
      allocatedSamples: this.totalSurfaceSampleCount,
      requestedSamples: this.totalRequestedSurfaceSamples,
      activeEmitterCount: emitters.filter(isEmitterSourceActive).length,
      timelineTime: this.simulationTime,
      timelineClearTriggered: this.timelineClearTriggered,
      combinedBoundsSize: [
        this.combinedEmitterSize.x,
        this.combinedEmitterSize.y,
        this.combinedEmitterSize.z,
      ],
      combinedBoundsCenter: [
        this.combinedEmitterCenter.x,
        this.combinedEmitterCenter.y,
        this.combinedEmitterCenter.z,
      ],
      warnings: [...this.emitterSceneWarnings],
    } as unknown as VolumeEmitterSceneInfo;
    this.metricsEmitterSceneCache = info;
    this.metricsEmitterSceneCacheRevision = this.emitterSceneRevision;
    return info;
  },

  /** Patch dynamic fields on a cached structural scene snapshot (metrics path). */
  refreshEmitterSceneInfoDynamic(this: VolumeEngineCoreHost, cached: VolumeEmitterSceneInfo) {
    const emitters = cached.emitters.map((item) => {
      const record = this.emitters.get(item.id);
      if (!record) return item;
      return {
        ...item,
        // Keep model label fresh on rename without full setFromObject rebuild.
        model: record.info
          ? { ...item.model, name: record.info.name, selectedArea: record.info.selectedArea }
          : item.model,
        material: {
          ...record.material,
          overrides: { ...record.material.overrides },
        },
        settings: sanitizeEmitterSettings(record.settings),
        lifecycle: record.lifecycle,
        envelope: record.envelope,
        speed: record.speed,
        sampleOffset: record.sampleOffset,
        allocatedSampleCount: record.allocatedSampleCount,
        timelineIgniteTriggered: record.timelineIgniteTriggered,
        timelineExtinguishTriggered: record.timelineExtinguishTriggered,
        ...floorFilmObservation(this, record),
        ...woodVfxObservation(record),
      };
    });
    return {
      ...cached,
      emitters,
      selectedEmitterId: this.selectedEmitterId,
      allocatedSamples: this.totalSurfaceSampleCount,
      requestedSamples: this.totalRequestedSurfaceSamples,
      activeEmitterCount: emitters.filter(isEmitterSourceActive).length,
      timelineTime: this.simulationTime,
      timelineClearTriggered: this.timelineClearTriggered,
      warnings: [...this.emitterSceneWarnings],
    };
  },

  bumpEmitterSceneRevision(this: VolumeEngineCoreHost) {
    this.emitterSceneRevision = (this.emitterSceneRevision ?? 0) + 1;
    this.metricsEmitterSceneCache = null;
    this.metricsEmitterSceneCacheRevision = -1;
  },

  emitEmitterInfo(this: VolumeEngineCoreHost) {
    this.publishEmitterInfo(this.getEmitterSceneInfo());
  },

  publishEmitterInfo(this: VolumeEngineCoreHost, info: VolumeEmitterSceneInfo) {
    const publishKey = [
      this.emitterSceneRevision,
      info.selectedEmitterId ?? '',
      info.allocatedSamples,
      info.requestedSamples,
      info.activeEmitterCount,
      info.timelineTime.toFixed(6),
      info.timelineClearTriggered ? 1 : 0,
      ...info.emitters.flatMap((emitter) => [
        emitter.id,
        emitter.lifecycle,
        emitter.envelope.toFixed(6),
        emitter.speed.toFixed(6),
        emitter.timelineIgniteTriggered ? 1 : 0,
        emitter.timelineExtinguishTriggered ? 1 : 0,
        emitter.floorFilmSourceState ?? '',
        emitter.floorFilmStockFraction?.toFixed(6) ?? '',
        emitter.woodVfxPhase ?? '',
        emitter.woodVfxStockFraction?.toFixed(6) ?? '',
        ...emitter.transform.position.map((value) => value.toFixed(6)),
        ...emitter.transform.quaternion.map((value) => value.toFixed(6)),
        ...emitter.transform.scale.map((value) => value.toFixed(6)),
      ]),
    ].join('|');
    if (publishKey === this.lastEmitterInfoPublishKey) return false;
    this.lastEmitterInfoPublishKey = publishKey;
    this.onEmitterInfo?.(info);
    return true;
  },

  updateEmitterSpatialMetadata(this: VolumeEngineCoreHost, record: VolumeEmitterRecord, options: { force?: boolean } = {}) {
    if (!record?.root) return;
    const force = Boolean(options.force);
    record.root.updateMatrixWorld(true);
    const elements = record.root.matrixWorld.elements;
    let poseChanged = force || !record.spatialMetadataReady || !record.matrixWorldCache;
    if (!poseChanged) {
      const cached = record.matrixWorldCache;
      for (let index = 0; index < 16; index += 1) {
        if (Math.abs(cached[index] - elements[index]) > 1e-7) {
          poseChanged = true;
          break;
        }
      }
    }
    if (!poseChanged) {
      // Pose stable: reuse last AABB / center (typical ground-flame idle case).
      return;
    }
    if (record.matrixWorldCache) {
      record.matrixWorldCache.set(elements);
    } else {
      record.matrixWorldCache = Float32Array.from(elements);
    }
    record.worldBounds.setFromObject(record.root);
    if (record.worldBounds.isEmpty()) {
      record.localSize.set(1, 1, 1);
      record.localCenter.set(0, 0.5, 0);
      record.worldBoundsSize.set(0, 0, 0);
      record.worldBoundsCenter.set(0, 0, 0);
    } else {
      record.worldBounds.getSize(record.localSize);
      record.worldBounds.getCenter(record.worldCenter);
      record.worldBounds.getSize(record.worldBoundsSize);
      record.worldBounds.getCenter(record.worldBoundsCenter);
      const worldInverse = tryInvertMatrix4(record.root.matrixWorld);
      if (worldInverse.matrix) {
        record.localCenter.copy(record.worldCenter).applyMatrix4(worldInverse.matrix);
      } else {
        record.localCenter.set(0, 0.5, 0);
      }
    }
    record.radius = Math.max(
      0.25,
      Math.max(record.localSize.x, record.localSize.y, record.localSize.z) * 0.5,
    );
    record.worldCenter.copy(record.localCenter).applyMatrix4(record.root.matrixWorld);
    // Keep whole-object bounds for framing, collisions and domain clamping.
    // The fallback volume source and fire light follow only selected surfaces.
    if (record.emissionLocalBounds) {
      record.emissionWorldBounds.copy(record.emissionLocalBounds).applyMatrix4(record.root.matrixWorld);
      record.emissionWorldBounds.getCenter(record.emissionWorldCenter);
      record.emissionWorldBounds.getSize(record.emissionWorldSize);
      record.emissionRadius = record.emissionWorldBounds.isEmpty() ? 0 : Math.max(0.25,
        record.emissionWorldSize.x * 0.5, record.emissionWorldSize.y * 0.5, record.emissionWorldSize.z * 0.5);
    }
    if (record.pointLight) {
      if (record.emissionLocalBounds && !record.emissionLocalBounds.isEmpty()) {
        record.emissionLocalBounds.getCenter(record.pointLight.position);
      } else {
        record.pointLight.position.copy(record.localCenter);
      }
      record.pointLight.position.y = flamePointLightLocalY(record.pointLight.position.y, record.root.scale.y, this.controlsSnapshot.flickerAmount);
    }
    record.spatialMetadataReady = true;
  },

  updateEmitterUniforms(this: VolumeEngineCoreHost, record: VolumeEmitterRecord,time=this.simulationTime) {
    if (!record?.uMatrix) return;
    const masterActivity = this.controlsSnapshot.emissionEnabled ? 1 : 0;
    const activity = THREE.MathUtils.clamp(record.envelope * masterActivity, 0, 1)
      * (record.settings.floorFilmSource ? 0 : 1)
      * (record.settings.woodVfxSource && (!this.interactiveMaterialsEnabled || !woodVfxHasEmission(record)) ? 0 : 1)
      * (record.allocatedSampleCount > 0 ? 1 : 0);
    record.root.updateMatrixWorld(true);
    record.uMatrix.value.copy(record.root.matrixWorld);
    record.uSampleOffset.value = record.sampleOffset;
    record.uSampleCount.value = record.allocatedSampleCount;
    record.uDensity.value = record.settings.smokeDensity;
    record.uTemperature.value = record.settings.temperature;
    const selectedArea = record.info?.selectedArea
      ?? record.catalog?.selectedArea
      ?? 0;
    record.uArea.value = Math.min(
      Number.isFinite(selectedArea) ? selectedArea : 0,
      MAX_EMISSION_SURFACE_AREA,
    );
    const burstGain=(this.authoredFlowForces?.length??0)<8?burstEmissionGain(record.settings.burstEvents,time):1;
    record.uEmissionRate.value = record.settings.surfaceEmissionRate*burstGain;
    record.uEnvelope.value = record.settings.directionalSource ? 0 : activity;
    record.uSpeed.value = record.speed;
    record.uMotionBoost.value = record.settings.motionBoost;
    const gains = record.woodVfxState?.gains;
    record.uWoodEmissionGains?.value?.set?.(
      record.settings.woodVfxSource ? (gains?.[0] ?? 0) : 1,
      record.settings.woodVfxSource ? (gains?.[1] ?? 0) : 1,
      record.settings.woodVfxSource ? (gains?.[2] ?? 0) : 1,
      record.settings.woodVfxSource ? (gains?.[3] ?? 0) : 1,
    );
    if (record.uWoodDoseScale) record.uWoodDoseScale.value = record.settings.woodVfxSource
      ? record.settings.woodVfxSource.method===MATERIAL_VFX_SOURCE_METHOD?MATERIAL_VFX_SURFACE_DOSE_GAIN:WOOD_VFX_SURFACE_DOSE_GAIN : 1;

    const windSlot = this.emitterWindSlots[record.slot];
    if (windSlot) {
      if(windSlot.floorBurstGain){windSlot.floorBurstGain.value=record.settings.floorFilmSource?burstGain:1;const film=record.settings.floorFilmSource;if(film)windSlot.floorBurstEllipse?.value.set(...film.centerXZ,...film.radiiXZ);}
      if (windSlot.surfaceLocalSeed) windSlot.surfaceLocalSeed.value = record.settings.vfxSeedShape === 'upward-disc-v1' ? 1 : 0;
      const sourceCenter = record.emissionWorldCenter ?? record.worldCenter;
      windSlot.centerRadius.value.set(
        sourceCenter.x,
        sourceCenter.y,
        sourceCenter.z,
        record.emissionRadius ?? record.radius,
      );
      windSlot.velocityStrength.value.set(
        record.velocity.x,
        record.velocity.y,
        record.velocity.z,
        record.settings.windStrength,
      );
      // Slot volumetric seed must track inspector density / T° / débit.
      if (windSlot.emissionInject?.value) {
        windSlot.emissionInject.value.set(
          record.settings.woodVfxSource ? 0 : record.settings.smokeDensity,
          record.settings.woodVfxSource ? 0 : record.settings.temperature,
          record.settings.woodVfxSource ? 0 : record.settings.surfaceEmissionRate*burstGain,
        );
      }
      windSlot.activity.value = record.settings.directionalSource ? 0 : activity;
    }
  },

  updateAllEmitterUniforms(this: VolumeEngineCoreHost, time = this.simulationTime) {
    const occupiedSlots = new Set<number>();
    for (const record of this.emitters.values()) {
      occupiedSlots.add(record.slot);
      this.updateEmitterUniforms(record,time);
    }
    this.emitterWindSlots.forEach((slot, index) => {
      if (occupiedSlots.has(index)) return;
      slot.centerRadius.value.set(0, 0, 0, 0);
      slot.velocityStrength.value.set(0, 0, 0, 0);
      slot.emissionInject?.value?.set?.(0, 0, 0);
      if (slot.surfaceLocalSeed) slot.surfaceLocalSeed.value = 0;
      slot.activity.value = 0;
      if(slot.floorBurstGain)slot.floorBurstGain.value=1;
    });
    if(this.directionalSourceSlots)syncDirectionalSources(this,time);
  },

  processEmitterTimeline(this: VolumeEngineCoreHost, controls: VolumeControls, nextTime: number) {
    if (controls.timelineEnabled) {
      for (const record of this.emitters.values()) {
        if (!record.settings.timelineEnabled) continue;
        if (!record.timelineIgniteTriggered && nextTime >= record.settings.igniteAt) {
          record.timelineIgniteTriggered = true;
          this.applyEmitterLifecycleRuntime(
            record,
            beginIgnition(this.getEmitterLifecycleRuntime(record)),
          );
        }
        if (!record.timelineExtinguishTriggered && nextTime >= record.settings.extinguishAt) {
          record.timelineExtinguishTriggered = true;
          this.applyEmitterLifecycleRuntime(
            record,
            beginExtinction(this.getEmitterLifecycleRuntime(record)),
          );
        }
      }
      if (
        controls.timelineClearEnabled
        && !this.timelineClearTriggered
        && nextTime >= controls.timelineClearAt
      ) {
        this.timelineClearTriggered = true;
        this.timelineClearDispatchPending = true;
      }
    }

    for (const record of this.emitters.values()) {
      this.applyEmitterLifecycleRuntime(
        record,
        advanceEmitterLifecycle(
          this.getEmitterLifecycleRuntime(record),
          record.settings,
          SIMULATION_STEP,
        ),
      );
    }
    this.updateAllEmitterUniforms(nextTime);
  },

  resetEmitterTimelineState(this: VolumeEngineCoreHost) {
    this.timelineClearTriggered = false;
    this.timelineClearDispatchPending = false;
    for (const record of this.emitters.values()) {
      record.timelineIgniteTriggered = false;
      record.timelineExtinguishTriggered = false;
      if (record.settings.timelineEnabled) {
        record.lifecycle = 'off';
        record.envelope = 0;
      } else {
        record.lifecycle = 'burning';
        record.envelope = 1;
      }
      record.speed = 0;
      record.velocity.set(0, 0, 0);
      record.previousPosition.copy(record.worldCenter);
    }
    this.updateAllEmitterUniforms();
  },
};

export function attachVolumeEmitterSceneOps(ctor: VolumeRenderOpsCtor) {
  Object.assign(ctor.prototype, volumeEmitterSceneOps);
}
