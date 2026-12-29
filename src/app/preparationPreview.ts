import type { PresetId } from '../core/presets.ts';

// Captures du studio TSL à pas fixe (scripts/fixtures/preparation-atlases.json).
export const PREVIEW_ATLAS: Readonly<Record<PresetId, string>> = {
  bougie: 'bougie', bois: 'bois', torche: 'torche', brasier: 'brasier',
  lance: 'lance', fumee: 'fumee', cabane: 'cabane', festival: 'festival',
  couloir: 'couloir', arene: 'arene', tornade: 'tornade', chalumeau: 'chalumeau', explosion: 'explosion', jet: 'jet',
};
export const PREVIEW_SCENE_ATLAS = {
  piece: { preset: 'bois', atlas: 'scene-piece' },
  bougie: { preset: 'bougie', atlas: 'scene-bougie' },
  arbre: { preset: 'brasier', atlas: 'scene-arbre' },
  ruine: { preset: 'brasier', atlas: 'scene-ruine' },
  // C172: not a catalogue scene, the logs that burn out in their clearing (welcomeFire.ts).
  buches: { preset: 'bois', atlas: 'scene-buches' },
};
export const PREVIEW_COLUMNS = 8;
export const PREVIEW_ROWS = 6;
export const PREVIEW_FRAMES = 48;
export const PREVIEW_FPS = 16;
export const PREVIEW_FADE_MS = 240;

export function previewKeyframes(): Keyframe[] {
  const frames = Array.from({ length: PREVIEW_FRAMES }, (_, index) => ({
    transform: `translate(${-100 * (index % PREVIEW_COLUMNS) / PREVIEW_COLUMNS}%, ${-100 * Math.floor(index / PREVIEW_COLUMNS) / PREVIEW_ROWS}%)`,
    offset: index / PREVIEW_FRAMES,
  }));
  return [...frames, { ...frames[0], offset: 1 }];
}

export interface PreparationPreview {
  readonly element: HTMLDivElement;
  /** Decoded image and two rAF: one opportunity to paint before GPU work. */
  readonly painted: Promise<void>;
  show(preset: PresetId, sceneId?: string | null): void;
  hide(): void;
  freeze(): void;
  dispose(): void;
}

