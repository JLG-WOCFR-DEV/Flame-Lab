#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { STUDIO_SCENES } from '../../src/app/scenes/catalogue.ts';
import { PRESETS } from '../../src/core/presets.ts';
import { FLAME_LAB_VERSION } from '../../src/shared/version.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({ options: {
  port: { type: 'string', default: '5285' },
  out: { type: 'string', default: 'artifacts/refonte/C85/capture' },
  only: { type: 'string', multiple: true },
  'compare-ref': { type: 'string' },
} });
const port = Number(values.port);
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535, 'Portly : port dédié ≥ 5200 requis.');
const out = resolve(root, values.out);
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const commit = git('rev-parse', 'HEAD').toString().trim();
// La comparaison choisit les illustrations de gauche. Le moteur est celui du checkout servi.
const compareRef = values['compare-ref'] && git('rev-parse', '--verify', '--end-of-options', values['compare-ref'] + '^{commit}').toString().trim();
assert.equal(git('status', '--porcelain', '--', 'src/core', 'src/app/scenes', 'public/scene-library').length, 0,
  'Commiter les sources de simulation, de rendu et de décors avant de les capturer.');
const cwebp = execFileSync('cwebp', ['-version'], { encoding: 'utf8' }).trim().split('\n').join(' / ');

const profile = { id: 'balanced', label: 'Équilibré', tier: 'M' };
const sourceSize = 768;
const atlas = { tileSize: 384, columns: 8, rows: 6, frameCount: 48, fps: 16 };
const blendFrames = 8;
const cardSize = [480, 160];
const simulationHz = 60;
const chromeArgs = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
// Centre x/y, largeur et hauteur facultative, en fractions du rendu carré.
// Les recadrages plus hauts sont centrés dans la carte 3:1 avec des marges noires.
const cardCrops = {
  bougie: [0.5, 0.53, 1, 0.68], bois: [0.5, 0.64, 0.90], torche: [0.5, 0.60, 1, 0.48],
  brasier: [0.5, 0.69, 1], lance: [0.43, 0.59, 0.85], fumee: [0.5, 0.53, 1, 0.62],
  cabane: [0.5, 0.42, 1], festival: [0.5, 0.46, 1, 0.64], couloir: [0.5, 0.62, 1],
  arene: [0.5, 0.58, 1], tornade: [0.5, 0.4, 1, 0.72], chalumeau: [0.45, 0.55, 0.9],
  explosion: [0.5, 0.49, 1], jet: [0.5, 0.5, 1], 'scene-piece': [0.5, 0.56, 1], 'scene-bougie': [0.5, 0.49, 0.82],
  'scene-arbre': [0.5, 0.50, 1], 'scene-ruine': [0.5, 0.54, 1],
  'scene-buches': [0.5, 0.6, 1, 0.62],
};
const targets = [
  ...PRESETS.map(({ id, label }) => ({ id, label, preset: id, scene: null })),
  ...STUDIO_SCENES.map(({ id, label, preset }) => ({ id: 'scene-' + id, label, preset, scene: id })),
  // C172 : l'image d'attente de l'accueil, les bûches qui se consument dans leur clairière.
  { id: 'scene-buches', label: 'Bûches qui se consument', preset: 'bois', scene: null, foyer: 'buches',
    // Première image de l'app : l'herbe et les troncs pèseraient le double au plancher de qualité commun.
    minQuality: 30 },
].map((entry) => ({
  // C212 : la clairière de nuit pèse dans l'atlas ; même plancher de qualité que l'accueil.
  ...(entry.id === 'tornade' || entry.id === 'explosion' || entry.id === 'jet' || entry.id === 'scene-arbre' || entry.id === 'scene-ruine' ? { minQuality: 30 } : {}),
  ...entry, cardCrop: cardCrops[entry.id], warmupSeconds: entry.id === 'cabane' ? 32 : entry.id === 'tornade' || entry.id === 'scene-arbre' || entry.id === 'scene-ruine' ? 8 : entry.id === 'explosion' ? 3 : entry.id === 'jet' ? 2 : 5,
  toolInput: entry.id === 'couloir' ? {
    tool: 'porte', active: true, point: [0, 1.5, 0], cameraForward: [1, 0, 0],
  } : null,
  spell: entry.id === 'arene' ? { id: 'tourbillon', atSeconds: 4, point: [0, 0, 0] } : null,
  // La boule de feu part à la quatrième image de l'atlas ; la carte montre la boule 0,5 s plus tard.
  detonation: entry.id === 'explosion' ? { atSeconds: 3.75 } : null,
  cardFrame: entry.id === 'explosion' ? 12 : atlas.frameCount / 2,
}));
assert.ok(targets.every(({ cardCrop }) => cardCrop), 'Définir le recadrage de chaque entrée du sélecteur.');
assert.ok(!values.only || values.only.every((id) => targets.some((entry) => entry.id === id)), 'Entrée de capture inconnue.');

