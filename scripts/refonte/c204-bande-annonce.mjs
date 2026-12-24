// C204: the 30 s trailer, filmed in the studio itself. Headless Chrome, real GPU. Every shot plays one scene step
// by step (60 steps and 60 images per simulated second, whatever the machine takes), with the tools of the app; a
// ring shows the hand. The sound is the studio's own player (StudioAudioAdapter) rendered offline from the same
// activity. It is not a recording of the live frame rate.
// Usage (Portly server first): npm run c204:bande-annonce -- --port 5311 [--shots foyer,buche] [--draft] [--montage] [--out dir]
// Grid M and the « Équilibré » profile, those a visitor gets, the flames drawn at full resolution.
//   --draft: usual resolution, stills of each shot only. --montage: joins the shots already filmed (ffmpeg required).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C204/film' },
  shots: { type: 'string' }, draft: { type: 'boolean', default: false }, montage: { type: 'boolean', default: false } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const FPS = 60, SIZE = [1920, 1080];

/**
 * `before`: simulated seconds played before the first image. `camera`: poses [time, position, target, fov], eased.
 * `zoom`: field of view at the end, as a share of the first one.
 * `hold`: a tool held [from, to, tool, point]; `tap`: a single press [time, action, point]. Points in metres.
 */
const SHOTS = [
  { id: 'foyer', query: '?foyer=buches', seconds: 4.4, before: 70, text: 'Un feu qu’on touche.', textAt: 1.1,
    camera: [[0, [0.5, 0.34, 0.95], [0, 0.24, 0], 40], [4.4, [1.3, 0.85, 2.25], [0, 0.57, 0], 40]] },
  { id: 'buche', query: '?foyer=buches', seconds: 3.8, before: 100, text: 'Nourrissez-le.', textAt: 0.2,
    camera: [[0, [-0.85, 0.75, 1.25], [0, 0.3, 0], 42], [3.8, [-0.7, 0.62, 1.15], [0, 0.32, 0], 42]], tap: [0.55, 'addLog', [0, 0.34, 0]] },
  { id: 'souffle', query: '?foyer=buches', seconds: 5.0, before: 185, text: 'Attisez-le.', textAt: 0.2,
    camera: [[0, [0.55, 0.42, 0.95], [0, 0.2, 0], 40], [5.0, [0.42, 0.36, 0.85], [0, 0.2, 0], 40]], hold: [0.5, 4.2, 'souffle', [0.08, 0.1, 0.14]] },
  { id: 'bougie', query: '?scene=bougie', seconds: 4.2, before: 12, text: 'Soufflez-la.', textAt: 0.2,
    camera: [[0, [0.16, 0.12, 0.24], [0, 0.062, 0], 34], [4.2, [0.12, 0.1, 0.2], [0, 0.066, 0], 34]], tap: [1.5, 'blowCandle', null] },
  { id: 'cabane', query: '?preset=cabane', seconds: 4.4, before: 24, rescue: true, zoom: 0.88, text: 'Sauvez la cabane.', textAt: 0.2,
    camera: [[0, null, null, null], [4.4, null, null, null]], hold: [0.4, 4.4, 'eau', 'hottest'] },
  { id: 'chute', query: '?preset=cabane', seconds: 3.4, before: 'ruin', rescue: true, text: 'Ou pas.', textAt: 0.9,
    camera: [[0, null, null, null], [3.4, null, null, null]] },
  { id: 'fin', query: '?foyer=buches', seconds: 4.8, before: 235, title: true,
    camera: [[0, [0.6, 0.4, 1.2], [0, 0.3, 0], 40], [4.8, [0.66, 0.43, 1.3], [0, 0.31, 0], 40]] },
];
const wanted = values.shots ? values.shots.split(',') : SHOTS.map(({ id }) => id);
for (const id of wanted) assert.ok(SHOTS.some((shot) => shot.id === id), `Plan inconnu : ${id}`);

