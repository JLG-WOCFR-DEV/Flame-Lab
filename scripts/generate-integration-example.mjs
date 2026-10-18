import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
const r=JSON.parse(gunzipSync(await readFile('scripts/fixtures/bake-checkpoint-report.json.gz'))),c=r.cases.find(c=>c.kind==='torch'&&c.quality==='safe');
const document=structuredClone(c.before.cpu.document);document.savedAt='2026-10-10T00:00:00.000Z';
Object.assign(document.controls,{advectionScheme:'semi-lagrangian',vorticityConfinement:0,qualityPolicy:'fixed',adaptiveSimulationQuality:false,raySteps:48,renderScale:.7,denoise:false,bloom:false,showEmitterMeshes:false,showDomainBounds:false,showWorldAxes:false,showFloorGrid:false,simulationSpeed:1});
Object.assign(document.emitters[0].settings,{smokeDensity:6.5,temperature:10.8,emissionRate:1.35});
const a=await createSceneConfiguration({document,assets:[],cameraPose:{position:[8,5,10],target:[0,2.2,0],fov:42,freeFly:false}},
 {flame:{enabled:false,activeBox:false,lifespanSeconds:1,shreddingPerSecond:0,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0},optics:{enabled:false,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'},postEmissionFusion:false,sceneLights:false});
const out='public/integration-example';await mkdir(out,{recursive:true});await writeFile(out+'/'+a.jsonFileName,Buffer.from(await a.json.arrayBuffer()));await writeFile(out+'/'+a.bundleFileName,Buffer.from(await a.bundle.arrayBuffer()));console.log('[integration-example] Recipe JSON and bundle v2 generated; no GPU fields.');