function binary(dataUrl) {
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

async function capture(page, { id, label, preset, scene, foyer, cardCrop, cardFrame, warmupSeconds, toolInput, spell, detonation }) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const url = new URL('http://127.0.0.1:' + port);
  url.search = new URLSearchParams({ preset, tier: profile.tier, engine: 'tsl' });
  if (scene) url.searchParams.set('scene', scene);
  if (foyer) url.searchParams.set('foyer', foyer);
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__ || document.querySelector('[role="alert"]'), null, { timeout: 120_000 });
  const result = await page.evaluate(async ({ preset, profile, atlas, cardSize, cardCrop, cardFrame, warmupSeconds, simulationHz, blendFrames, toolInput, spell, detonation, sourceSize }) => {
    const core = window.__FLAME_CORE__;
    if (core?.constructor.name !== 'FlameCore' || core.presetId !== preset
      || core.gridTier !== profile.tier || core.renderProfile !== profile.id || !core.renderer.backend.isWebGPUBackend) {
      throw new Error(document.querySelector('[role="alert"]')?.textContent || 'Studio TSL / WebGPU / Équilibré attendu.');
    }
    const { device } = core.renderer.backend;
    const gpuErrors = [];
    device.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
    device.lost.then(({ message }) => gpuErrors.push(message || 'Device perdu'));
    const info = device.adapterInfo ?? (await navigator.gpu.requestAdapter())?.info;
    if (!info || info.isFallbackAdapter) throw new Error('Adaptateur WebGPU matériel requis.');
    // C241 : la forêt scannée arrive après le feu, puis la nuit s'éclaircit en 2,4 s.
    const place = () => core.scene.getObjectByName('core/ambience')?.userData.forest;
    while (place() === 'loading') await new Promise((resolve) => setTimeout(resolve, 50));
    if (place() === 'absent') throw new Error('Forêt scannée absente.');
    if (place()) await new Promise((resolve) => setTimeout(resolve, 2800));
    core.stop();
    // Stopper le rAF et laisser le ResizeObserver fixer le canvas du studio.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    core.setFramingOffset(0);
    const { raySteps, renderScale } = core.quality.ceiling;
    core.setRenderParams({ raySteps, renderScale });
    core.resetSimulation();
    core.setToolInput(toolInput);
    const source = document.querySelector('#flame-viewport');
    if (source.width !== sourceSize || source.height !== sourceSize) throw new Error('Dimensions du canvas inattendues.');
    const camera = core.getCameraPose();
    const grid = core.solverForTools.grid.dims;
    const makeCanvas = (width, height = width) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas.getContext('2d', { alpha: false });
    };

    // Horloge hors ligne : même pas de simulation que le rAF du studio,
    // mêmes passes de rendu. La barrière borne les commandes GPU en vol.
    const warmupSteps = warmupSeconds * simulationHz;
    const sampleSteps = Array.from({ length: atlas.frameCount + blendFrames },
      (_, i) => warmupSteps + Math.round(i * simulationHz / atlas.fps));
    const samples = [];
    const card = makeCanvas(...cardSize);
    for (let step = 1; step <= sampleSteps.at(-1); step++) {
      if (spell && step === spell.atSeconds * simulationHz + 1) {
        const cast = core.castSpell(spell.id, { origin: camera.position, point: spell.point });
        if (!cast.ok) throw new Error(cast.message);
      }
      if (detonation && step === detonation.atSeconds * simulationHz + 1) core.detonate();
      core.stepSimulation();
      const sample = sampleSteps[samples.length] === step;
      // Rendu tous les quatre pas pendant la chauffe, puis uniquement aux
      // instants de capture. La cadence ne dépend pas du temps mural.
      if (sample || (step < warmupSteps && step % 4 === 0)) core.renderFrame();
      if (sample) {
        // Même tâche JS que le rendu, avant que Chrome recycle le swapchain.
        const tile = makeCanvas(atlas.tileSize);
        tile.imageSmoothingQuality = 'high';
        tile.drawImage(source, 0, 0, atlas.tileSize, atlas.tileSize);
        samples.push(tile.canvas);
        if (samples.length === blendFrames + cardFrame) {
          const [x, y, widthFraction, heightFraction = widthFraction / 3] = cardCrop;
          const width = sourceSize * widthFraction;
          const height = sourceSize * heightFraction;
          const cardWidth = Math.min(cardSize[0], cardSize[1] * width / height);
          card.imageSmoothingQuality = 'high';
          card.drawImage(source, sourceSize * x - width / 2, sourceSize * y - height / 2,
            width, height, (cardSize[0] - cardWidth) / 2, 0, cardWidth, cardSize[1]);
        }
      }
      if (step % 8 === 0) {
        await device.queue.onSubmittedWorkDone();
        if (gpuErrors.length) throw new Error(gpuErrors.join(', '));
      }
    }
    await device.queue.onSubmittedWorkDone();
    if (gpuErrors.length) throw new Error(gpuErrors.join(', '));
    const contact = makeCanvas(atlas.tileSize * atlas.columns, atlas.tileSize * atlas.rows);
    for (let index = 0; index < atlas.frameCount; index++) {
      const x = index % atlas.columns * atlas.tileSize;
      const y = Math.floor(index / atlas.columns) * atlas.tileSize;
      contact.drawImage(samples[index + blendFrames], x, y);
      const tail = index - (atlas.frameCount - blendFrames);
      if (tail >= 0) {
        const t = (tail + 1) / blendFrames;
        contact.globalAlpha = t * t * (3 - 2 * t);
        contact.drawImage(samples[tail], x, y);
        contact.globalAlpha = 1;
      }
    }
    return {
      atlasPng: contact.canvas.toDataURL(), cardPng: card.canvas.toDataURL(),
      camera, grid, renderScale, raySteps, sampleSteps, simulationTime: core.solver.simulationTime,
      adapter: info && { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description, isFallbackAdapter: info.isFallbackAdapter },
    };
  }, { preset, profile, atlas, cardSize, cardCrop, cardFrame, warmupSeconds, simulationHz, blendFrames, toolInput, spell, detonation, sourceSize });
  assert.deepEqual(errors, [], id);
  assert.ok(Math.abs(result.simulationTime * simulationHz - result.sampleSteps.at(-1)) < 1e-6, id + ' : horloge simulée');
  const { atlasPng, cardPng, ...conditions } = result;
  const { sampleSteps, simulationTime, ...settings } = conditions;
  return { id, label, preset, scene, ...(foyer ? { foyer } : {}), warmupSeconds, toolInput, ...(spell ? { spell } : {}), ...(detonation ? { detonation } : {}), ...settings, cardCrop,
    firstStep: sampleSteps[0], lastStep: sampleSteps.at(-1), cardStep: sampleSteps[blendFrames + cardFrame - 1], atlasPng, cardPng };
}