/** Runs in the page: plays one shot, hands every image to the encoder, then renders its sound. */
async function play({ shot, fps, size, draft }) {
  const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue;
  core.setPaused(true); core.stop(); core.setFramingOffset(0); core.setRenderProfile('balanced');
  if (!draft) core.setRenderParams({ renderScale: 1, raySteps: 128 });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  core.resetSimulation(); if (shot.rescue) core.startRescue();
  const home = core.getCameraPose(), poses = shot.camera.map(([at, position, target, fov]) => ({ at, position: position ?? home.position, target: target ?? home.target, fov: fov ?? home.fov })); if (shot.zoom) poses[1].fov *= shot.zoom;
  const settle = () => queue.onSubmittedWorkDone();
  const started = performance.now(); let played = 0;
  // Before the first image. A lost cabin: up to the end of the game, then to just before its roof lets go.
  const until = shot.before === 'ruin' ? () => core.rescue?.phase === 'lost' || played > 60 * 130 : () => played >= shot.before * 60;
  for (; !until(); played += 1) { core.stepSimulation(); if (played % 24 === 23) { if (shot.rescue) await core.countHouse(); await settle(); } }
  const log = [`avant : ${(played / 60).toFixed(1)} s simulées en ${((performance.now() - started) / 1000).toFixed(1)} s`];
  // The picture is composed on a plain canvas: scene, ring of the hand, words.
  const [w, h] = size, sheet = new OffscreenCanvas(w, h), g = sheet.getContext('2d'), canvas = document.querySelector('#flame-viewport');
  const ease = (x) => x * x * (3 - 2 * x), fade = (t, from, to, d = 0.3) => Math.max(0, Math.min(1, (t - from) / d, (to - t) / d));
  const project = (point) => { const v = core.camera.position.clone().set(...point).project(core.camera); return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h]; };
  let hand = null;
  const draw = (t) => {
    g.globalAlpha = 1; g.drawImage(canvas, 0, 0, w, h);
    if (hand && hand.level > 0) {
      const [x, y] = hand.at, r = h * (0.034 - 0.008 * hand.down);
      g.globalAlpha = 0.9 * hand.level; g.lineWidth = h * 0.0035; g.strokeStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = h * 0.01;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.globalAlpha = 0.35 * hand.down * hand.level; g.fillStyle = '#fff'; g.fill(); g.shadowBlur = 0;
    }
    g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = h * 0.02;
    if (shot.text) { const a = fade(t, shot.textAt, shot.seconds + 0.05, 0.25); if (a > 0) { g.globalAlpha = a; g.textAlign = 'left'; g.font = `600 ${h * 0.062}px system-ui, sans-serif`; g.fillText(shot.text, w * 0.06, h * 0.9); } }
    if (shot.title) { const a = fade(t, 0.15, 99, 0.5); g.globalAlpha = a; g.textAlign = 'center'; g.font = `700 ${h * 0.13}px system-ui, sans-serif`; g.fillText('Flame Lab', w / 2, h * 0.24); g.font = `400 ${h * 0.036}px system-ui, sans-serif`; g.fillText('Un feu simulé, dans votre navigateur', w / 2, h * 0.305); }
    g.shadowBlur = 0; g.globalAlpha = 1;
  };
  let encoder = null, pending = []; const flush = async () => { const chunks = pending; pending = []; if (chunks.length) await window.saveVideo(await (async () => { const bytes = await new Blob(chunks).arrayBuffer(); return toBase64(bytes); })()); };
  const toBase64 = (bytes) => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1)); reader.onerror = reject; reader.readAsDataURL(new Blob([bytes])); });
  let failure = null;
  if (!draft) {
    encoder = new VideoEncoder({ output: (chunk) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); pending.push(data); }, error: (e) => { failure = e; } });
    encoder.configure({ codec: 'avc1.640033', width: w, height: h, bitrate: 60e6, framerate: fps, latencyMode: 'quality', avc: { format: 'annexb' } });
  }
  const frames = Math.round(shot.seconds * fps), stills = draft ? [0.12, 0.45, 0.8, 0.98].map((f) => Math.round(f * (frames - 1))) : [], sound = [], shots = [];
  let aim = null, ndc = null;
  for (let i = 0; i < frames; i += 1) {
    const t = i / fps, k = poses.length === 2 ? ease(Math.min(1, t / shot.seconds)) : 0, mix = (a, b) => a.map((x, j) => x + (b[j] - x) * k);
    core.setCameraPose({ position: mix(poses[0].position, poses[1].position), target: mix(poses[0].target, poses[1].target), fov: poses[0].fov + (poses[1].fov - poses[0].fov) * k });
    core.camera.updateMatrixWorld();
    const forward = core.camera.getWorldDirection(core.camera.position.clone()), cameraForward = [forward.x, forward.y, forward.z];
    if (shot.hold) {
      const [from, to, tool, where] = shot.hold;
      if (where === 'hottest' ? i % 24 === 0 || !aim : !aim) {
        const point = where === 'hottest' ? core.rescue?.hottest ?? aim ?? [0, 0.4, 0.3] : where, p = project(point); ndc = [p[0] / w * 2 - 1, 1 - p[1] / h * 2];
        const pick = tool === 'eau' ? core.pickWater(...ndc)?.impact.point : null, next = pick ?? point; aim = next;
      }
      const on = t >= from && t < to, at = project(aim), was = hand?.at ?? at;
      hand = { at: [was[0] + (at[0] - was[0]) * 0.12, was[1] + (at[1] - was[1]) * 0.12], level: fade(t, from - 0.35, to + 0.4, 0.2), down: on ? 1 : 0 };
      core.setToolInput({ tool, active: on, point: aim, cameraForward });
    }
    if (shot.tap) {
      const [when, action, where] = shot.tap;
      if (i === Math.round(when * fps)) core[action]();
      hand = where ? { at: project(where), level: fade(t, when - 0.4, when + 0.45, 0.2), down: Math.max(0, 1 - Math.abs(t - when) / 0.18) } : null;
    }
    core.stepOnce(); draw(t);
    if (i % 6 === 0) { const m = core.metrics; sound.push({ activity: { ...m.activity }, simulationTime: m.simulationTime, fx: m.fx && { ...m.fx } }); }
    if (stills.includes(i)) await window.saveStill(await toBase64(await (await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()), stills.indexOf(i));
    if (encoder) { const frame = new VideoFrame(sheet, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); encoder.encode(frame, { keyFrame: i % 60 === 0 }); frame.close(); }
    if (shot.rescue && i % 24 === 23) await core.countHouse();
    if (i % 30 === 29) { await flush(); if (failure) throw failure; }
    while (encoder && encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 4));
    await settle(); await new Promise((r) => requestAnimationFrame(r));
  }
  if (encoder) { await encoder.flush(); encoder.close(); await flush(); if (failure) throw failure; }
  log.push(`${frames} images en ${((performance.now() - started) / 1000).toFixed(1)} s au total`, `rescue ${core.rescue?.phase ?? '-'}`);
  if (!draft) {
    // The studio's player on an offline clock: one activity sample every 0.1 s, as in the app.
    const { StudioAudioAdapter } = await import('/src/app/audio/studioAudio.ts'), rate = 48_000, context = new OfflineAudioContext(1, Math.round(shot.seconds * rate), rate);
    const go = context.resume.bind(context), wait = context.suspend.bind(context);
    Object.defineProperties(context, { state: { get: () => 'running' }, resume: { value: async () => {} }, suspend: { value: async () => {} }, close: { value: async () => {} } });
    let seed = 7; Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const player = new StudioAudioAdapter({ muted: false, volume: 1 }, () => {}, () => context), pause = () => new Promise((r) => setTimeout(r));
    const feed = async (k) => { player.sample(sound[k], 1000 + k * 100); player.tick(1000 + k * 100, true); await pause(); };
    player.gesture(true); await feed(0); player.tick(1000, true);
    for (let k = 1; k < sound.length; k += 1) void wait(k * 0.1).then(async () => { await feed(k); void go(); });
    const data = (await context.startRendering()).getChannelData(0); let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v));
    log.push(`son : crête ${peak.toFixed(3)}`); await window.saveSound(await toBase64(data.buffer));
  }
  return log;
}

