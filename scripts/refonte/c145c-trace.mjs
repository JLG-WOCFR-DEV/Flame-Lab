import { readFileSync } from 'node:fs';
import { PRESETS } from '../../src/core/presets.ts';
import { windAtTime } from '../../src/core/sim/windGust.ts';
import { spectacleScore, startStudioPyroVj, startStudioSpectacle } from '../../src/app/studioSpectacle.ts';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/pyro-vj/attacks.json', import.meta.url)));
const dt = 1 / 60;
const authored = { wind: [-0.3, 0.08, 0.12], gust: { frequency: 29, peak: [-0.8, 0.1, 0.2], spread: 13 } };
const initialStep = 123;
const scenarios = [];

function engine() {
  return {
    flow: { wind: authored.wind },
    gust: authored.gust,
    setFlow({ wind }) { this.flow.wind = wind; },
    setGust(gust) { this.gust = gust; },
    setSimulationPlayback(playback) { this.playback = playback; },
  };
}

function toolAim(aim) {
  return aim ? { tool: aim.tool, point: aim.point, cameraForward: aim.cameraForward } : null;
}

function readVj(time) {
  return fixture.frames.findLast(frame => frame.at <= time) ?? null;
}

for (const recipe of PRESETS) {
  const vj = engine();
  startStudioPyroVj(vj, recipe, authored.gust, readVj);
  const samples = Array.from({ length: fixture.steps }, (_, frame) => {
    const tool = toolAim(vj.playback.sample(dt));
    const wind = vj.gust === authored.gust ? null : windAtTime(vj.flow.wind, vj.gust, (initialStep + frame) * dt);
    return { frame, wind, tool };
  });
  vj.playback.stop();
  if (vj.flow.wind !== authored.wind || vj.gust !== authored.gust) throw Error('Vent TSL non restitué');
  scenarios.push({ recipe: recipe.id, mode: 'vj', paddle: false, initialStep, samples });

  for (const paddle of recipe.id === 'brasier' ? [false, true] : [false]) {
    const score = spectacleScore(recipe.id, paddle);
    if (!score) continue;
    const core = engine();
    let cue;
    startStudioSpectacle(core, recipe, score, authored.gust, label => { cue = label; }, () => {});
    const samples = Array.from({ length: Math.round(score.duration / dt) }, (_, frame) => {
      const tool = toolAim(core.playback.sample(dt));
      return { frame, cue, wind: core.flow.wind, tool };
    });
    core.playback.sample(dt);
    if (core.playback || core.flow.wind !== authored.wind || core.gust !== authored.gust) throw Error('Fin TSL non restituée');
    scenarios.push({ recipe: recipe.id, mode: 'spectacle', paddle, initialStep, samples });
  }
}
if (process.argv.includes('--shift')) scenarios[0].samples[3].frame++;
console.log(JSON.stringify(scenarios));
