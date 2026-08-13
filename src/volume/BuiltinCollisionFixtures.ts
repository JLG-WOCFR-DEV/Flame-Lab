import * as THREE from 'three/webgpu';
import type { VolumeBrowserBaselineFixture } from '../types';
import { inspectSurfaceEmitter, type SurfaceEmitterCatalog } from './SurfaceEmitterSampler';
import { VOLUME_BROWSER_BASELINE_FIXTURE_LABELS } from './collisionFixtureCatalog';

export {
  getBuiltinCollisionFixtureDescription,
  VOLUME_BROWSER_BASELINE_FIXTURE_LABELS,
} from './collisionFixtureCatalog';

export interface BuiltinCollisionFixtureModel {
  root: THREE.Group;
  catalog: SurfaceEmitterCatalog;
  emissiveMaterials: THREE.Material[];
}

interface FixtureDefinition {
  build: (material: THREE.MeshStandardMaterial) => THREE.Group;
}

function createFixtureMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0x1c1c24,
    roughness: 0.78,
    metalness: 0.22,
    side: THREE.DoubleSide,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  material.name = 'Flame Lab collision baseline material';
  return material;
}

function addMesh(
  root: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  position: readonly [number, number, number] = [0, 0, 0],
  rotation: readonly [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

function buildClosedCube(material: THREE.MeshStandardMaterial): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Fixture collision · cube fermé';
  addMesh(
    root,
    new THREE.BoxGeometry(2.4, 2.4, 2.4, 2, 2, 2),
    material,
    'Closed cube shell',
    [0, 1.2, 0],
  );
  return root;
}

function buildOpenPlane(material: THREE.MeshStandardMaterial): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Fixture collision · plan ouvert';
  addMesh(
    root,
    new THREE.PlaneGeometry(4.4, 3.6, 22, 18),
    material,
    'Open vertical plane',
    [0, 1.8, 0],
  );
  return root;
}

function buildCrackedBox(material: THREE.MeshStandardMaterial): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Fixture collision · boîte fissurée';
  const size = 2.8;
  const half = size * 0.5;
  const gap = 0.24;
  const stripWidth = (size - gap) * 0.5;
  const stripOffset = gap * 0.5 + stripWidth * 0.5;

  addMesh(root, new THREE.PlaneGeometry(size, size, 8, 8), material, 'Back wall', [0, half, -half], [0, Math.PI, 0]);
  addMesh(root, new THREE.PlaneGeometry(size, size, 8, 8), material, 'Left wall', [-half, half, 0], [0, -Math.PI / 2, 0]);
  addMesh(root, new THREE.PlaneGeometry(size, size, 8, 8), material, 'Right wall', [half, half, 0], [0, Math.PI / 2, 0]);
  addMesh(root, new THREE.PlaneGeometry(size, size, 8, 8), material, 'Bottom wall', [0, 0, 0], [Math.PI / 2, 0, 0]);
  addMesh(root, new THREE.PlaneGeometry(size, size, 8, 8), material, 'Top wall', [0, size, 0], [-Math.PI / 2, 0, 0]);
  addMesh(root, new THREE.PlaneGeometry(stripWidth, size, 8, 8), material, 'Front wall left', [-stripOffset, half, half]);
  addMesh(root, new THREE.PlaneGeometry(stripWidth, size, 8, 8), material, 'Front wall right', [stripOffset, half, half]);
  return root;
}

function buildFragmentedSolids(material: THREE.MeshStandardMaterial): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Fixture collision · solides fragmentés';
  addMesh(
    root,
    new THREE.BoxGeometry(2.2, 2.2, 2.2, 2, 2, 2),
    material,
    'Primary closed solid',
    [-0.55, 1.1, 0],
  );
  addMesh(
    root,
    new THREE.BoxGeometry(0.34, 0.34, 0.34),
    material,
    'Small disconnected fragment',
    [1.55, 0.17, 0.45],
  );
  return root;
}

const FIXTURE_DEFINITIONS: Record<Exclude<VolumeBrowserBaselineFixture, 'teapot'>, FixtureDefinition> = {
  'closed-cube': {
    build: buildClosedCube,
  },
  'open-plane': {
    build: buildOpenPlane,
  },
  'cracked-box': {
    build: buildCrackedBox,
  },
  'fragmented-solids': {
    build: buildFragmentedSolids,
  },
};

export function createBuiltinCollisionFixture(
  fixture: Exclude<VolumeBrowserBaselineFixture, 'teapot'>,
): BuiltinCollisionFixtureModel {
  const definition = FIXTURE_DEFINITIONS[fixture];
  const material = createFixtureMaterial();
  const root = definition.build(material);
  root.updateMatrixWorld(true);
  const catalog = inspectSurfaceEmitter(root, {
    source: 'teapot',
    name: `Baseline · ${VOLUME_BROWSER_BASELINE_FIXTURE_LABELS[fixture]}`,
    fileNames: [],
  });
  catalog.warnings.push(
    'Fixture de baseline temporaire : elle est restaurée automatiquement à la fin de la campagne.',
  );
  return {
    root,
    catalog,
    emissiveMaterials: [material],
  };
}
