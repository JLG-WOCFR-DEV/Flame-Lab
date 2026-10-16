/** Same source, camera, fixed simulated clock and budgets for each explicit A/B phase. */
export const FLAME_SHAPE_GAINS=Object.freeze({enabled:true,lifespanSeconds:1,smokePerSecond:.8,heatTarget:12,heatStrengthPerSecond:5,expansionPerSecond:3,shreddingPerSecond:0,activeBox:false});
export async function prepareFlameShape(c,kind) {
  const e=c.engine;e.clearEmitterScene();e.reset();e.setFlameDebugView(null);
  Object.assign(c.controls,c.presets.Torche,{emissionEnabled:kind==='torch',paused:true,raySteps:40,renderScale:.42,
    pressureIterations:2,qualityPolicy:'fixed',vorticityConfinement:0,advectionScheme:'semi-lagrangian',showDomainBounds:false,showEmitterMeshes:false});
  e.applyControls(c.controls,true);
  if(kind==='torch')e.addGroundFlameEmitter();
  else if(kind==='jet')await e.prepareInteractiveMaterials();
  else throw new Error('Unknown shape fixture');
}
export function flameShapeStats(c,values) {
  let heat=0,active=0,invalid=0;const min=[...c.grid],max=[-1,-1,-1];
  for(let i=0;i<c.n;i++) {
    const temperature=values[4*i+1];heat+=temperature;if(!Number.isFinite(temperature))invalid++;
    if(temperature>.1) {active++;const p=[i%c.grid[0],Math.floor(i/c.grid[0])%c.grid[1],Math.floor(i/(c.grid[0]*c.grid[1]))];
      for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}}
  }
  return {heat,active,min,max,invalid};
}
export async function runFlameShapePhase(c,kind,phase,activeBox=false) {
  const e=c.engine;e.reset();
  const options={...FLAME_SHAPE_GAINS,activeBox};
  if(phase==='off')options.enabled=false;
  if(phase==='outputs')options.expansionPerSecond=0;
  if(phase==='expansion'){options.smokePerSecond=0;options.heatStrengthPerSecond=0;}
  e.setFlameOptions(options);
  if(kind==='jet')e.queueInteractionStroke({schemaVersion:1,id:'flame-jet-fixture-v1',kind:'flamethrower',startedAtSimulationTime:0,
    radius:.35,amountPerSecond:1,seed:20261005,points:[{x:-3,y:2,z:0}],direction:{x:1,y:0,z:0},streamLength:5,sustain:true});
  await c.step(120);c.render();
  return {kind,phase,options,stats:flameShapeStats(c,await c.read(e.dyeA)),camera:e.getCameraPose(),simulationTime:e.simulationTime};
}
/** Explicit canvas export when the collaborative screenshot service is unavailable. */
export function captureFlameShape(c) {
  c.engine.renderPipeline.render();
  const output=document.createElement('canvas');output.width=480;output.height=240;
  output.getContext('2d').drawImage(c.engine.canvas,0,0,output.width,output.height);
  return output.toDataURL('image/jpeg',.8);
}
