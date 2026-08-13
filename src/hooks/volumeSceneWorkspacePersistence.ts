import { sceneAssetStore } from '../scene/SceneAssetStore';
import type { VolumeSceneSessionSnapshot } from '../types';

export async function persistVolumeSnapshotAssets(
  snapshot: VolumeSceneSessionSnapshot,
): Promise<string[]> {
  // A scene contains at most eight asset IDs. Registrations are independent;
  // the returned lookup remains deterministic because it follows the document.
  await Promise.all(snapshot.assets.map((asset) => (
    sceneAssetStore.registerFiles(asset.files, asset.id)
  )));
  return sceneAssetStore.getNonPersistentSceneAssetIds(snapshot.document);
}
