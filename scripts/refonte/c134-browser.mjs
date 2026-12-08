import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import fixture from '../fixtures/pyro-vj/attacks.json' with { type: 'json' };

const base = new URL(process.env.APP_URL ?? 'http://127.0.0.1:5564/');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && Number(base.port) >= 5200,
  'APP_URL doit désigner un serveur Portly local sur un port dédié ≥ 5200.');
const timeout = 60_000;
const ready = (page) => page.locator('main[data-phase="ready"]').waitFor({ timeout });
// Pyro-VJ sits in the sound drop-down. Attributes are read even when the menu is closed;
// clicks open the menu first and go through the accessible name.
const button = (page) => page.locator('button[aria-controls="pyro-vj-sources"]');
const openVj = async (page) => {
  const menu = page.getByRole('button', { name: 'Réglages du son', exact: true });
  if (await menu.getAttribute('aria-expanded') !== 'true') await menu.click();
  await page.getByRole('button', { name: 'Pyro-VJ', exact: true }).click();
};
const probe = (page) => page.evaluate(() => {
  const core = window.__FLAME_CORE__;
  const data = { steps: 0, writes: [], tools: [], gust: null };
  window.__vjProbe = data;
  const install = core.setSimulationPlayback.bind(core);
  const setFlow = core.setFlow.bind(core);
  const setGust = core.setGust.bind(core);
  core.setSimulationPlayback = (playback) => {
    if (playback) {
      const sample = playback.sample.bind(playback);
      playback.sample = (dt) => {
        const aim = sample(dt);
        if (aim) data.tools.push(aim.tool);
        data.steps++;
        return aim;
      };
    }
    install(playback);
  };
  core.setFlow = (patch) => {
    if (patch.wind) data.writes.push({ step: data.steps, wind: [...patch.wind] });
    setFlow(patch);
  };
  core.setGust = (gust) => { data.gust = gust; setGust(gust); };
});

async function replay(page) {
  return page.evaluate(async ({ frames, steps }) => {
    const { startStudioPyroVj } = await import('/src/app/studioSpectacle.ts');
    const { getPreset } = await import('/src/core/presets.ts');
    const core = window.__FLAME_CORE__;
    const initialWind = [...core.flow.wind];
    let index = 0;
    let step = 0;
    const commands = [];
    // Predetermined observations, clocked by the actual engine's call to sample().
    const playback = startStudioPyroVj(core, getPreset(core.presetId), undefined, (time) =>
      frames[index]?.at <= time ? frames[index++] : null);
    const sample = playback.sample.bind(playback);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        playback.stop();
        reject(new Error(`Rejeu arrêté au pas ${step}/${steps}.`));
      }, 30_000);
      playback.sample = (dt) => {
        const aim = sample(dt);
        commands.push({ dt, wind: [...core.flow.wind], gust: window.__vjProbe.gust ?? null, tool: aim?.tool ?? null });
        if (++step === steps) {
          queueMicrotask(() => {
            clearTimeout(timer);
            playback.stop();
            resolve({ commands, initialWind, restored: [...core.flow.wind] });
          });
        }
        return aim;
      };
    });
  }, fixture);
}

function wav(seconds, signal) {
  const rate = 48_000;
  const frames = seconds * rate;
  const buffer = Buffer.alloc(44 + 2 * frames);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8); buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(2 * frames, 40);
  for (let frame = 0; frame < frames; frame++) {
    const time = frame / rate;
    const sample = signal && time % 0.8 > 0.16 && time % 0.8 < 0.49 ? 0.65 * Math.sin(2 * Math.PI * 85 * time) : 0;
    buffer.writeInt16LE(Math.round(32767 * sample), 44 + 2 * frame);
  }
  return buffer;
}

async function open(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('flame-lab:fire-audio:v1', JSON.stringify({ muted: true, volume: 0 }));
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith('blob:')) window.__vjAudio = this;
      return play.call(this);
    };
    const devices = navigator.mediaDevices;
    const capture = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (options) => {
      if (window.__vjDeny) throw new DOMException('Permission refusée par le test', 'NotAllowedError');
      const stream = await capture(options);
      window.__vjStream = stream;
      if (window.__vjDelay) await new Promise((resolve) => { window.__vjRelease = resolve; });
      return stream;
    };
  });
  const url = new URL(`/?preset=bois&tier=S&engine=${engine}`, base);
  await page.goto(url.href);
  await ready(page);
  const actual = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__;
    if (core.engineId === 'approx') return 'approx';
    const { FlameCore } = await import('/src/core/FlameCore.ts');
    return core instanceof FlameCore ? 'tsl' : core.engineId;
  });
  assert.equal(actual, engine);
  await probe(page);
  return { page, errors };
}

