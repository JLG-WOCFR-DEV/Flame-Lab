// A tiny entry point: the preview paints while Three/the bench are fetched.
import { createPreparationPreview } from '../app/preparationPreview.ts';
import '../app/preparationPreview.css';
import { PRESETS, type PresetId } from '../core/presets.ts';

const query = new URLSearchParams(location.search);
const preset = (PRESETS.find((entry) => entry.id === query.get('preset'))?.id ?? 'bois') as PresetId;
const host = document.createElement('div');
document.body.insertBefore(host, document.getElementById('status'));
export const previewController = createPreparationPreview(host, preset);
const status = document.getElementById('status')!;
status.textContent = 'Aperçu visuel · préparation de la flamme…';
// The original HTML fallback stays hidden behind the decoded preview.
const fallback = document.getElementById('preview')!;
fallback.style.background = 'transparent';
let active = true;
const dispose = () => { active = false; previewController.dispose(); host.remove(); };
window.addEventListener('pagehide', dispose, { once: true });
if (import.meta.hot) import.meta.hot.dispose(dispose);
void Promise.all([import('./bench.ts'), previewController.painted]).then(([bench]) => {
  if (active) return bench.main();
}, (error: unknown) => {
  if (!active) return;
  previewController.freeze();
  status.textContent = `Impossible de charger le banc : ${error instanceof Error ? error.message : String(error)}`;
});
