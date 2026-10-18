import {
  createAuthoredFlowForce,
  MAX_AUTHORED_FLOW_FORCES,
  type AuthoredFlowForce,
} from '../volume/authoredFlowForces.ts';
import { sanitizeVolumeDomain } from '../volume/domain.ts';
import type { VolumeControls } from '../types';

export const SIMPLE_WIND_ID = 'simple-wind-v1';
type WindControls = Pick<VolumeControls, 'flowForces' | 'domainWidth' | 'domainHeight'
  | 'domainDepth' | 'domainCenterX' | 'domainCenterZ' | 'domainBottomOffset'>;

/** Own only this UI force. Authored forces are never replaced to make room. */
export function readSimpleWind(controls: WindControls) {
  const forces = controls.flowForces ?? [];
  const force = forces.find(item => item.id === SIMPLE_WIND_ID);
  return {
    available: force ? force.kind === 'wind' : forces.length < MAX_AUTHORED_FLOW_FORCES,
    strength: force?.enabled ? force.strength : 0,
    direction: force ? (Math.atan2(force.axis[2], force.axis[0]) * 180 / Math.PI + 360) % 360 : 0,
  };
}

export function patchSimpleWind(
  controls: WindControls,
  patch: { strength?: number; direction?: number },
): AuthoredFlowForce[] | null {
  const state = readSimpleWind(controls);
  if (!state.available || Object.values(patch).some(value => !Number.isFinite(value))) return null;
  const forces = controls.flowForces ?? [];
  const domain = sanitizeVolumeDomain(controls);
  const angle = (patch.direction ?? state.direction) * Math.PI / 180;
  const existing = forces.find(force => force.id === SIMPLE_WIND_ID);
  const force: AuthoredFlowForce = {
    ...(existing ?? {
      ...createAuthoredFlowForce('wind', SIMPLE_WIND_ID),
      name: 'Vent Simple · visuel',
      center: [domain.centerX, domain.centerY, domain.centerZ],
      radius: Math.min(100, domain.diagonal * 2),
      duration: 3600,
    }),
    enabled: true,
    strength: Math.max(-20, Math.min(20, patch.strength ?? state.strength)),
    axis: [Math.cos(angle), 0, Math.sin(angle)],
  };
  return existing ? forces.map(item => item.id === SIMPLE_WIND_ID ? force : item) : [...forces, force];
}
