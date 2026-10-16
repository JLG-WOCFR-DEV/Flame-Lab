import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createServer } from 'vite';

const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { VOLUME_QUALITY_PROFILES } = await vite.ssrLoadModule('/src/volume/quality.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { applyStudioSurfaceFill, STUDIO_SURFACE_LIGHTING_METHOD } =
    await vite.ssrLoadModule('/src/volume/studioSurfaceLighting.ts');
  assert.equal(STUDIO_SURFACE_LIGHTING_METHOD, 'studio-surface-fill-without-ibl-v1');
  const host = { profile: VOLUME_QUALITY_PROFILES.low,
    controlsSnapshot: { ...DEFAULT_VOLUME_CONTROLS, keyLightIntensity: 65, exposure: 1.05 },
    scene: new THREE.Scene(), volumeWorldSize: new THREE.Vector3(10, 8, 10),
    volumeCenter: new THREE.Vector3(0, 4, 0), domainBottomY: 0,
    materials: [], geometries: [], textures: [], renderer: {},
    uKeyLightPosition: { value: new THREE.Vector3() } };
  try {
    VolumeFireEngine.prototype.createSceneObjects.call(host, { addDefaultEmitter: false });
    assert.equal(host.environmentTarget, null, 'Économe keeps IBL disabled');
    assert.equal(host.scene.environment, null);
    assert.equal(host.controlsSnapshot.exposure, 1.05, 'No exposure compensation');
    assert.equal(host.controlsSnapshot.keyLightIntensity, 65, 'No key light compensation');
    // Ambient + hemisphere irradiance in linear RGB. This is a CPU lighting
    // proxy for unlit-side readability, not a rendered-pixel or physical oracle.
    const irradiance = normalY => {
      const sky = (normalY + 1) / 2;
      return host.hemiLight.groundColor.clone().lerp(host.hemiLight.color, sky)
        .multiplyScalar(host.hemiLight.intensity)
        .add(host.ambientLight.color.clone().multiplyScalar(host.ambientLight.intensity));
    };
    const samples = [-1, 0, 1].map(y => ({ normalY: y, rgb: irradiance(y).toArray() }));
    console.log(JSON.stringify({ method: 'studio-surface-fill-readability-proxy-v1', samples }));
    for (const { normalY, rgb } of samples) {
      assert.ok(Math.min(...rgb) >= .65,
        `Cold surfaces facing normal Y=${normalY} need indirect fill without a plume or IBL; got ${rgb}`);
      assert.ok(Math.max(...rgb) <= 3, 'Keep the fallback bounded; do not wash out the preview');
      assert.ok(Math.max(...rgb) / Math.min(...rgb) < 1.8, 'Fill must preserve readable material colors');
    }
    assert.equal(host.ambientLight.layers.mask, 1, 'Fill stays outside the volumetric layer');
    assert.equal(host.hemiLight.layers.mask, 1);
    assert.equal(host.scene.children.filter(node => node.isAmbientLight || node.isHemisphereLight).length, 2);
    assert.equal(host.keyLight.castShadow, false, 'Do not restore expensive low-profile shadows');
    assert.equal(host.profile.environmentIbl, false);
    assert.equal(host.profile.studioFloorFilm, false);
    assert.equal(host.profile.cheapVolumeSampling, true);
    // Actual environment availability selects the fill, including a failed
    // optional environment. Reuse lights and preserve the historical IBL look.
    const ambient = host.ambientLight, hemisphere = host.hemiLight;
    const fallback = samples;
    applyStudioSurfaceFill(ambient, hemisphere, true);
    assert.equal(ambient.color.getHex(), 0x2a2c38);
    assert.equal(ambient.intensity, .28);
    assert.equal(hemisphere.color.getHex(), 0x6a7390);
    assert.equal(hemisphere.groundColor.getHex(), 0x1a1612);
    assert.equal(hemisphere.intensity, .42);
    applyStudioSurfaceFill(ambient, hemisphere, false);
    applyStudioSurfaceFill(ambient, hemisphere, false);
    assert.deepEqual([-1, 0, 1].map(y => ({ normalY: y, rgb: irradiance(y).toArray() })), fallback,
      'Repeated fallback setup does not accumulate intensity');
    assert.equal(host.ambientLight, ambient);
    assert.equal(host.hemiLight, hemisphere);
    applyStudioSurfaceFill(ambient, hemisphere, true, .05);
    assert.equal(ambient.intensity,.28*.05);assert.equal(hemisphere.intensity,.42*.05);
    applyStudioSurfaceFill(ambient, hemisphere, false, 0);
    assert.equal(ambient.intensity,0);assert.equal(hemisphere.intensity,0);
    applyStudioSurfaceFill(ambient, hemisphere, false, 'invalid');
    assert.deepEqual([-1,0,1].map(y=>({normalY:y,rgb:irradiance(y).toArray()})),fallback,'Invalid or missing studio scale restores the historical fill');
  } finally {
    for (const value of [...host.materials, ...host.geometries, ...host.textures]) value.dispose();
    host.scene.traverse(node => { if (node.isLight) node.dispose(); });
  }
  console.log('[studio-surface-lighting] PASS: actual low-profile scene, bounded indirect fill, unchanged budget and layers; native pixel proof separate.');
} finally { await vite.close(); }
