// Keep the first visible flame independent of the React/Three import graph.
import { mountInitialPreview, disposeInitialPreview } from './preparationPreview.ts';
import { readStudioScene } from './startupScene.ts';
import { LOGS_PREVIEW, openingFire, showsLogs } from './welcomeFire.ts';
import './preparationPreview.css';

const initial = readStudioScene(location.href, undefined, { entryState: history.state });
const preview = mountInitialPreview(initial.document.preset, initial.scene?.id ?? (showsLogs(initial.document, openingFire(location.href)) ? LOGS_PREVIEW : null));
let active = true;
let mounted = false;
const dispose = () => { active = false; disposeInitialPreview(); };
window.addEventListener('pagehide', dispose, { once: true });
window.addEventListener('pageshow', (event) => {
  // The shell handles BFCache once mounted. Before that, restart the bootstrap.
  if (event.persisted && !mounted) location.reload();
});
if (import.meta.hot) import.meta.hot.dispose(dispose);
// Fetch the application while decoding the atlas. Paint it before create().
void Promise.all([import('./mountStudio.tsx'), preview.painted]).then(([{ mountStudio }]) => {
  if (active) { mounted = true; mountStudio(); }
}, (error: unknown) => {
  if (!active) return;
  preview.freeze();
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.style.cssText = 'position:fixed;top:65%;left:10%;right:10%;text-align:center';
  message.textContent = `Impossible de charger le studio : ${error instanceof Error ? error.message : String(error)}. `;
  const retry = document.createElement('button');
  retry.textContent = 'Réessayer';
  retry.onclick = () => location.reload();
  message.append(retry);
  document.body.append(message);
});
