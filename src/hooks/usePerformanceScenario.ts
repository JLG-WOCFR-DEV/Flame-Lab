import { useMemo } from 'react';
import { fingerprintPerformanceScenario } from '../diagnostics/performanceSessionComparison';
import type {
  BackendMode,
  FlameControls,
  VolumeControls,
  VolumeEmitterSceneInfo,
} from '../types';

export interface PerformanceScenarioIdentity {
  key: string;
  label: string;
}

export function usePerformanceScenario(
  backend: BackendMode,
  planarControls: FlameControls,
  volumeControls: VolumeControls,
  emitterScene: VolumeEmitterSceneInfo,
): PerformanceScenarioIdentity {
  return useMemo(() => {
    if (backend === 'planar2d') {
      return {
        key: fingerprintPerformanceScenario({ backend, controls: planarControls }),
        label: `Planar2D · obstacle ${planarControls.obstacleMode}`,
      };
    }

    const emitters = emitterScene.emitters
      .toSorted((left, right) => left.slot - right.slot)
      .map((emitter) => ({
        slot: emitter.slot,
        assetId: emitter.assetId,
        source: emitter.model.source,
        files: emitter.model.fileNames,
        primitiveIds: emitter.model.selectedPrimitiveIds,
        totalTriangles: emitter.model.totalTriangles,
        settings: emitter.settings,
        transform: emitter.transform,
      }));
    return {
      key: fingerprintPerformanceScenario({
        backend,
        controls: volumeControls,
        emitters,
      }),
      label: `${emitters.length} émetteur(s) · collisions ${volumeControls.collisionsEnabled ? 'actives' : 'inactives'}`,
    };
  }, [backend, emitterScene, planarControls, volumeControls]);
}
