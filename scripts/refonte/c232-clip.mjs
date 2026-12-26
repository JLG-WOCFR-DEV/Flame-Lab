#!/usr/bin/env node
/**
 * C232a : le clip et son viseur (Chrome sans fenêtre, GPU réel). Le fichier téléchargé est relu par ffmpeg, hors du navigateur :
 * format, durée, son audible, écart entre l'éclair et la détonation.
 * Usage : npm run c232:clip:browser -- --port <port Portly du studio> [--out <dossier>]
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C232' } } });
await mkdir(values.out, { recursive: true });
const rows = [], errors = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, detail === undefined ? '' : JSON.stringify(detail)); };
const tool = (command, args, encoding = 'utf8') => { const r = spawnSync(command, args, { encoding, maxBuffer: 1 << 28 }); if (r.status !== 0) throw Error(`${command}: ${String(r.stderr).slice(-300)}`); return r.stdout; };

/** What another program sees in the file. */
function read(file) {
  const { streams } = JSON.parse(tool('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]));
  const video = streams.find((s) => s.codec_type === 'video'), audio = streams.find((s) => s.codec_type === 'audio');
  const frames = tool('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).trim().split('\n').map(parseFloat);
  const raw = tool('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-af', 'aresample=async=1:first_pts=0', '-f', 'f32le', '-'], 'buffer');
  const sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)));
  // Loudness by 20 ms, light by 1/60 s.
  const loud = Array.from({ length: Math.floor(sound.length / 960) }, (_, k) => Math.sqrt(sound.subarray(k * 960, k * 960 + 960).reduce((a, v) => a + v * v, 0) / 960));
  const grey = tool('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'fps=60,scale=32:32', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], 'buffer');
  const light = Array.from({ length: grey.length / 1024 }, (_, k) => grey.subarray(k * 1024, k * 1024 + 1024).reduce((a, v) => a + v, 0) / 1024);
  const gaps = frames.sort((a, b) => a - b).slice(1).map((t, i) => t - frames[i]);
  return { video: video && `${video.codec_name} ${video.width}x${video.height}`, audio: audio?.codec_name ?? null, seconds: +(frames.at(-1) - frames[0]).toFixed(2), sound: +(sound.length / 48000).toFixed(2),
    fps: +(frames.length / (frames.at(-1) - frames[0])).toFixed(1), gap: +Math.max(...gaps).toFixed(3), rms: +Math.sqrt(loud.reduce((a, v) => a + v * v, 0) / loud.length).toFixed(4), peak: +sound.reduce((a, v) => Math.max(a, Math.abs(v)), 0).toFixed(3), loud, light };
}
const brief = ({ loud: _l, light: _g, ...rest }) => rest;
const jump = (list, step) => { let best = 0, at = 0; for (let k = 3; k < list.length; k += 1) { const d = list[k] - list[k - 3]; if (d > best) { best = d; at = k; } } return at * step; };

async function studio(name, search, viewport, run, before) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const touch = viewport.width < 641, page = await browser.newPage({ viewport, ...(touch ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(60_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    await page.addInitScript(() => localStorage.setItem('flame-lab:premiers-pas:v1', 'vu'));
    if (before) await page.addInitScript(before);
    await page.goto(`http://127.0.0.1:${values.port}/${search}`);
    const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await ready();
    const key = (label) => page.getByRole('button', { name: label, exact: true });
    const kit = {
      page, key, ready, shot: (label) => page.screenshot({ path: join(values.out, `${name}-${label}.png`) }),
      open: async (format) => { await page.locator('.export-menu summary').click(); await page.locator('.export-items').getByRole('button', { name: 'Clip', exact: true }).click(); if (format) await key(format).click(); await page.waitForTimeout(500); },
      film: async () => { await key('Filmer').click(); await page.waitForFunction(() => document.querySelector('.studio').dataset.clip === 'prise'); },
      stop: async (act = () => key('Arrêter le clip').click()) => { const wait = page.waitForEvent('download'); await act(); const d = await wait, file = join(values.out, `${name}-${rows.length}.${d.suggestedFilename().split('.').pop()}`); await d.saveAs(file); return { file, ...read(file) }; },
      view: () => page.evaluate(() => { const c = document.querySelector('#flame-viewport'), r = c.getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(), k = document.querySelector('.clip-keys')?.getBoundingClientRect();
        const box = (b) => b && [b.left, b.top, b.right, b.bottom].map(Math.round); return { canvas: [c.width, c.height], picture: box(r), stage: box(s), keys: box(k), aspect: +window.__FLAME_CORE__.camera.aspect.toFixed(3) }; }),
    };
    await run(kit);
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 500)); } finally { await browser.close(); }
}
const inside = (v, w, h) => v.picture[0] >= 0 && v.picture[1] >= 0 && v.picture[2] <= w && v.keys[3] <= h && v.keys[1] >= v.picture[3];

