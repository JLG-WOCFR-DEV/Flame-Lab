import type { ToolId } from '../core/tools.ts';

export type IconName = ToolId | 'hearthside' | 'forward' | 'grimoire' | 'paddle' | 'sliders' | 'close' | 'more' | 'reset' | 'flame' | 'share' | 'photo' | 'undo' | 'redo' | 'layers' | 'play' | 'pause' | 'step' | 'gauge' | 'export' | 'pyro' | 'moon' | 'workshop' | 'orbit' | 'cinema' | 'eye' | 'spectacle' | 'replay' | 'house' | 'match' | 'clip' | 'muted' | 'save';
const paths: Record<IconName, string> = {
  none: 'M12 3a9 9 0 1 0 9 9M12 3v5m0-5 4 3M8 12a4 4 0 1 0 4-4',
  lance: 'm3 16 5-5 5 5-5 5zm6-6 3-3m2 6 3-3m-3-7c4 0 2 4 6 4-3 1-1 5-5 5',
  souffle: 'M3 8h11a3 3 0 1 0-3-3M3 12h16a2 2 0 1 1-2 2M3 16h6a3 3 0 1 1-3 3',
  eau: 'M6 10h9l1 10H5l1-10Zm1 0V8a3 3 0 0 1 6 0v2M6 12H4a2 2 0 0 0 0 4h1m10-2 5-6 1 1-5 9m3-11 3 3',
  etincelle: 'm13 2-8 12h6l-1 8 9-13h-7z',
  explosion: 'm12 2 2 6 6-3-3 6 5 2-6 2 3 6-6-3-2 4-1-6-6 3 3-6-5-2 6-2-3-6 6 3z',
  gaz: 'M8 21c-6-4 7-5 2-10S5 5 9 2m6 19c-6-4 7-5 2-10s-5-6-1-9',
  porte: 'M3 15h10l2-1.5h2M6 15v4h3v-4m10-9c1.6 1.2 2 2.8 1 4.5M16.5 7c2.2 1.6 2.6 4.2 1.2 6.5',
  // C68: an open book with a small spiral (original).
  grimoire: 'M12 6C10 4.5 6 4 3 5v14c3-1 7-.5 9 1 2-1.5 6-2 9-1V5c-3-1-7-.5-9 1Zm0 0v14M17 10a1.5 1.5 0 1 1-1.5-1.5A3 3 0 1 1 13 11.5',
  paddle: 'm3 13 6-6 6 6-6 6zM12 10l6-6a1.4 1.4 0 0 1 2 2l-6 6',
  sliders: 'M4 7h3m6 0h7M4 17h9m6 0h1M7 4v6m6 4v6M7 7h6m0 10h6',
  layers: 'M12 4l8 4.5-8 4.5-8-4.5L12 4zM4 12.5l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5',
  close: 'm6 6 12 12M6 18 18 6',
  play: 'M8 5.5v13l10.5-6.5z',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
  // Two sparkles: the recipe's show.
  spectacle: 'M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6Zm8 10 .9 2.1L21 16l-2.1.9L18 19l-.9-2.1L15 16l2.1-.9Z',
  // Clockwise arrow around a play mark: start the simulation again, settings kept.
  replay: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5M10.5 9.5v5l4-2.5Z',
  // Frame corners: hide the interface around the picture.
  cinema: 'M4 9V5h4m8 0h4v4m0 6v4h-4M8 19H4v-4',
  house: 'M4 11.5 12 4l8 7.5M6 10v10h12V10M10 20v-5h4v5',
  // A lit match, leaning.
  match: 'M4 21 13.5 11.5M15.5 3c1.8 2 3.5 3.6 3.5 6a3.8 3.8 0 0 1-7.6 0c0-1 .5-2 1.3-2.8.3 1 .8 1.4 1.3 1.5C13.7 6 14.3 4.3 15.5 3Z',
  // A fireplace: mantel, opening, a flame inside.
  hearthside: 'M3 5h18M5 5v15m14-15v15M3 20h18M9 20v-6.5a3 3 0 0 1 6 0V20M12 14c.9 1.6 1.6 2.3 1.6 3.6a1.6 1.6 0 0 1-3.2 0c0-1 .6-1.6 1.6-3.6Z',
  forward: 'm4 6 7 6-7 6zM13 6l7 6-7 6z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  orbit: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM3 12c0-2.5 4-4.5 9-4.5s9 2 9 4.5-4 4.5-9 4.5c-2 0-3.8-.3-5.3-.9M6 18.5l.7-2.4-2.4-.6',
  workshop: 'M6 7h9l3 3v10H6ZM9 7V4h4v3m5 3-3 3H6m3 3h6',
  pyro: 'M12 3v3m6.4-.4-2.1 2.1M21 12h-3M5.6 5.6l2.1 2.1M3 12h3m6 9a5 5 0 0 0 5-5c0-3-2.5-4.5-5-7-2.5 2.5-5 4-5 7a5 5 0 0 0 5 5Z',
  pause: 'M9 5v14M15 5v14',
  step: 'M6 5.5v13l9-6.5zM18 5v14',
  gauge: 'M4.5 17a8 8 0 1 1 15 0M12 15l4-5',
  export: 'M12 15V3m-4 4 4-4 4 4M5 13v7h14v-7',
  more: 'M5 11v2m7-2v2m7-2v2',
  reset: 'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  flame: 'M12 2c2 6 7 7 7 13a7 7 0 0 1-14 0c0-3 2-6 4-8 0 4 2 5 2 5s3-3 1-10Z',
  share: 'M12 16V3m-4 4 4-4 4 4M5 12v8h14v-8',
  photo: 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  // A camera, and the crossed speaker of the sound key.
  clip: 'M3 7h11v10H3ZM14 11l7-4v10l-7-4',
  muted: 'M11 4 6 8H3v8h3l5 4ZM16 9l6 6M22 9l-6 6',
  save: 'M12 3v12m-4-4 4 4 4-4M5 13v7h14v-7',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13',
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
