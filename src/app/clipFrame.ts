/** C232a: the viewfinder. The scene takes the shape of the film, so what is seen is what is kept. */
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { FlameCore } from '../core/FlameCore.ts';
import { framingTop } from './useStudioFraming.ts';

export type ClipFormat = 'large' | 'vertical';
export interface ClipSize { readonly width: number; readonly height: number }
export interface Area { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** Long and short edges, largest first. All even: the encoders ask for it. */
const EDGES = [[1920, 1080], [1600, 900], [1280, 720]] as const;
/** A film may ask for this much more than the pixels already drawn, so filming does not slow the fire down. */
const SPARE = 1.25;

/** The largest film the machine already draws, never under 720p. */
export function clipSize(format: ClipFormat, drawnPixels: number): ClipSize {
  const [long, short] = EDGES.find(([a, b]) => a * b <= drawnPixels * SPARE) ?? EDGES[EDGES.length - 1];
  return format === 'large' ? { width: long, height: short } : { width: short, height: long };
}

/** The film, whole and centred in the free area; never enlarged. */
export function fitFrame(size: ClipSize, area: Area) {
  const free = { width: Math.max(1, area.right - area.left), height: Math.max(1, area.bottom - area.top) };
  const scale = Math.min(1, free.width / size.width, free.height / size.height);
  const width = size.width * scale, height = size.height * scale;
  return { scale, width, height, left: area.left + (free.width - width) / 2, top: area.top + (free.height - height) / 2 };
}

/** Room for the keys of the viewfinder, under the picture (CSS pixels). */
const KEYS = 64;
const MARGIN = 12;

/** What the header and the bottom keys leave free. */
function freeArea(studio: HTMLElement): Area {
  const box = studio.getBoundingClientRect();
  let top = box.top, bottom = box.bottom;
  for (const node of studio.querySelectorAll<HTMLElement>('.header-controls > *')) {
    const rect = node.getBoundingClientRect();
    if (rect.height > 0 && getComputedStyle(node).visibility === 'visible') top = Math.max(top, rect.bottom);
  }
  const line = studio.querySelector<HTMLElement>('.main-line')?.getBoundingClientRect();
  if (line?.height) bottom = Math.min(bottom, line.top);
  const block = studio.querySelector<HTMLElement>('.studio-bottom');
  if (block) bottom = Math.min(bottom, framingTop(block));
  return { left: MARGIN, right: box.width - MARGIN, top: top - box.top + MARGIN, bottom: bottom - box.top - MARGIN - KEYS };
}

type SharpEngine = FlameEngine & { readonly renderer?: Pick<FlameCore['renderer'], 'getPixelRatio' | 'setPixelRatio'> };

/**
 * Gives the canvas the size of the film, one canvas pixel per film pixel, and shrinks its picture into the free
 * area. The engine follows its canvas by itself; the drawn marks live in the stage and follow too.
 */
export function openClipFrame(canvas: HTMLCanvasElement, core: FlameEngine, format: ClipFormat) {
  const stage = canvas.parentElement!, studio = canvas.closest<HTMLElement>('.studio')!;
  const renderer = (core as SharpEngine).renderer, ratio = renderer?.getPixelRatio();
  const drawn = canvas.width * canvas.height;
  let size = clipSize(format, drawn);
  const place = () => {
    const { scale, ...box } = fitFrame(size, freeArea(studio));
    for (const [key, value] of Object.entries(box)) stage.style.setProperty(key, `${value}px`);
    canvas.style.transform = `scale(${scale})`;
    studio.style.setProperty('--clip-middle', `${box.left + box.width / 2}px`);
    studio.style.setProperty('--clip-foot', `${box.top + box.height}px`);
  };
  const shape = (next: ClipFormat) => {
    size = clipSize(next, drawn);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    place();
  };
  studio.dataset.clip = 'cadre';
  renderer?.setPixelRatio(1);
  shape(format);
  const observer = new ResizeObserver(place);
  observer.observe(studio);
  const block = studio.querySelector('.studio-bottom');
  if (block) observer.observe(block);
  return {
    get size() { return size; },
    shape,
    recording: (on: boolean) => { studio.dataset.clip = on ? 'prise' : 'cadre'; },
    close: () => {
      observer.disconnect();
      delete studio.dataset.clip;
      for (const key of ['left', 'top', 'width', 'height']) stage.style.removeProperty(key);
      for (const key of ['width', 'height', 'transform']) canvas.style.removeProperty(key);
      for (const key of ['--clip-middle', '--clip-foot']) studio.style.removeProperty(key);
      // An engine already replaced takes its own ratio; this one gets its own back.
      if (ratio !== undefined) renderer?.setPixelRatio(ratio);
    },
  };
}
