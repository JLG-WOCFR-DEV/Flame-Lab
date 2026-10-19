#!/usr/bin/env node
/** Offline PNG analysis and portable C23 sheet. No GPU or image synthesis. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { PNG } from './first-pixel-analysis.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const out = resolve(ROOT, process.argv[2] ?? 'artifacts/refonte/C23');
const json = (v) => JSON.stringify(v, null, 2) + '\n';
const hash = (v) => createHash('sha256').update(v).digest('hex');
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const pct = (n) => (n * 100).toFixed(2) + ' %';
// Pixel rectangles [left, top, right, bottom], exclusive right/bottom.
// Fixed across all three instants and both candle tiers. No UI inside ROIs.
export const ZONES = {
  bougie: { base: [610, 328, 670, 363], tip: [600, 165, 680, 265],
    flame: [590, 140, 690, 328], smoke: [605, 100, 675, 180],
    background: [[520, 100, 550, 180], [730, 100, 760, 180]], film: [540, 90, 740, 390] },
  bois: { base: [435, 425, 855, 505], tip: [510, 0, 730, 170],
    flame: [420, 0, 850, 425], smoke: [430, 80, 800, 190],
    background: [[320, 80, 350, 190], [860, 80, 890, 190]], film: [400, 0, 880, 570] },
  torche: { base: [598, 520, 682, 562], tip: [575, 205, 715, 340],
    flame: [560, 185, 725, 445], smoke: [570, 100, 710, 220],
    background: [[500, 100, 530, 220], [750, 100, 780, 220]], film: [520, 80, 760, 570] },
};
const area = (r) => (r[2] - r[0]) * (r[3] - r[1]);
const pixel = (im, x, y) => im.data.subarray((y * im.width + x) * 4, (y * im.width + x) * 4 + 3);
const codeY = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const linear = (c) => c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
const luminance = (rgb) => codeY(Array.from(rgb, linear));
const mean = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const median = (a) => { const s = [...a].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function visit(im, r, fn) { for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) fn(pixel(im, x, y), x, y); }
const warm = ([r, g, b]) => r >= 40 && r - b >= 20 && r >= 1.15 * g;

export function indicators(im, z) {
  let blue = 0;
  visit(im, z.base, ([r, g, b]) => { if (b >= 40 && b - r >= 12 && b - g >= 8) blue++; });
  // Upper silhouette at a documented warm-pixel threshold. Measure only its
  // upper fifth, excluding lower side edges and the supporting prop.
  const boundary = [];
  for (let x = z.flame[0]; x < z.flame[2]; x++) {
    for (let y = z.flame[1]; y < z.flame[3]; y++) if (warm(pixel(im, x, y))) { boundary.push({ x, y }); break; }
  }
  const top = boundary.length ? Math.min(...boundary.map((p) => p.y)) : null;
  // A dim tongue can cross the viewport while missing the stronger frontier
  // threshold. Refuse a complete-tip metric in that case as well.
  let dimAtFrameEdge = 0;
  if (z.flame[1] === 0) visit(im, [z.flame[0], 0, z.flame[2], 2], ([r, g, b]) => {
    if (r >= 12 && r - b >= 6 && r >= 1.15 * g) dimAtFrameEdge++;
  });
  const clipped = (top !== null && top <= z.flame[1] + 1) || dimAtFrameEdge > 0;
  const upper = boundary.filter((p) => p.y <= top + (z.flame[3] - top) * 0.2);
  const gradients = upper.filter((p) => p.y > 0 && p.y + 1 < im.height)
    .map(({ x, y }) => Math.abs(luminance(pixel(im, x, y + 1)) - luminance(pixel(im, x, y - 1))) / 2);
  // Neutral non-black pixels, with independent lateral background controls.
  // A sensitivity range prevents the chosen dark-pixel threshold being hidden.
  const smoke = [2, 3, 6].map((contrast) => {
    let count = 0, rawGray = 0;
    for (let y = z.smoke[1]; y < z.smoke[3]; y++) {
      const controls = [];
      for (const r of z.background) for (let x = r[0]; x < r[2]; x++) controls.push(codeY(pixel(im, x, y)));
      const backgroundY = median(controls);
      for (let x = z.smoke[0]; x < z.smoke[2]; x++) {
        const rgb = pixel(im, x, y), yCode = codeY(rgb);
        if (Math.max(...rgb) - Math.min(...rgb) <= 12 && yCode >= 4) {
          rawGray++;
          if (Math.abs(yCode - backgroundY) >= contrast) count++;
        }
      }
    }
    return { contrast, count, rawGray, fraction: count / area(z.smoke), pixels: area(z.smoke) };
  });
  return { blue: { count: blue, pixels: area(z.base), fraction: blue / area(z.base) },
    tip: { top, clipped, dimAtFrameEdge, samples: gradients.length, meanGradient: clipped ? null : mean(gradients),
      unit: 'luminance linéarisée 0–1 / pixel', boundary: upper },
    smoke: { ...smoke[1], sensitivity: smoke, aboveFlameMeasurable: !clipped && z.smoke[3] <= top } };
}
function crop(im, r) {
  const result = new PNG({ width: r[2] - r[0], height: r[3] - r[1] });
  PNG.bitblt(im, result, r[0], r[1], result.width, result.height, 0, 0);
  return result;
}
function outline(im, r, color) {
  for (let x = r[0]; x < r[2]; x++) for (const y of [r[1], r[3] - 1]) im.data.set([...color, 255], 4 * (x + im.width * y));
  for (let y = r[1]; y < r[3]; y++) for (const x of [r[0], r[2] - 1]) im.data.set([...color, 255], 4 * (x + im.width * y));
}
async function png(file, im) { await writeFile(join(out, file), PNG.sync.write(im)); }
function scaledInto(source, dest, x0, y0, width, height) {
  // Only the contact sheet is reduced, nearest-neighbour. Original captures
  // and tight crops retain their exact RGB values and dimensions.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (Math.floor(x * source.width / width) + source.width * Math.floor(y * source.height / height));
    dest.data.set(source.data.subarray(i, i + 4), 4 * (x0 + x + dest.width * (y0 + y)));
  }
}
function figure(file, caption, cls = '') {
  return `<figure class="${cls}"><a href="${esc(file)}"><img src="${esc(file)}" alt="${esc(caption)}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>`;
}
function tierSection(run) {
  const id = `${run.preset}-${run.tier}`;
  const rows = run.stills.map((s) => {
    const m = s.indicators;
    return `<tr><th scope="row">${s.target} s</th><td>${m.blue.count} / ${m.blue.pixels}<br>${pct(m.blue.fraction)}</td><td>${m.tip.clipped ? 'Non mesurable : sommet hors champ' : m.tip.meanGradient === null ? 'Non mesurable : aucun masque chaud' : `${m.tip.meanGradient.toExponential(3)} / px<br>${m.tip.samples} points`}</td><td>${m.smoke.count} / ${m.smoke.pixels}<br>${pct(m.smoke.fraction)}${m.smoke.aboveFlameMeasurable ? '' : '<br>Bande haute seulement'}</td></tr>`;
  }).join('');
  return `<div class="tier" id="${id}"><h3>Tier ${run.tier} <span>${run.stills[0].dims.join(' × ')}</span></h3>
    <div class="stills">${run.stills.map((s) => figure(s.file, `${s.target} s simulées · ${s.simulationTime.toFixed(4)} s relevées`)).join('')}</div>
    <div class="details">${figure(`${id}-8s-base.png`, 'Base à 8 s · recadrage sans retouche', 'crop')}${figure(`${id}-8s-tip.png`, run.preset === 'bois' ? 'Bande du sommet à 8 s · pointe coupée par le cadre' : 'Pointe à 8 s · recadrage sans retouche', 'crop')}${figure(`${id}-8s-smoke.png`, run.preset === 'bois' ? 'Bande haute à 8 s · pas au-dessus du sommet complet' : 'Zone au-dessus de la flamme à 8 s', 'crop')}</div>
    <div class="table-wrap"><table><caption>Indicateurs de pixels, sans seuil de réussite</caption><thead><tr><th>Instant</th><th>Bleu / zone de base</th><th>Gradient à la frontière supérieure</th><th>Gris non noirs contrastés</th></tr></thead><tbody>${rows}</tbody></table></div>
    <details><summary>Zones, seuils et sensibilité des mesures</summary>
      ${figure(`${id}-8s-zones.png`, 'Zones à 8 s : base cyan, recherche de frontière orange, fumée verte, témoins gris ; points blancs sur la frontière mesurée.')}
      <pre>${esc(JSON.stringify(ZONES[run.preset], null, 2))}</pre>
      <p>Le seuil principal de contraste au fond est 3 codes sur 255. Sensibilité à 8 s : ${run.stills[1].indicators.smoke.sensitivity.map((s) => `seuil ${s.contrast} → ${s.count} pixels (${pct(s.fraction)})`).join(' ; ')}.</p>
    </details>
    <h4>Séquence : 8 à 10 s simulées</h4><p>21 images espacées de 100 ms simulées, bornes incluses. Lecture de gauche à droite, puis ligne suivante (7 colonnes). Canevas natif sans les contrôles du studio ; recadrage fixe pour la bande.</p>
    ${figure(`${id}-sequence-band.png`, 'Bande de 2 secondes · montage de captures réelles, réduction au plus proche voisin.')}
    <details><summary>Ouvrir les 21 images originales et leurs instants</summary><ol class="frames">${run.sequence.map((s) => `<li><a href="${s.file}">${s.target.toFixed(1)} s</a> · ${s.simulationTime.toFixed(4)} s relevées</li>`).join('')}</ol></details>
    <p class="metadata">Rendu à 4 / 8 / 12 s : ${run.stills.map((s) => `${s.renderParams.raySteps} pas, échelle ${s.renderParams.renderScale}`).join(' / ')}. Caméra de recette, projection studio conservée. <a href="capture-manifest.json">Paramètres et reçus SHA-256</a>.</p>
  </div>`;
}
function html(report, analysis, c8) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"><title>C23 · Bougie, Bois, Torche</title><style>
    :root{color-scheme:dark;font-family:system-ui,sans-serif;background:#111214;color:#ecebe7;font-size:16px;line-height:1.55}*{box-sizing:border-box}body{margin:0}main{max-width:1680px;margin:auto;padding:48px 32px}header{max-width:1040px}h1{font-size:clamp(30px,4vw,56px);letter-spacing:-.035em;line-height:1.1;margin:16px 0 24px}h2{font-size:32px;letter-spacing:-.02em;margin:0 0 20px}h3{font-size:22px}h3 span{font-size:14px;color:#adaea9;font-weight:400;margin-left:12px}h4{font-size:18px}a{color:#e6b775;text-underline-offset:4px}a:hover{color:#ffdda8}a:focus-visible,summary:focus-visible{outline:2px solid #e6b775;outline-offset:5px}nav{display:flex;gap:24px;flex-wrap:wrap;margin:28px 0}section{border-top:1px solid #393a3d;margin-top:64px;padding-top:36px}p{max-width:100ch}figure{margin:0;min-width:0}img{display:block;width:100%;height:auto;background:#000}figcaption{font-size:14px;color:#bcbdb8;margin:10px 0 20px}figcaption a{color:inherit}.stills{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.details{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start;padding:16px 0}.crop{flex:1;min-width:220px}.crop img{width:auto;max-width:100%;height:240px;object-fit:contain;object-position:left;image-rendering:pixelated}.tier+.tier{margin-top:56px}.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;text-align:left;margin:24px 0}caption{text-align:left;margin-bottom:12px;font-weight:600}th,td{padding:12px 16px;border-bottom:1px solid #36373a;vertical-align:top}th:first-child,td:first-child{padding-left:0}thead{color:#c7c7c0}details{padding:16px 0;border-top:1px solid #36373a}summary{cursor:pointer;padding:4px 0}details[open]>figure{margin-top:20px;max-width:1000px}pre{overflow:auto;font-size:13px;color:#c5c7c3}.metadata,footer{color:#a5a7a2;font-size:14px}.frames{columns:3}.notice{padding:20px 24px;background:#1d1e21;margin:28px 0}footer{margin:64px 0 0}button{font:inherit}@media(max-width:800px){main{padding:28px 18px}.stills,.comparison{grid-template-columns:1fr}.frames{columns:2}.crop{min-width:180px}.crop img{height:180px}th,td{padding:10px}section{margin-top:40px}}@media print{details{display:block}a{color:inherit}section{break-before:page}}
  </style></head><body><main><header><p>Flame Lab · Refonte Flame Core v2 · C23</p><h1>Bougie, Bois, Torche.<br>Le rendu à examiner.</h1><p>Base bleue, pointe, fumée : images et indicateurs pour votre jugement. Aucun score esthétique ni validation automatique du critère qualitatif.</p>
    <p class="metadata">Captures du ${esc(report.startedAt)} au ${esc(report.finishedAt)} (UTC) · Chromium ${esc(report.browser)} visible · ${esc(report.host.cpu)}, Darwin ${esc(report.host.release)}, machine partagée · 1280 × 900, DPR 1 · studio de développement.</p>
    <nav aria-label="Recettes"><a href="#bougie">Bougie M et L</a><a href="#bois">Feu de bois M</a><a href="#torche">Torche M</a><a href="#methode">Méthode</a></nav></header>
    <div class="notice"><p>Les instants sont indexés par le <strong>temps simulé</strong>. La boucle native et le gouverneur restent actifs entre les arrêts explicites à 4, 8 et 12 s. La séquence reprend après l’arrêt à 8 s. Les FPS affichés sur les photos ne constituent pas une mesure de performance.</p><p>Chaque image s’ouvre en résolution originale. Les agrandissements n’ajoutent aucun détail. Tous les effets sont <strong>visuels</strong>.</p></div>
    <section id="bougie"><h2>Bougie</h2><p>C2, 17 octobre : « Bougie sans panache visible ». Cette observation tient toujours dans les vues C23 M et L à 4, 8 et 12 s et dans les séquences : aucun panache ne se distingue dans la zone au-dessus de la flamme. Cela ne prouve pas l’absence de suie dans le volume.</p><p>Les images et planches C2 sont absentes des artefacts disponibles ; le journal C2 est la source de cette remarque. Aucune image C2 n’est reconstituée. C8 ne fournit pas de Bougie de référence.</p>${report.runs.filter((r) => r.preset === 'bougie').map(tierSection).join('')}</section>
    <section id="bois"><h2>Feu de bois</h2><h3>Référence acceptée C8 et capture C23</h3><p>C8 : ${esc(c8.capturedAt)} (UTC), empreinte vérifiée contre son reçu. C23 : 8 s simulées, ${esc(report.runs[2].stills[1].capturedAt)}. L’instant simulé de C8 n’est pas consigné ; cette paire illustre les rendus et ne mesure aucun gain causal.</p><div class="comparison">${figure('references/C8-studio-desktop.png', 'C8 · studio accepté · 17 octobre 2026')}${figure('bois-M-8s.png', 'C23 · studio, caméra par défaut · 19 octobre 2026')}</div><p>Le sommet dépasse le bord haut dans les trois captures C23. Le gradient de pointe complète et la fumée strictement au-dessus de ce sommet sont <strong>non mesurables</strong>. Les comptes de gris concernent la bande haute visible ; le recadrage du sommet montre cette limite.</p>${tierSection(report.runs[2])}</section>
    <section id="torche"><h2>Torche</h2><p>Aucune référence historique Torche disponible dans C8 ; les planches C2 sont absentes. Les vues ci-dessous donnent le rendu courant aux instants demandés.</p>${tierSection(report.runs[3])}</section>
    <section id="methode"><h2>Comment lire les indicateurs</h2><p>Mesures sur les PNG sRGB composés, après bloom et tone mapping, à taille native. Les rectangles fixes excluent les contrôles du studio. Ils sont identiques aux trois instants et entre Bougie M/L. Aucun champ GPU n’est relu pour ces calculs.</p>
    <ul><li><strong>Bleu de base :</strong> B ≥ 40, B − R ≥ 12 et B − G ≥ 8, codes entiers 0–255. Fraction = nombre de pixels retenus / tous les pixels du rectangle de base. L’aire choisie et les occultations du support influencent cette fraction.</li>
    <li><strong>Gradient de pointe :</strong> frontière du masque chaud R ≥ 40, R − B ≥ 20, R ≥ 1,15 G dans le rectangle de recherche. Premier pixel par colonne, limité au cinquième supérieur de la hauteur restante. Moyenne de |Y(y+1) − Y(y−1)| / 2, Y obtenu par décodage sRGB puis pondération Rec.709. Une frontière touchant le bord haut est signalée hors champ ; les deux premières lignes du viewport sont aussi contrôlées au seuil plus faible R ≥ 12, R − B ≥ 6, R ≥ 1,15 G. Le seuil ignore les émissions plus faibles ; ce n’est ni une MTF ni un jugement de netteté.</li>
    <li><strong>Gris non noirs :</strong> max(R,G,B) − min(R,G,B) ≤ 12, luminance pondérée des codes ≥ 4/255 et écart absolu ≥ 3 codes par rapport à la médiane de deux témoins latéraux de la même ligne. Sensibilité montrée à 2 et 6 codes. Des pixels neutres contrastés sont un indice de fumée, sans attribution matérielle garantie.</li></ul>
    <p>Pas de seuil de réussite, pas de comparaison numérique entre C8 et C23, pas de certification physique. Autres GPU, navigateurs, tiers S/XL et animation prolongée non vérifiés. La qualification finale vous appartient.</p><p><a href="indicators.json">Indicateurs détaillés et rectangles</a> · <a href="capture-manifest.json">Reçu de capture et paramètres</a> · <a href="images.sha256">Empreintes des images livrées</a> · <a href="references/C8-capture-manifest.json">Reçu historique C8</a></p></section>
    <footer>Planche autonome, sans bibliothèque, police ni ressource externe. Conserver les sous-dossiers avec ce fichier. Source ${esc(report.commit)} ; sources produit inchangées : ${report.sourceUnchanged ? 'oui' : 'NON'}.</footer>
  </main></body></html>`;
}

async function main() {
  const report = JSON.parse(await readFile(join(out, 'capture-manifest.json'), 'utf8'));
  assert.ok(report.complete && report.sourceUnchanged, 'Captures incomplètes ou sources modifiées.');
  const analysis = { method: 'C23-srgb-image-indicators-v1', generatedAt: new Date().toISOString(), zones: ZONES, runs: [] };
  for (const run of report.runs) {
    for (const still of run.stills) {
      const bytes = await readFile(join(out, still.file)); assert.equal(hash(bytes), still.sha256);
      const im = PNG.sync.read(bytes); assert.equal(im.width, 1280); assert.equal(im.height, 900);
      still.indicators = indicators(im, ZONES[run.preset]);
      if (still.target === 8) {
        const id = `${run.preset}-${run.tier}-8s`;
        for (const key of ['base', 'tip', 'smoke']) await png(`${id}-${key}.png`, crop(im, ZONES[run.preset][key]));
        const overlay = PNG.sync.read(bytes), z = ZONES[run.preset];
        for (const [key, color] of [['base', [0, 200, 255]], ['flame', [255, 160, 40]], ['smoke', [110, 235, 150]]]) outline(overlay, z[key], color);
        for (const r of z.background) outline(overlay, r, [180, 180, 180]);
        for (const { x, y } of still.indicators.tip.boundary) overlay.data.set([255, 255, 255, 255], 4 * (x + y * overlay.width));
        await png(`${id}-zones.png`, overlay);
      }
    }
    const band = new PNG({ width: 7 * 244, height: 3 * 244 });
    for (let i = 0; i < band.data.length; i += 4) band.data.set([30, 31, 34, 255], i);
    for (const [i, frame] of run.sequence.entries()) {
      const bytes = await readFile(join(out, frame.file)); assert.equal(hash(bytes), frame.sha256);
      const im = crop(PNG.sync.read(bytes), ZONES[run.preset].film);
      const width = Math.round(240 * im.width / im.height);
      scaledInto(im, band, (i % 7) * 244 + Math.floor((244 - width) / 2), Math.floor(i / 7) * 244 + 2, width, 240);
    }
    await png(`${run.preset}-${run.tier}-sequence-band.png`, band);
    analysis.runs.push({ preset: run.preset, tier: run.tier, stills: run.stills.map(({ file, target, indicators }) => ({ file, target, indicators })) });
  }
  const c8dir = join(ROOT, 'artifacts/refonte/C8');
  const c8manifest = JSON.parse(await readFile(join(c8dir, 'capture-manifest.json'), 'utf8'));
  const c8 = c8manifest.captures.find((c) => c.file === 'studio-desktop.png');
  assert.equal(hash(await readFile(join(c8dir, c8.file))), c8.sha256, 'Référence C8 altérée.');
  await mkdir(join(out, 'references'), { recursive: true });
  await copyFile(join(c8dir, c8.file), join(out, 'references/C8-studio-desktop.png'));
  await copyFile(join(c8dir, 'capture-manifest.json'), join(out, 'references/C8-capture-manifest.json'));
  analysis.references = { c8, c2: 'Absent : artifacts/refonte/C2 et aucune planche C2 trouvée dans artifacts/refonte.' };
  await writeFile(join(out, 'indicators.json'), json(analysis));
  await writeFile(join(out, 'planche.html'), html(report, analysis, c8));
  const images = [];
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory() && e.name !== 'qa') await walk(path);
      else if (e.name.endsWith('.png')) images.push(`${hash(await readFile(path))}  ${relative(out, path)}`);
    }
  }
  await walk(out);
  await writeFile(join(out, 'images.sha256'), images.sort().join('\n') + '\n');
  console.log(`[C23] Planche et ${images.length} images : ${out}`);
  for (const run of analysis.runs) console.log(`${run.preset}/${run.tier}`, run.stills.map((s) => ({ t: s.target, blue: pct(s.indicators.blue.fraction), gradient: s.indicators.tip.meanGradient, smoke: pct(s.indicators.smoke.fraction), clipped: s.indicators.tip.clipped })));
}
if (process.argv[1] === new URL(import.meta.url).pathname) await main();