async function film(shot) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] }, deviceScaleFactor: 1 }); page.setDefaultTimeout(120_000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const video = [], file = (ext) => join(out, `${shot.id}.${ext}`); let sound = null;
    await page.exposeFunction('saveVideo', (data) => { video.push(Buffer.from(data, 'base64')); });
    await page.exposeFunction('saveSound', (data) => { sound = Buffer.from(data, 'base64'); });
    await page.exposeFunction('saveStill', (data, i) => writeFile(join(out, `essai-${shot.id}-${i}.jpg`), Buffer.from(data, 'base64')));
    await page.goto(`http://127.0.0.1:${values.port}/${shot.query}&tier=M`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && window.__FLAME_CORE__);
    const log = await page.evaluate(play, { shot, fps: FPS, size: SIZE, draft: values.draft });
    if (!values.draft) {
      await writeFile(file('h264'), Buffer.concat(video)); await writeFile(file('f32'), sound);
    }
    console.log(shot.id.padEnd(10), log.join(' · '), errors.length ? `ERREURS ${JSON.stringify(errors).slice(0, 600)}` : '');
    assert.equal(errors.length, 0, `${shot.id} : erreurs de page`);
  } finally { await browser.close(); }
}

if (!values.montage) {
  // Two shots at a time: more would only wait for the same GPU.
  const rest = SHOTS.filter(({ id }) => wanted.includes(id)); let failed = 0;
  await Promise.all([0, 1].map(async () => { while (rest.length) { const shot = rest.shift(); try { await film(shot); } catch (error) { failed += 1; console.log(shot.id, 'ÉCHEC', String(error.stack).slice(0, 700)); } } }));
  assert.equal(failed, 0, `${failed} plan(s) en échec`);
} else {
  const files = SHOTS.flatMap(({ id }) => [join(out, `${id}.h264`), join(out, `${id}.f32`)]), total = SHOTS.reduce((sum, { seconds }) => sum + seconds, 0);
  for (const file of files) await readFile(file);
  // Raw images carry no reliable clock: they are numbered. Straight cuts; the sound of each shot opens and closes in a breath, so that a cut never clicks.
  const parts = SHOTS.map(({ seconds }, i) => `[${2 * i}:v]setpts=N/${FPS}/TB,fps=${FPS}[p${i}];[${2 * i + 1}:a]afade=t=in:d=0.06,afade=t=out:st=${(seconds - 0.08).toFixed(2)}:d=0.08[a${i}]`);
  const graph = `${parts.join(';')};${SHOTS.map((_, i) => `[p${i}][a${i}]`).join('')}concat=n=${SHOTS.length}:v=1:a=1[v0][s0];[v0]fade=t=in:d=0.4,fade=t=out:st=${(total - 0.5).toFixed(2)}:d=0.5,split[v1][v2];[v2]scale=1280:-2:flags=lanczos[small];[s0]loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=out:st=${(total - 0.7).toFixed(2)}:d=0.7,aresample=48000,alimiter=limit=0.75:level=0,asplit[s1][s2]`;
  const x264 = (crf) => ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...files.flatMap((file) => file.endsWith('.f32') ? ['-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', file] : ['-i', file]), '-filter_complex', graph,
    '-map', '[v1]', '-map', '[s1]', ...x264(18), join(out, 'flame-lab-1080p.mp4'), '-map', '[small]', '-map', '[s2]', ...x264(23), join(out, 'flame-lab-720p.mp4')], { stdio: 'inherit' });
  for (const name of ['flame-lab-1080p.mp4', 'flame-lab-720p.mp4']) console.log(name, execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate', '-of', 'compact', join(out, name)]).toString().trim().replace(/\n/g, ' | '));
}