async function encode(tmp, png, id, kind, dimensions, minQuality = 55) {
  const source = join(tmp, 'source.png');
  const name = `${id}-${kind}.webp`;
  const dest = join(out, 'effect-library', name);
  await writeFile(source, binary(png));
  const atlasEncoding = kind === 'atlas';
  const base = ['-quiet', '-m', '6', '-sharp_yuv', '-q', '78'];
  const run = (targetArgs) => execFileSync('cwebp', [...base, ...targetArgs, source, '-o', dest]);
  run([]);
  let bytes = await readFile(dest);
  if (atlasEncoding && bytes.length > 145_000) {
    run(['-size', '145000', '-pass', '8', '-qrange', String(minQuality), '78']);
    bytes = await readFile(dest);
  }
  return { src: '/effect-library/' + name, byteLength: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), dimensions };
}

async function comparison(browser, entries, ref) {
  const asBase64 = async (asset) => (await readFile(resolve(out, '.' + asset.src))).toString('base64');
  const previous = (asset, entry) => {
    const src = entry.scene ? asset.src.replace(entry.id, entry.preset) : asset.src;
    try { return git('show', `${ref}:public${src}`).toString('base64'); }
    catch { return null; }
  };
  const rows = [];
  for (const entry of entries) {
    rows.push({
      title: entry.label,
      before: [previous(entry.card, entry), previous(entry, entry)],
      after: [await asBase64(entry.card), await asBase64(entry)],
    });
  }
  const page = await browser.newPage();
  try {
    const png = await page.evaluate(async (rows) => {
      const canvas = document.createElement('canvas');
      const width = 976, rowHeight = 184, top = 58;
      canvas.width = width;
      canvas.height = top + rows.length * rowHeight + 12;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#17171b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = '600 18px system-ui';
      ctx.fillStyle = '#f6f0e8';
      ctx.fillText('Avant · illustration', 16, 35);
      ctx.fillText('Après · capture du studio', width / 2 + 16, 35);
      for (const [index, row] of rows.entries()) {
        const y = top + rowHeight * index;
        for (const [side, pair] of [row.before, row.after].entries()) {
          const x = side * width / 2 + 16;
          ctx.font = '15px system-ui';
          ctx.fillStyle = '#f6f0e8';
          ctx.fillText(row.title, x, y + 16);
          ctx.fillStyle = '#0b0b0e';
          ctx.fillRect(x, y + 24, 288, 96);
          ctx.fillRect(x + 300, y + 24, 148, 148);
          if (!pair[0]) {
            ctx.fillStyle = '#a6a3a0';
            ctx.fillText('Sans aperçu dédié', x + 12, y + 52);
            continue;
          }
          for (const [i, data] of pair.entries()) {
            const image = await createImageBitmap(await (await fetch('data:image/webp;base64,' + data)).blob());
            if (i === 0) ctx.drawImage(image, x, y + 24, 288, 96);
            else ctx.drawImage(image, 0, 0, 384, 384, x + 300, y + 24, 148, 148);
            image.close();
          }
        }
      }
      return canvas.toDataURL();
    }, rows);
    await writeFile(join(out, 'avant-apres.png'), binary(png));
  } finally {
    await page.close();
  }
}

