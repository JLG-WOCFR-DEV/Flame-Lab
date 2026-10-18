import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBasinScene, createFiniteFuel5mlScene, decodeLiquidScene,
  FINITE_FUEL_5ML_SCENE_NAME, parseLiquidScene, LiquidImportRevision } from '../src/liquids/scene.ts';
import { LiquidCommands } from '../src/liquids/commands.ts';
const base = createBasinScene();
assert.deepEqual(decodeLiquidScene(JSON.stringify(base)), base);
const invalid = change => { const s = structuredClone(base); change(s); assert.throws(() => parseLiquidScene(s)); };
invalid(s => { s.schemaVersion = 3; });
invalid(s => { delete s.thermalMode; });
invalid(s => { s.thermalMode = 'unknown'; });
const legacy = structuredClone(base);
legacy.schemaVersion = 1;
delete legacy.thermalMode;
const legacyBefore = JSON.stringify(legacy);
assert.deepEqual(parseLiquidScene(legacy), base);
assert.deepEqual(parseLiquidScene(legacy), parseLiquidScene(legacy));
assert.equal(JSON.stringify(legacy), legacyBefore);
assert.throws(() => parseLiquidScene({...legacy, thermalMode:'reactive-v1'}));
const reactive = {...base, thermalMode:'reactive-v1'};
assert.deepEqual(decodeLiquidScene(JSON.stringify(reactive)), reactive);
for (const [file, volumeM3, mode] of [
  ['cold-water-rest.json', 0.01484375, 'cold'],
  ['finite-fuel-5ml.json', 0.000005, 'reactive-v1'],
]) {
  const fixture = decodeLiquidScene(readFileSync(new URL(`./liquids/fixtures/${file}`, import.meta.url), 'utf8'));
  assert.equal(fixture.thermalMode, mode);
  const volume = fixture.initial.reduce((sum, region) => sum + region.width * region.height * fixture.domain.depth, 0);
  assert.ok(Math.abs(volume - volumeM3) < 1e-12);
  assert.doesNotThrow(() => parseLiquidScene({...fixture, domain:{...fixture.domain, nx:128, ny:96}}));
}
const fixtureFuel = decodeLiquidScene(readFileSync(new URL('./liquids/fixtures/finite-fuel-5ml.json', import.meta.url), 'utf8'));
const exampleFuel = createFiniteFuel5mlScene();
const {name: fixtureName, ...fixtureConditions} = fixtureFuel;
const {name: exampleName, ...exampleConditions} = exampleFuel;
assert.equal(exampleName, FINITE_FUEL_5ML_SCENE_NAME);
assert.notEqual(exampleName, fixtureName);
assert.deepEqual(exampleConditions, fixtureConditions);
assert.ok(Math.abs(exampleFuel.initial[0].width * exampleFuel.initial[0].height * exampleFuel.domain.depth - 0.000005) < 1e-12);
invalid(s => { s.flowModel = 'unknown'; });
assert.throws(() => decodeLiquidScene(' '.repeat(128 * 1024 + 1)));
assert.throws(() => decodeLiquidScene('{truncated'));
invalid(s => { s.ambientTemperature = 250; });
invalid(s => { s.domain.nx = 127; });
invalid(s => { s.domain.depth = NaN; });
invalid(s => { s.unknown = true; });
invalid(s => { s.solids[0].width = 0.003; });
invalid(s => { s.initial = [{...s.solids[0], material:'fuel', temperature:293.15}]; });
invalid(s => { s.initial = Array.from({length:33}, () => ({x:0,y:0,width:.01,height:.01,material:'water',temperature:293.15})); });
const initial = {...base, initial:[{x:.5,y:.2,width:.2,height:.1,material:'fuel',temperature:293.15}]};
invalid(s => { s.initial = [structuredClone(initial.initial[0]), structuredClone(initial.initial[0])]; });
const valid = parseLiquidScene(initial); initial.initial[0].x = 100; assert.equal(valid.initial[0].x,.5);
const revision = new LiquidImportRevision(); const first = revision.begin(); const second = revision.begin(); assert(!revision.isCurrent(first)); assert(revision.isCurrent(second)); revision.invalidate(); assert(!revision.isCurrent(second));
const commands = new LiquidCommands();
const c = {pointerId:1,tool:'water',x:1,y:1,radius:.025,litresPerSecond:1,ignitionWatts:100};
for(let i=0;i<100;i++) assert(commands.set(c));
assert.equal(commands.snapshot().length,1); assert.equal(commands.snapshot()[0].ignitionWatts,0);
const snapshot=commands.snapshot(); snapshot[0].litresPerSecond=5; assert.equal(commands.snapshot()[0].litresPerSecond,1);
for(let i=2;i<=32;i++) assert(commands.set({...c,pointerId:i})); assert(!commands.set({...c,pointerId:33}));
commands.release(1); assert(commands.set({...c,pointerId:33}));
commands.setPaused(true); assert.equal(commands.snapshot().length,0); assert(!commands.set(c)); commands.setPaused(false); assert.equal(commands.snapshot().length,0);
assert.throws(() => commands.set({...c,x:Infinity}));
console.log('Liquid scene and command foundation: roundtrip, bounds, corruption rejection, revision, capacity, pause PASS.');
