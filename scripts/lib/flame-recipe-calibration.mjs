/** Candidate coefficients are fixed before the campaign; artistic model units. */
export const RECIPE_CALIBRATION_METHOD='guided-recipe-moderated-gains-v1';
export const RECIPE_VARIANTS=['off','smoke-tail','gentle'];
export const RECIPE_LIMITS=Object.freeze({heatRatioMin:.8,heatRatioMax:1.25,densityRatioMax:1.35,cooledLifeMax:0,
 whitePixelIncreaseMax:.005,checkpointSteps:[360,720],promotionRequiresRealFrameCost:true});
const DATA=Object.freeze({
 nappe:{lifespanSeconds:.6,smokePerSecond:.2,heatTarget:7.5,heatStrengthPerSecond:.35,expansionPerSecond:.1,shreddingPerSecond:.5},
 bois:{lifespanSeconds:.5,smokePerSecond:.15,heatTarget:9,heatStrengthPerSecond:.3,expansionPerSecond:.08,shreddingPerSecond:.4},
 piece:{lifespanSeconds:.35,smokePerSecond:.08,heatTarget:8,heatStrengthPerSecond:.03,expansionPerSecond:.03,shreddingPerSecond:.25},
});
export function recipeCandidateOptions(kind,variant){
 if(!DATA[kind]||!RECIPE_VARIANTS.includes(variant))throw new Error('Unknown recipe calibration');
 const o={enabled:variant!=='off',activeBox:false,...DATA[kind]};
 if(variant!=='gentle'){o.heatStrengthPerSecond=0;o.expansionPerSecond=0;o.shreddingPerSecond=0;}
 if(variant==='off')o.smokePerSecond=0;
 return o;
}
export function evaluateRecipeCandidate(item,variant){
 const result={kind:item.kind,quality:item.quality,variant,status:'pass',metrics:[],reasons:[],defaultPromotion:false};
 for(const step of RECIPE_LIMITS.checkpointSteps){
  const off=item.records.find(r=>r.variant==='off'&&r.step===step),on=item.records.find(r=>r.variant===variant&&r.step===step);
  if(!off||!on)throw new Error('Missing comparison checkpoint');
  const heatRatio=on.stats.temperatureSum/off.stats.temperatureSum,densityRatio=on.stats.densitySum/off.stats.densitySum;
  const whitePixelIncrease=on.image.whiteFraction-off.image.whiteFraction;
  result.metrics.push({step,heatRatio,densityRatio,whitePixelIncrease});
  if(heatRatio<RECIPE_LIMITS.heatRatioMin||heatRatio>RECIPE_LIMITS.heatRatioMax)result.reasons.push('Heat envelope exceeded at '+step);
  if(densityRatio>RECIPE_LIMITS.densityRatioMax)result.reasons.push('Density envelope exceeded at '+step);
  if(whitePixelIncrease>RECIPE_LIMITS.whitePixelIncreaseMax)result.reasons.push('White area exceeded at '+step);
 }
 const cooled=item.records.find(r=>r.variant===variant&&r.step===1440);
 if(!cooled||cooled.stats.flameMax>RECIPE_LIMITS.cooledLifeMax)result.reasons.push('Remaining life at 12 s');
 if(result.reasons.length)result.status='no-go';
 result.interpretation='Heuristic artistic envelope on this recipe/profile; visual review and real-frame cost still required';
 return result;
}
