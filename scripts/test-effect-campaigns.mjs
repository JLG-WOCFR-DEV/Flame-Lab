import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { withCampaignScope } from './refonte/campaign-scope.mjs';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
test('scope closes LIFO once, awaits close, retains operation plus all cleanup failures', async () => {
 const events=[], closing=deferred(), started=deferred(); const body = Error('body');
 const pending=withCampaignScope(async r=>{
  await r.acquire('profile',async()=>({}),async()=>{events.push('profile'); throw Error('rm');});
  await r.acquire('browser',async()=>({}),async()=>{events.push('browser');started.resolve();await closing.promise;throw Error('close');});
  throw body;
 });
 const result=assert.rejects(pending,e=>{ assert.ok(e instanceof AggregateError); assert.equal(e.errors[0],body); assert.equal(e.errors.length,3); return true; });
 await started.promise; assert.deepEqual(events,['browser']); closing.resolve(); await result; assert.deepEqual(events,['browser','profile']);
});
test('late acquisition after abort is closed before settlement; no successor starts', async()=>{
 const controller=new AbortController(), launch=deferred(), started=deferred(),events=[];
 const pending=withCampaignScope(async r=>{
  await r.acquire('profile',async()=>({}),async()=>events.push('rm'));
  await r.acquire('browser',()=>{started.resolve();return launch.promise},async()=>events.push('close'));
  assert.fail('stale acquisition returned');
 },{signal:controller.signal});
 const result=assert.rejects(pending,{name:'AbortError'}); await started.promise;controller.abort();launch.resolve({});await result;assert.deepEqual(events,['close','rm']);
});
test('early release idempotent and process listeners always removed', async()=>{
 const events=new EventEmitter();let closed=0;
 await withCampaignScope(async r=>{ const a=await r.acquire('page',async()=>({}),async()=>{closed++});await r.release(a);await r.release(a);},{events});
 assert.equal(closed,1);assert.equal(events.listenerCount('SIGINT'),0);assert.equal(events.listenerCount('SIGTERM'),0);
});

