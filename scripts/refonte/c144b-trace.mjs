import { FESTIVAL_SCORE } from '../../src/core/show/festival.ts';
import { createShowSession } from '../../src/core/show/session.ts';
import { showDomain } from '../../src/core/show/score.ts';
import { MAX_BRUSHES } from '../../src/core/sim/emitters.ts';

const scenarios = ['once', 'cancel', 'loop'].map(mode => {
  const score = createShowSession(FESTIVAL_SCORE, showDomain([4, 3, 2.5]), MAX_BRUSHES, 1 / 60);
  const frames = mode === 'cancel' ? 510 : score.totalSteps + 60;
  const commands = [];
  let step = 0;
  const emit = (frame, brushes) => commands.push({ frame, command: { type: 'showBrushes', brushes: structuredClone(brushes) } });
  for (let frame = 0; frame < frames; frame++) {
    if (mode === 'cancel' && frame >= 100 && frame < 135) continue;
    if (mode === 'cancel' && frame === 500) {
      emit(frame, []);
      break;
    }
    if (step === score.totalSteps && mode !== 'loop') {
      emit(frame, []);
      break;
    }
    if (step === score.totalSteps) step = 0;
    emit(frame, score.sample(step++));
  }
  return { mode, frames, commands };
});
if (process.argv.includes('--shift')) scenarios[0].commands[26].frame++;
console.log(JSON.stringify(scenarios));