const { projects } = JSON.parse(execFileSync('portly', ['status', '--json'], { encoding: 'utf8' }));
const checkout = await realpath(root);
const server = projects.flatMap((project) => project.servers).find((entry) => entry.port === port && entry.healthy && entry.state === 'running');
assert.ok(server && await realpath(server.directory ?? projects.find(({ id }) => id === server.projectID).root) === checkout,
  'Le port doit servir ce checkout depuis un serveur Portly sain.');
const release = await acquireCampaignLock('captures des recettes du studio');
let browser, tmp;
try {
  await mkdir(out, { recursive: true });
  await mkdir(join(out, 'effect-library'));
  tmp = await mkdtemp(join(tmpdir(), 'flame-recipe-previews-'));
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: chromeArgs });
  const session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send('SystemInfo.getInfo');
  const hardware = gpu.devices[0]?.deviceString;
  assert.ok(hardware && !/swiftshader|software renderer|llvmpipe/i.test(hardware), 'GPU matériel requis : ' + hardware);
  const entries = [];
  for (const target of targets.filter(({ id }) => !values.only || values.only.includes(id))) {
    const page = await browser.newPage({ viewport: { width: sourceSize, height: sourceSize }, deviceScaleFactor: 1 });
    try {
      const { atlasPng, cardPng, ...conditions } = await capture(page, target);
      const image = await encode(tmp, atlasPng, target.id, 'atlas', [atlas.tileSize * atlas.columns, atlas.tileSize * atlas.rows], target.minQuality);
      // L'accueil n'est pas une entrée du sélecteur : pas de carte.
      const card = target.foyer ? null : await encode(tmp, cardPng, target.id, 'card', cardSize);
      entries.push({ ...conditions, ...(target.minQuality ? { minQuality: target.minQuality } : {}), ...image, ...atlas, ...(card ? { card } : {}) });
      console.log(`[C85] ${target.id} · ${image.byteLength} / ${card?.byteLength ?? 0} octets (atlas / carte)`);
    } finally {
      await page.close();
    }
  }
  const provenance = {
    method: 'flame-core-tsl-studio-capture-v1',
    capturedOn: new Date().toISOString().slice(0, 10),
    version: FLAME_LAB_VERSION,
    commit,
    browser: { name: 'Chrome', version: browser.version(), headless: true, args: chromeArgs },
    gpu: hardware,
    profile,
    viewport: [sourceSize, sourceSize],
    deviceScaleFactor: 1,
    camera: 'Pose par défaut de la recette ou du décor du studio, sans décalage de projection lié au dock.',
    simulation: { hz: simulationHz, noiseSeed: 1337, reset: 'FlameCore.resetSimulation : solveur, séquences de jitter et de braises, outils scénarisés.' },
    animation: {
      ...atlas, sourceFrames: atlas.frameCount + blendFrames, blendFrames,
      sampling: 'Pas fixe à 60 Hz, instant le plus proche de chaque image à 16 i/s.',
      seam: 'Les 8 dernières images sont fondues vers les 8 premières captures non affichées, par smoothstep. La dernière image et la première sont consécutives.',
    },
    encoding: { cwebp, args: '-m 6 -sharp_yuv -q 78', atlasTarget: '-size 145000 -pass 8 -qrange 55 78 si le premier encodage dépasse 145000 octets' },
    entries,
  };
  await writeFile(join(out, 'preparation-atlases.json'), JSON.stringify(provenance, null, 2) + '\n');
  if (compareRef) await comparison(browser, entries.filter(({ card }) => card), compareRef);
} finally {
  try { await browser?.close(); } finally {
    release();
    if (tmp) await rm(tmp, { recursive: true, force: true });
  }
}
