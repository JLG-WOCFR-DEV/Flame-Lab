import {prepareGuided,advanceGuided,captureGuided,saveGuidedSession,restoreGuidedSession} from './flame-guided-probes.mjs';
import {recipeCandidateOptions} from '/scripts/lib/flame-recipe-calibration.mjs';
export {advanceGuided,captureGuided,saveGuidedSession,restoreGuidedSession};
export async function prepareRecipeCalibration(c,kind,variant){
 await prepareGuided(c,kind,variant==='off'?'off':'combined');
 c.engine.setFlameOptions(recipeCandidateOptions(kind,variant));
 c.calibration.variant=variant;
}