export function createPreparationPreview(parent: HTMLElement, preset: PresetId, caption = false, initialScene?: string | null): PreparationPreview {
  const element = document.createElement('div');
  element.className = 'preparation-preview';
  element.setAttribute('aria-hidden', 'true');
  element.dataset.flamePreview = '';
  const sprite = document.createElement('div');
  sprite.className = 'preparation-preview__sprite';
  const image = document.createElement('img');
  image.alt = '';
  image.width = 3072;
  image.height = 2304;
  image.decoding = 'async';
  image.fetchPriority = 'high';
  sprite.append(image);
  element.append(sprite);
  if (caption) {
    const label = document.createElement('p');
    label.className = 'preparation-preview__caption';
    label.textContent = 'Capture du studio · préparation…';
    element.append(label);
  }
  parent.append(element);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let animation: Animation | undefined;
  let fade: Animation | undefined;
  let revision = 0;
  let disposed = false;
  let frozen = false;
  let paintFrame = 0;
  let resolvePaint!: () => void;
  const painted = new Promise<void>((resolve) => {
    // A stalled image request must not indefinitely hold application startup.
    const deadline = setTimeout(resolve, 1000);
    resolvePaint = () => { clearTimeout(deadline); resolve(); };
  });
  const syncMotion = () => {
    if (!animation) return;
    if (motion.matches || document.hidden || frozen || element.dataset.state === 'hidden') {
      animation.pause();
      if (motion.matches) animation.currentTime = 0;
    } else animation.play();
  };
  motion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', syncMotion);

  const show = (id: PresetId, sceneId?: string | null) => {
    if (disposed) return;
    const current = ++revision;
    frozen = false;
    cancelAnimationFrame(paintFrame);
    fade?.cancel();
    animation?.cancel();
    element.style.opacity = '1';
    element.style.visibility = 'visible';
    element.dataset.state = 'loading';
    element.dataset.preset = id;
    element.dataset.sceneId = sceneId ?? '';
    sprite.style.visibility = 'hidden';
    const scene = sceneId && Object.hasOwn(PREVIEW_SCENE_ATLAS, sceneId)
      ? PREVIEW_SCENE_ATLAS[sceneId as keyof typeof PREVIEW_SCENE_ATLAS] : null;
    const atlas = scene && scene.preset === id ? scene.atlas : PREVIEW_ATLAS[id];
    if (!atlas) {
      image.removeAttribute('src');
      element.dataset.state = 'unavailable';
      resolvePaint();
      return;
    }
    image.src = `${import.meta.env?.BASE_URL ?? '/'}effect-library/${atlas}-atlas.webp`;
    // Hide the previous recipe until the new atlas is decoded.
    sprite.style.visibility = 'hidden';
    void image.decode().then(() => {
      if (disposed || current !== revision) return;
      sprite.style.visibility = 'visible';
      element.dataset.state = 'visible';
      animation = image.animate(previewKeyframes(), {
        duration: PREVIEW_FRAMES / PREVIEW_FPS * 1000, iterations: Infinity, easing: 'steps(1, end)',
      });
      syncMotion();
      paintFrame = requestAnimationFrame(() => {
        paintFrame = requestAnimationFrame(() => {
          if (disposed || current !== revision) return;
          if (!performance.getEntriesByName('flame-preview:first-visible').length) performance.mark('flame-preview:first-visible');
          resolvePaint();
        });
      });
    }, () => {
      if (disposed || current !== revision) return;
      element.dataset.state = 'unavailable';
      // A missing preview must never block the simulation or error/retry UI.
      resolvePaint();
    });
  };
  show(preset, initialScene);
  return {
    element, painted, show,
    hide() {
      if (disposed || element.dataset.state === 'hidden' || element.dataset.state === 'fading') return;
      ++revision;
      cancelAnimationFrame(paintFrame);
      resolvePaint();
      element.dataset.state = 'fading';
      const finish = () => {
        if (disposed || element.dataset.state !== 'fading') return;
        element.dataset.state = 'hidden';
        element.style.visibility = 'hidden';
        animation?.pause();
        performance.mark('flame-preview:simulation-visible');
      };
      if (motion.matches) { element.style.opacity = '0'; finish(); return; }
      fade = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PREVIEW_FADE_MS, easing: 'ease-out', fill: 'forwards' });
      void fade.finished.then(finish, () => {});
    },
    freeze() { frozen = true; element.dataset.state = 'error'; syncMotion(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      ++revision;
      cancelAnimationFrame(paintFrame);
      animation?.cancel();
      fade?.cancel();
      motion.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', syncMotion);
      image.removeAttribute('src');
      element.remove();
      resolvePaint();
    },
  };
}

let initialPreview: PreparationPreview | undefined;

/** Bootstrap before importing React/Three; the shell then adopts this same DOM. */
export function mountInitialPreview(preset: PresetId, sceneId: string | null = new URLSearchParams(location.search).get('scene')): PreparationPreview {
  initialPreview?.dispose();
  initialPreview = createPreparationPreview(document.body, preset, true, sceneId);
  return initialPreview;
}

export function adoptInitialPreview(parent: HTMLElement, preset: PresetId, sceneId: string | null): PreparationPreview {
  const preview = initialPreview;
  initialPreview = undefined;
  if (!preview) return createPreparationPreview(parent, preset, false, sceneId);
  parent.append(preview.element);
  preview.element.querySelector('.preparation-preview__caption')?.remove();
  if (preview.element.dataset.preset !== preset || preview.element.dataset.sceneId !== (sceneId ?? '')) preview.show(preset, sceneId);
  return preview;
}

/** Only the bootstrap owns an unadopted preview; React owns it afterwards. */
export function disposeInitialPreview(): void {
  initialPreview?.dispose();
  initialPreview = undefined;
}