test('failed browser launch removes its acquired profile; a late context closes before its profile', async () => {
 const { withPersistentBrowser } = await import('./refonte/campaign-scope.mjs');
 const { mkdtemp, rm, access, readdir } = await import('node:fs/promises');
 const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
 const directory = await mkdtemp(join(tmpdir(), 'flame-effect-campaign-'));
 try {
  await assert.rejects(withPersistentBrowser(directory, { launchPersistentContext() { throw Error('launch denied'); } }, {}, () => assert.fail()), error => error._tag === 'CampaignResourceError' && error.stage === 'acquire');
  assert.deepEqual(await readdir(directory), []);
  const controller = new AbortController(), launched = deferred(), started = deferred(), closing = deferred(), closeStarted = deferred();
  let profile, settled = false;
  const result = withCampaignScope(() => withPersistentBrowser(directory, {
   launchPersistentContext(path, options) {
    profile = path; assert.equal(options.handleSIGINT, false); started.resolve(); return launched.promise;
   },
  }, {}, () => assert.fail('aborted browser cannot run a case')), { signal: controller.signal }).finally(() => { settled = true; });
  const rejected = assert.rejects(result, { name: 'AbortError' }); await started.promise;
  controller.abort(); launched.resolve({ close: async () => { await access(profile); closeStarted.resolve(); await closing.promise; } });
  await closeStarted.promise; assert.equal(settled, false); await access(profile);
  closing.resolve(); await rejected; await assert.rejects(access(profile));
 } finally { await rm(directory, { recursive: true, force: true }); }
});
test('process interruption is inherited by child scopes and prevents subsequent acquisitions', async () => {
 const events = new EventEmitter(), entered = deferred(), finish = deferred(); let acquired = 0, closed = 0;
 const result = withCampaignScope(async r => {
  await r.acquire('lock', async () => ({}), async () => { closed++; });
  await withCampaignScope(async child => {
   entered.resolve(); await finish.promise;
   await assert.rejects(child.acquire('successor', async () => { acquired++; return {}; }, async () => {}), { name: 'AbortError' });
  });
 }, { events });
 const rejected = assert.rejects(result, { name: 'AbortError' }); await entered.promise; events.emit('SIGINT'); finish.resolve(); await rejected;
 assert.equal(acquired, 0); assert.equal(closed, 1);
 for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.equal(events.listenerCount(signal), 0);
});
test('screencast cleanup stops, unsubscribes and drains every write even after stop/write failures', async () => {
 const { withScreencast, createCaptureWrites } = await import('./refonte/campaign-scope.mjs');
 const cdp = new EventEmitter(), writes = createCaptureWrites(), writing = deferred(), started = deferred();
 let settled = false; const events = [], operation = Error('navigation failed');
 cdp.send = async method => { events.push(method); if (method === 'Page.stopScreencast') throw Error('stop failed'); };
 const frame = () => { writes.add(Promise.reject(Error('disk failed'))); writes.add(writing.promise); };
 const pending = withScreencast(cdp, frame, () => writes.flush(), async () => { cdp.emit('Page.screencastFrame'); started.resolve(); throw operation; }).finally(() => { settled = true; });
 const rejected = assert.rejects(pending, error => {
  assert.ok(error instanceof AggregateError); assert.equal(error.errors[0], operation); assert.equal(error.errors.length, 3); return true;
 });
 await started.promise; await new Promise(r => setImmediate(r));
 assert.equal(cdp.listenerCount('Page.screencastFrame'), 0); assert.equal(settled, false);
 writing.resolve(); await rejected; assert.deepEqual(events, ['Page.startScreencast', 'Page.stopScreencast']);
});
test('the actual C22 capture releases its listeners and accepted PNG writes on navigation failure', async () => {
 const { capture } = await import('./refonte/first-pixel-campaign.mjs');
 const { mkdtemp, rm, readFile } = await import('node:fs/promises');
 const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
 const directory = await mkdtemp(join(tmpdir(), 'flame-effect-pixel-'));
 const page = new EventEmitter(), cdp = new EventEmitter(), navigation = Error('navigation failed'); const methods = [];
 page.goto = async () => { throw navigation; };
 cdp.send = async method => { methods.push(method); if (method === 'Page.startScreencast') cdp.emit('Page.screencastFrame', { data: Buffer.from('PNG fixture').toString('base64'), metadata: {}, sessionId: 1 }); };
 try {
  await assert.rejects(capture(page, cdp, 'http://localhost/?preset=bougie', directory, 'cold'), error => error === navigation);
  assert.equal((await readFile(join(directory, 'frames/00000.png'))).toString(), 'PNG fixture');
  assert.equal(page.listenerCount('pageerror'), 0); assert.equal(page.listenerCount('console'), 0); assert.equal(cdp.listenerCount('Page.screencastFrame'), 0);
  assert.deepEqual(methods, ['Page.startScreencast', 'Page.screencastFrameAck', 'Page.stopScreencast']);
 } finally { await rm(directory, { recursive: true, force: true }); }
});
test('C22 offline CLI still writes its summary and rejects an incomplete matrix without browser acquisition', async () => {
 const { mkdtemp, rm, readFile, writeFile } = await import('node:fs/promises');
 const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
 const { spawnSync } = await import('node:child_process');
 const directory = await mkdtemp(join(tmpdir(), 'flame-effect-offline-'));
 try {
  await writeFile(join(directory, 'campaign.json'), JSON.stringify({ presets: ['bougie'], surfaces: ['studio'], rounds: 1, runs: [] }));
  const result = spawnSync(process.execPath, ['scripts/refonte/first-pixel-campaign.mjs', '--analyze-only', '--out', directory], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /Campagne invalidée.*2 mesure\(s\) absente/); assert.doesNotMatch(result.stderr, /ReferenceError/);
  assert.match(await readFile(join(directory, 'summary.md'), 'utf8'), /bougie.*studio.*cold.*0\/0/);
 } finally { await rm(directory, { recursive: true, force: true }); }
});