const blast = () => studio('explosion', '?preset=explosion&tier=S', { width: 1280, height: 800 }, async ({ page, key, open, film, stop, view, shot }) => {
  const before = await view(); await open(); const v = await view(); await shot('viseur');
  check('le viseur est en 16:9, entier et libre', v.canvas.join('x') === '1280x720' && v.aspect === 1.778 && inside(v, 1280, 800) && v.stage.join() === v.picture.join(), v);
  await film(); await page.waitForTimeout(1500); const fire = page.locator('.detonate-cta'); const usable = await fire.isEnabled(); await fire.click(); await page.waitForTimeout(2500); await shot('prise'); const clip = await stop();
  check('on détone pendant la prise', usable);
  check('le fichier relu ailleurs a l’image et le son', clip.video === 'h264 1280x720' && clip.audio === 'aac' && clip.seconds > 3 && Math.abs(clip.sound - clip.seconds) < 0.4 && clip.rms > 0.005 && clip.peak <= 1, brief(clip));
  const flash = jump(clip.light, 1 / 60), bang = jump(clip.loud, 0.02); check('l’éclair et la détonation tombent ensemble', Math.abs(bang - flash) < 0.2, { flash: +flash.toFixed(2), bang: +bang.toFixed(2), ecart: +(bang - flash).toFixed(2) });
  await key('Fermer le viseur').click(); await page.waitForTimeout(400); const after = await view(); check('fermé, le studio reprend sa place', JSON.stringify(after) === JSON.stringify({ ...before, keys: undefined }) || (after.canvas.join() === before.canvas.join() && after.picture.join() === before.picture.join() && after.aspect === before.aspect), after);
});
const logs = () => studio('buches', '?tier=S', { width: 1280, height: 800 }, async ({ page, key, ready, open, film, stop, view, shot }) => {
  await open('Clip vertical, 9:16'); const v = await view(); check('le viseur passe en 9:16', v.canvas.join('x') === '720x1280' && v.aspect === 0.563 && inside(v, 1280, 800), v); await shot('viseur');
  await page.keyboard.press('4'); const [x, y] = [(v.picture[0] + v.picture[2]) / 2, v.picture[1] + (v.picture[3] - v.picture[1]) * 0.8]; await page.mouse.move(x, y); await page.waitForTimeout(200);
  const mark = await page.evaluate(() => { const r = document.querySelector('.water-aim__dot')?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2].map(Math.round); });
  check('la visée suit la souris dans le viseur', mark && Math.abs(mark[0] - x) < 4 && Math.abs(mark[1] - y) < 40, { x, y, mark });
  await film(); await page.mouse.down(); await page.waitForTimeout(1500); await page.mouse.up(); await page.keyboard.press('p'); await page.waitForTimeout(1200); await page.keyboard.press('p'); await page.waitForTimeout(1200); const clip = await stop();
  const quiet = clip.loud.some((_, k) => k > 25 && clip.loud.slice(k, k + 40).length === 40 && clip.loud.slice(k, k + 40).every((s) => s < 0.0005));
  check('une pause au milieu garde l’image et le son en place', clip.video === 'h264 720x1280' && clip.audio === 'aac' && clip.seconds > 3 && Math.abs(clip.sound - clip.seconds) < 0.4 && quiet && clip.loud.slice(-25).some((s) => s > 0.002), brief(clip));
  await page.locator('.sound-toggle').click(); const warned = await page.locator('.clip-muted').isVisible(); await film(); await page.waitForTimeout(1500);
  // A scene replaced under the take: the take is kept, the viewfinder closes.
  const cut = await stop(() => page.evaluate(() => { document.querySelector('.studio-bottom button[aria-label="Réinitialiser"]').disabled; document.querySelector('.recipes-trigger')?.click(); }).then(() => page.locator('.recipes-catalogue button').filter({ hasText: 'Torche' }).first().evaluate((b) => b.click())));
  await ready(); await page.waitForTimeout(500); const later = await page.evaluate(() => ({ clip: document.querySelector('.studio').dataset.clip ?? null, canvas: document.querySelector('canvas').getBoundingClientRect().width }));
  check('son coupé : prévenu, et la piste est muette', warned && cut.audio === 'aac' && cut.peak < 0.001, brief(cut)); check('changer de recette garde la prise et ferme le viseur', cut.seconds > 1 && later.clip === null && later.canvas === 1280, later);
  await open(); await page.keyboard.press('Escape'); check('Échap ferme le viseur', await key('Filmer').count() === 0);
});
const small = () => studio('telephone', '?engine=approx', { width: 390, height: 844 }, async ({ page, open, film, stop, view, shot }) => {
  await open(); const v = await view(); await shot('viseur'); check('téléphone, Basique : vertical d’office, entier', v.aspect === 0.563 && inside(v, 390, 844), v);
  await film(); await page.waitForTimeout(2500); await shot('prise'); const clip = await stop(); check('Basique : un clip d’une seule taille, avec le son', clip.video === 'h264 720x1280' && clip.audio === 'aac' && clip.seconds > 1.5 && clip.rms > 0.0005 && clip.light.some((l) => l > 3), brief(clip));
});
// Inside claude.ai a page may not download by itself: the host saves, and may refuse. A stand-in for it, not the real one.
const hosted = () => studio('hote', '?engine=approx', { width: 1280, height: 800 }, async ({ page, key, open, film }) => {
  await open(); let direct = 0; page.on('download', () => { direct += 1; }); const saved = () => page.evaluate(() => window.saved);
  await film(); await page.waitForTimeout(1200); await key('Arrêter le clip').click(); await key('Enregistrer le dernier clip').waitFor(); const refused = await saved();
  await key('Enregistrer le dernier clip').click(); await key('Enregistrer le dernier clip').waitFor({ state: 'detached' }); const kept = await saved();
  check('dans claude.ai : un refus garde le clip, le second essai l’enregistre', refused.length === 0 && kept.length === 1 && /^flame-lab-bois-.*\.mp4$/.test(kept[0].name) && kept[0].size > 1e4 && direct === 0, { kept, direct });
}, () => { let calls = 0; window.saved = []; window.claude = { use: async (name) => name === 'downloads' ? { save: async ({ filename, data }) => { calls += 1; if (calls === 1) throw { code: 'declined', message: '' }; window.saved.push({ name: filename, size: data.size }); return { status: 'saved' }; } } : null }; });
await Promise.all([blast(), (async () => { await small(); await hosted(); await logs(); })()]);
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(values.out, 'clip.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c232:clip] ${rows.length - bad}/${rows.length}`); assert.equal(bad, 0);
