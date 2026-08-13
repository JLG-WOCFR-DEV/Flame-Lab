import type { VolumeBrowserBaselineFixture } from '../types';

export const VOLUME_BROWSER_BASELINE_FIXTURE_LABELS: Record<VolumeBrowserBaselineFixture, string> = {
  teapot: 'Théière Three.js',
  'closed-cube': 'Cube fermé',
  'open-plane': 'Plan ouvert',
  'cracked-box': 'Boîte fissurée',
  'fragmented-solids': 'Solides fragmentés',
};

const VOLUME_BROWSER_BASELINE_FIXTURE_DESCRIPTIONS: Record<VolumeBrowserBaselineFixture, string> = {
  teapot: 'Fixture de régression Three.js utilisée par le moteur volumétrique principal.',
  'closed-cube': 'Volume fermé simple, attendu avec intérieur rempli et risque de fuite faible.',
  'open-plane': 'Surface ouverte verticale, attendue sans intérieur fermé.',
  'cracked-box': 'Coque presque fermée avec une fente volontaire, destinée au diagnostic de fuite.',
  'fragmented-solids': 'Un solide principal et un petit fragment déconnecté pour tester les composantes.',
};

export function getBuiltinCollisionFixtureDescription(
  fixture: VolumeBrowserBaselineFixture,
): string {
  return VOLUME_BROWSER_BASELINE_FIXTURE_DESCRIPTIONS[fixture];
}
