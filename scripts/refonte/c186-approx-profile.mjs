// C186a: CPU profile of ApproxFlameEngine (?engine=approx) on headless Chrome.
// Measures 390×844 and 1280×720 across: repos (bois), souffle continu (bois,
// with side-by-side PNG capture), and festival. Identifies dominant CPU cost.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
const HIDE_STUDIO_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C186' },
} });

const OUT = resolve(args.out);
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
});

const VIEWPORTS = [
  { width: 390, height: 844, label: '390x844' },
  { width: 1280, height: 720, label: '1280x720' },
];

const report = {
  lot: 'C186a',
  browser: browser.version(),
  date: new Date().toISOString(),
  runs: [],
  errors: [],
};

function dominantCost(profile) {
  const parts = [
    ['updateMs', profile.updateMs],
    ['projectionMs', profile.projectionMs],
    ['solidsMs', profile.solidsMs],
    ['tonguesMs', profile.tonguesMs],
    ['shadeMs', profile.shadeMs],
    ['embersMs', profile.embersMs],
  ];
  const total = profile.totalDrawMs + profile.updateMs;
  if (!(total > 0)) return 'indéterminé';
  parts.sort((a, b) => b[1] - a[1]);
  const [name, value] = parts[0];
  const second = parts[1]?.[1] ?? 0;
  if (value / total > 0.35 && value > second * 1.25) return name;
  return 'indéterminé';
}

async function measureCase(viewport, preset, mode) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const url = new URL(`http://127.0.0.1:${args.port}/index.html`);
  url.searchParams.set('preset', preset);
  url.searchParams.set('engine', 'approx');
  url.searchParams.set('tier', 'S');
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.engineId === 'approx' && window.__FLAME_CORE__?.isRunning && document.querySelector('main')?.getAttribute('data-phase') === 'ready');
  await page.addStyleTag({ content: HIDE_STUDIO_UI });
  await page.waitForTimeout(1500);

  if (mode === 'souffle') {
    await page.evaluate(() => {
      window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point: [0, 0.25, 0], cameraForward: [1, 0, 0] });
    });
  }

  await page.evaluate(() => window.__FLAME_CORE__.setProfiling(true));
  await page.waitForTimeout(3000);
  const profile = await page.evaluate(() => window.__FLAME_CORE__.readProfile());
  let shot = null;
  if (viewport.label === '1280x720' && preset === 'bois') {
    shot = (await page.screenshot()).toString('base64');
  }
  await page.evaluate(() => window.__FLAME_CORE__.setProfiling(false));
  report.errors.push(...errors);
  await context.close();

  const dom = dominantCost(profile);
  const entry = { viewport: viewport.label, preset, mode, dominant: dom, profile };
  report.runs.push(entry);
  console.log(`[C186a] ${viewport.label} ${preset}/${mode}: draw=${profile.totalDrawMs.toFixed(3)}ms upd=${profile.updateMs.toFixed(3)}ms solids=${profile.solidsMs.toFixed(3)}ms tongues=${profile.tonguesMs.toFixed(3)}ms shade=${profile.shadeMs.toFixed(3)}ms embers=${profile.embersMs.toFixed(3)}ms proj=${profile.projectionMs.toFixed(3)}ms puffs=${profile.activePuffs.toFixed(0)} niveau=${profile.fieldLevel} dom=${dom}`);
  return shot;
}

try {
  let restShot = null, souffleShot = null;
  for (const vp of VIEWPORTS) {
    const rShot = await measureCase(vp, 'bois', 'repos');
    const sShot = await measureCase(vp, 'bois', 'souffle');
    if (rShot) restShot = rShot;
    if (sShot) souffleShot = sShot;
    await measureCase(vp, 'festival', 'repos');
  }

  if (restShot && souffleShot) {
    const sheetPage = await browser.newPage({ viewport: { width: 1280, height: 420 } });
    const pngBase64 = await sheetPage.evaluate(async ({ restShot, souffleShot }) => {
      const tw = 640, th = 360;
      const canvas = document.createElement('canvas');
      canvas.width = tw * 2;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0b0b0e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const items = [
        ['Basique (approx) · Bois · Repos', restShot],
        ['Basique (approx) · Bois · Souffle continu', souffleShot],
      ];
      for (let i = 0; i < items.length; i++) {
        const img = new Image();
        img.src = `data:image/png;base64,${items[i][1]}`;
        await img.decode();
        ctx.drawImage(img, i * tw, 0, tw, th);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(i * tw, 0, tw, 30);
        ctx.fillStyle = '#f5f2eb';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText(items[i][0], i * tw + 12, 21);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, { restShot, souffleShot });
    await sheetPage.close();
    await writeFile(join(OUT, 'basique-souffle.png'), Buffer.from(pngBase64, 'base64'));
  }
} finally {
  await browser.close();
  await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}

assert.deepEqual(report.errors, [], 'Erreurs pendant c186:profile');
console.log(`[C186a] PASS, rapport ${join(OUT, 'report.json')}`);