const choose = async (page, file) => {
  await openVj(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Piste locale…', exact: true }).click();
  await (await chooser).setFiles(file);
};
const pressed = (page, value) => page.waitForFunction((wanted) =>
  document.querySelector('[aria-controls="pyro-vj-sources"]')?.getAttribute('aria-pressed') === wanted, String(value), { timeout });
const waitJet = async (page, source) => {
  try {
    await page.waitForFunction(() => window.__vjProbe.tools.includes('lance'), null, { timeout: 12_000 });
  } catch (error) {
    const observed = await page.evaluate(() => ({
      steps: window.__vjProbe.steps, tools: [...new Set(window.__vjProbe.tools)], winds: window.__vjProbe.writes.length,
      mic: window.__vjStream?.getAudioTracks().map((track) => ({ state: track.readyState, muted: track.muted })),
      file: window.__vjAudio?.currentTime,
    }));
    throw new Error(`Jet absent (${source}) : ${JSON.stringify(observed)}`, { cause: error });
  }
};

const directory = await mkdtemp(join(tmpdir(), 'flame-c134-'));
let browser;
try {
  const beats = join(directory, 'Basses.wav');
  const silent = join(directory, 'Silence.wav');
  await Promise.all([writeFile(beats, wav(12, true)), writeFile(silent, wav(2, false))]);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--mute-audio',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${beats}`,
  ] });
  let reference;
  for (const engine of ['approx', 'tsl']) {
    const { page, errors } = await open(browser, engine);
    try {
      assert.equal(await button(page).getAttribute('aria-pressed'), 'false');
      assert.deepEqual(await page.evaluate(() => window.__vjProbe.writes), []);
      const result = await replay(page);
      assert.deepEqual(result.restored, result.initialWind);
      if (reference) assert.deepEqual(result.commands, reference);
      else reference = result.commands;
      for (let step = 0; step < fixture.steps; step++) {
        const expected = fixture.changes.findLast((change) => change.step <= step);
        assert.equal(result.commands[step].dt, 1 / 60);
        assert.equal(result.commands[step].tool, expected.tool);
        assert.equal(Boolean(result.commands[step].gust), expected.wind >= 2);
        assert.equal(result.commands[step].wind[0] === result.initialWind[0], expected.wind === 0);
      }

      await probe(page);
      await choose(page, beats);
      await waitJet(page, 'piste locale');
      assert.ok(await page.evaluate(() => window.__vjProbe.writes.length > 0));
      await page.getByRole('button', { name: 'Mettre en pause', exact: true }).click();
      const paused = await page.evaluate(() => ({
        steps: window.__vjProbe.steps, time: window.__vjAudio.currentTime, paused: window.__vjAudio.paused,
        wind: [...window.__FLAME_CORE__.flow.wind],
      }));
      assert.equal(paused.paused, true);
      assert.deepEqual(paused.wind, result.initialWind);
      assert.match(await page.getByRole('status').filter({ hasText: 'En pause · Basses.wav' }).textContent(), /En pause/);
      await page.waitForFunction(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
      assert.deepEqual(await page.evaluate(() => [window.__vjProbe.steps, window.__vjAudio.currentTime]), [paused.steps, paused.time]);
      await page.getByRole('button', { name: 'Reprendre l’animation', exact: true }).click();
      await page.waitForFunction(({ steps, time }) => window.__vjProbe.steps > steps && window.__vjAudio.currentTime > time, paused, { timeout });
      await openVj(page);
      await pressed(page, false);
      assert.deepEqual(await page.evaluate(() => ({
        wind: [...window.__FLAME_CORE__.flow.wind], paused: window.__vjAudio.paused, hasSource: window.__vjAudio.hasAttribute('src'),
      })), { wind: result.initialWind, paused: true, hasSource: false });

      if (engine === 'approx') {
        await probe(page);
        await choose(page, silent);
        await page.getByText('Piste terminée.', { exact: true }).waitFor({ timeout });
        assert.deepEqual(await page.evaluate(() => [window.__vjProbe.tools, window.__vjProbe.writes]), [[], []]);

        await page.evaluate(() => { window.__vjDeny = true; });
        await page.locator('canvas').focus();
        await page.keyboard.press('j');
        await page.getByRole('button', { name: 'Micro', exact: true }).click();
        await page.getByText(/^Accès au micro refusé/).waitFor({ timeout });
        await pressed(page, false);
        await page.evaluate(() => { window.__vjDeny = false; window.__vjDelay = true; });
        await openVj(page);
        await page.getByRole('button', { name: 'Micro', exact: true }).click();
        await page.waitForFunction(() => Boolean(window.__vjRelease), null, { timeout });
        await openVj(page);
        await page.evaluate(() => { window.__vjRelease(); window.__vjDelay = false; });
        await page.waitForFunction(() => window.__vjStream.getTracks().every((track) => track.readyState === 'ended'), null, { timeout });
        await pressed(page, false);

        await probe(page);
        await openVj(page);
        await page.getByRole('button', { name: 'Micro', exact: true }).click();
        await page.getByText('Micro actif', { exact: true }).waitFor({ timeout });
        await waitJet(page, 'micro');
        await page.getByTitle('Changer de recette ou de scène').click();
        await page.getByRole('button', { name: 'Bougie', exact: false }).click();
        await page.waitForFunction(() => window.__FLAME_CORE__?.presetId === 'bougie', null, { timeout });
        await ready(page);
        await pressed(page, true);
        const recipeSteps = await page.evaluate(() => window.__vjProbe.steps);
        await page.waitForFunction((count) => window.__vjProbe.steps > count, recipeSteps, { timeout });
        await page.locator('canvas').focus();
        await page.keyboard.press('j');
        await pressed(page, false);
        assert.equal(await page.evaluate(() => window.__vjStream.getTracks().every((track) => track.readyState === 'ended')), true);

        await page.setViewportSize({ width: 390, height: 844 });
        await openVj(page);
        const mic = page.getByRole('button', { name: 'Micro', exact: true });
        assert.equal(await mic.evaluate((node) => node === document.activeElement), true);
        const sources = await page.getByRole('group', { name: 'Source audio de Pyro-VJ' }).boundingBox();
        assert.ok(sources && sources.x >= 0 && sources.y >= 0 && sources.x + sources.width <= 390 && sources.y + sources.height <= 844);
        await page.keyboard.press('Escape');
        assert.equal(await button(page).evaluate((node) => node === document.activeElement), true);
        assert.equal(await button(page).getAttribute('aria-expanded'), 'false');

        // Manual takeover: choosing a tool stops Pyro-VJ and its microphone.
        await page.setViewportSize({ width: 1280, height: 900 });
        await probe(page);
        await openVj(page);
        await page.getByRole('button', { name: 'Micro', exact: true }).click();
        await page.getByText('Micro actif', { exact: true }).waitFor({ timeout });
        await pressed(page, true);
        const key = await page.evaluate(() => document.querySelector('button[aria-keyshortcuts][title*="arroser"]')?.getAttribute('aria-keyshortcuts'));
        assert.ok(key, 'Raccourci de l’Arrosoir introuvable');
        await page.locator('canvas').focus();
        await page.keyboard.press(key);
        await pressed(page, false);
        await page.waitForFunction(() => window.__vjStream.getTracks().every((track) => track.readyState === 'ended'), null, { timeout });
        const handedOver = await page.evaluate(() => window.__vjProbe.tools.length);
        await page.waitForFunction(() => new Promise((resolve) => setTimeout(() => resolve(true), 500)));
        assert.equal(await page.evaluate(() => window.__vjProbe.tools.length), handedOver, 'Pyro-VJ commande encore les outils après la sélection manuelle');
      }
      assert.deepEqual(errors, []);
      console.log(`[C134] ${engine}: 66 pas exacts, piste, pause/reprise et restauration OK${engine === 'approx' ? ', silence, refus, annulation et changement de recette au faux micro OK' : ''}.`);
    } finally { await page.context().close(); }
  }
} finally {
  await browser?.close();
  await rm(directory, { recursive: true, force: true });
}
