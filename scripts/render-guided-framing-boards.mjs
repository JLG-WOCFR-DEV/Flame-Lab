import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const root = resolve('artifacts/plan-codex-2026-10-16/3.1'), out = join(root, 'guided-height/boards'); await mkdir(out, { recursive: true });
const before = JSON.parse(await readFile(join(root, 'scene-order/heights/report.json'))), after = JSON.parse(await readFile(join(root, 'guided-height/final/report.json')));
const src = async (folder, name) => 'data:image/png;base64,' + (await readFile(join(root, folder, name))).toString('base64');
const style = '*{box-sizing:border-box}body{margin:0;padding:16px;background:#141416;color:#eee;font:16px system-ui}h1{font-size:25px;margin:0 0 8px}p{color:#bbb;margin:0 0 16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:6px 0 9px}img{display:block;width:100%}';
const files = [];
for (const id of ['bois', 'nappe', 'piece']) {
  const cells = [];
  for (const [target, view] of [[3, 'beauty'], [6, 'beauty'], [6, 'temperature']]) for (const [label, folder, report] of [
    ['Avant', 'scene-order/heights', before], ['Candidate', 'guided-height/final', after],
  ]) {
    const c = report.scenes.find(s => s.id === id).captures.find(c => c.target === target);
    cells.push(`<figure><figcaption>${label} · ${view === 'beauty' ? 'rendu' : 'Température VFX'} · ${c.time.toFixed(3)} s</figcaption><img src="${await src(folder, `${id}-${target}s-${view}.png`)}"></figure>`);
  }
  const name = id + '.html'; files.push(name);
  await writeFile(join(out, name), `<!doctype html><meta charset="utf-8"><style>${style}body{width:1320px}</style><h1>${after.scenes.find(s => s.id === id).label} · hauteur et échelle</h1><p>Fluide 1280×900/DPR1 ; deux replays froids indépendants, domaine 8→6. Décor/source de même taille pour Bois et Nappe ; Pièce agrandie uniformément de 5 %. Réserve Nappe finie conservée. Aucun modèle physique qualifié.</p><div class="grid">${cells.join('')}</div>`);
}
const cells = await Promise.all(after.scenes.map(async s => `<figure><figcaption>${s.label} · ${s.captures[1].time.toFixed(3)} s</figcaption><img src="${await src('guided-height/final', `${s.id}-6s-beauty.png`)}"></figure>`));
files.push('overview.html');
await writeFile(join(out, 'overview.html'), `<!doctype html><meta charset="utf-8"><style>${style}body{width:1980px}.grid{grid-template-columns:repeat(3,1fr)}</style><h1>Neuf cadrages · état courant</h1><p>Trois scènes guidées recalibrées ; Braise/Fumée froide restent basses, Nappe conserve son stock fini. Brasier mesuré à 48,4 % sur cette série : cible générale encore ouverte.</p><div class="grid">${cells.join('')}</div>`);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try { const page = await browser.newPage({ deviceScaleFactor: 1 }); for (const name of files) {
  await page.setViewportSize({ width: name === 'overview.html' ? 1980 : 1320, height: 900 }); await page.goto(pathToFileURL(join(out, name)).href);
  await page.locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode()))); await page.screenshot({ path: join(out, name.replace('.html', '.png')), fullPage: true });
} } finally { await browser.close(); }
console.log(out);
