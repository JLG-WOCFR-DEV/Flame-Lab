import './palette.css';
import { PaletteBench, PALETTE_QUALITY, type PaletteQuality } from './PaletteBench.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const status = document.querySelector<HTMLDivElement>('#status')!;
const settings = document.querySelector<HTMLFieldSetElement>('#settings')!;
const pause = document.querySelector<HTMLButtonElement>('#pause')!;
const depth = document.querySelector<HTMLInputElement>('#depth')!;
const angle = document.querySelector<HTMLInputElement>('#angle')!;
const coupled = document.querySelector<HTMLInputElement>('#coupled')!;
const quality = document.querySelector<HTMLSelectElement>('#quality')!;
const controller = new AbortController();
let bench: PaletteBench | undefined;
let timer = 0;
const fail = (message: string) => { status.textContent = message; status.hidden = false; settings.disabled = true; };
window.addEventListener('pagehide', () => { controller.abort(); clearInterval(timer); bench?.dispose(); }, { once: true });

try {
  bench = await PaletteBench.create(canvas, controller.signal, fail);
  // Explicit bench API for diagnostics and deterministic checks, same convention as core.html.
  Object.assign(window, { __FLAME_CORE__: bench });
  status.hidden = true;
  settings.disabled = false;
  const sync = () => {
    if (!bench?.ready) return;
    if (document.activeElement !== depth) depth.value = String(bench.motion.target[2]);
    if (document.activeElement !== angle) angle.value = String(Math.round(bench.motion.targetAngle * 180 / Math.PI));
    document.querySelector('#depth-value')!.textContent = `${Number(depth.value).toFixed(2).replace('.', ',')} m`;
    document.querySelector('#angle-value')!.textContent = `${angle.value}°`;
    document.querySelector('#metrics')!.textContent = bench.paused ? 'En pause' : `${Math.round(bench.fps)} images/s`;
  };
  const options = { signal: controller.signal };
  depth.addEventListener('input', () => { bench!.motion.target[2] = Number(depth.value); sync(); }, options);
  angle.addEventListener('input', () => { bench!.motion.targetAngle = Number(angle.value) * Math.PI / 180; sync(); }, options);
  coupled.addEventListener('change', () => bench!.setCoupled(coupled.checked), options);
  quality.addEventListener('change', () => {
    bench!.setQuality(quality.value as PaletteQuality);
    document.querySelector('#quality-help')!.textContent = PALETTE_QUALITY[bench!.quality].description;
  }, options);
  pause.addEventListener('click', () => { bench!.setPaused(!bench!.paused); pause.textContent = bench!.paused ? 'Reprendre' : 'Pause'; sync(); }, options);
  document.querySelector('#reset')!.addEventListener('click', () => { bench!.reset(); sync(); }, options);
  document.querySelector('#center')!.addEventListener('click', () => { bench!.motion.target = [0, 0.85, 0]; bench!.motion.targetAngle = 0; sync(); }, options);
  timer = window.setInterval(sync, 200);
  sync();
} catch (error) {
  if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error));
}
