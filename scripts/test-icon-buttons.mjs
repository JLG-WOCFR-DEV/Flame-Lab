import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(path));
    else if (entry.name.endsWith('.tsx')) out.push(path);
  }
  return out;
}

function isIconOnlyBody(body) {
  if (/<span(?![^>]*visually-hidden)/.test(body)) return false;
  if (/<kbd>/.test(body)) return false;
  const stripped = body
    .replace(/<span className="visually-hidden"[\s\S]*?<\/span>/g, '')
    .replace(/<PanelIcon\b[\s\S]*?\/>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[\s\S]*?\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length === 0;
}

const missing = [];
for (const file of await walk(join(root, 'src'))) {
  const src = await readFile(file, 'utf8');
  const parts = src.split(/<button\b/);
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const close = chunk.indexOf('>');
    if (close < 0) continue;
    const attrs = chunk.slice(0, close);
    const rest = chunk.slice(close + 1);
    const end = rest.indexOf('</button>');
    if (end < 0) continue;
    const body = rest.slice(0, end);
    if (!/<PanelIcon\b/.test(body) && !/<PanelIcon\b/.test(attrs)) continue;
    if (!isIconOnlyBody(body)) continue;
    const aria = /aria-label=/.test(attrs);
    const tip = /data-tip=/.test(attrs);
    if (!aria || !tip) {
      missing.push(`${file.replace(`${root}/`, '')} aria=${aria} tip=${tip} ${attrs.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }
}

assert.equal(missing.length, 0, missing.join('\n'));

const iconButton = await readFile(join(root, 'src/components/ControlPrimitives.tsx'), 'utf8');
assert.match(iconButton, /aria-label=\{label\}/);
assert.match(iconButton, /data-tip=\{tip\}/);

const tools = await readFile(join(root, 'src/components/ViewportToolbarTools.tsx'), 'utf8');
assert.match(tools, /aria-keyshortcuts="V"/);
assert.match(tools, /aria-keyshortcuts=\{String\(CAMERA_BOOKMARK_IDS.indexOf\(id\) \+ 1\)\}/);

const layers = await readFile(join(root, 'src/components/volume-panel/VolumeEmitterLayers.tsx'), 'utf8');
assert.match(layers, /data-tip="Afficher la bibliothèque d’effets"/);

const compare = await readFile(join(root, 'src/components/PerformanceSessionComparisonPanel.tsx'), 'utf8');
assert.match(compare, /data-tip="Effacer la comparaison"/);

console.log('[icon-buttons:behavior] boutons-icône : aria-label + data-tip, raccourcis V / 1-3.');
