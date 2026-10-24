import assert from 'node:assert/strict';
import test from 'node:test';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Cause from 'effect/Cause';
import * as runtime from '../src/core/persistence/sceneEffects.ts';
import { createScenePersistence } from '../src/core/persistence/client.ts';
import { AUTOSAVE_KEY } from '../src/core/persistence/autosave.ts';
import { createSceneDocument, serializeSceneDocument, SceneDocumentError } from '../src/core/persistence/sceneDocument.ts';
import { createShareUrl, readSceneFromUrl } from '../src/core/persistence/share.ts';
import { PRESETS } from '../src/core/presets.ts';
import { GRID_TIERS } from '../src/core/sim/gridSpec.ts';
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a;reject=b; }); return { promise,resolve,reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function memoryStorage() {
  const entries = new Map(), calls = [];
  return { entries, calls,
    getItem(key) { calls.push(['get',key]); return entries.get(key) ?? null; },
    setItem(key,json) { calls.push(['set',key,json]); entries.set(key,json); },
    removeItem(key) { calls.push(['remove',key]); entries.delete(key); },
  };
}
const prepared = async () => { const client=createScenePersistence(async()=>runtime);assert.equal(await client.prepare(),true);return client; };

test('Effect v1 persistence preserves every recipe/tier, canonical JSON, vector copies and HTTP/deep-link bytes', async () => {
  const client=await prepared(),storage=memoryStorage();
  for(const preset of PRESETS) for(const tier of GRID_TIERS) {
    const scene=createSceneDocument(preset.id,tier);scene.flow.wind=[1,2,3];scene.render.temporalBlend=.8;
    assert.equal(Effect.runSync(runtime.serializeSceneEffect(scene)),serializeSceneDocument(scene));
    assert.deepEqual(Effect.runSync(runtime.parseSceneEffect(serializeSceneDocument(scene))),scene);
    assert.equal(client.save(scene,storage).ok,true);
    assert.equal(storage.entries.get(AUTOSAVE_KEY),serializeSceneDocument(scene));
    const restored=client.load(storage).value;assert.deepEqual(restored,scene);restored.flow.wind[0]=10;assert.equal(client.load(storage).value.flow.wind[0],1);
    for(const base of ['https://example.test/next.html?scene=piece&tier=S#old','flame-lab://app/index.html?preset=bois&tier=M']) {
      const expected=createShareUrl(scene,base);assert.equal(runtime.shareUrl(scene,base),expected);assert.deepEqual(client.readShared(expected),scene);
    }
  }
});
test('typed codec failures retain strict validation and precede the storage getter/mutation', async () => {
  const client=await prepared(),causeScene={...createSceneDocument(),tier:'invalid'};
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');let reads=0;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){reads++;throw Error('blocked');}});
  try {
    assert.match(client.save(causeScene).message,/tier/);assert.equal(reads,0);
    assert.match(client.save(createSceneDocument()).message,/quota dépassé/);assert.equal(reads,1);
    for(const [effect,stage] of [[runtime.validateSceneEffect(causeScene),'validate'],[runtime.parseSceneEffect('{'),'parse'],[runtime.shareUrlEffect(causeScene,'https://example.test'),'share']]) {
      const exit=Effect.runSyncExit(effect);assert.ok(Exit.isFailure(exit));const error=Cause.squash(exit.cause);
      assert.equal(error._tag,'ScenePersistenceError');assert.equal(error.stage,stage);assert.ok(error.cause instanceof SceneDocumentError);
    }
  } finally { if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage; }
});
test('storage service catches read/write/remove/getter failures and retains corrupt entries and other keys', async () => {
  const client=await prepared(),storage=memoryStorage();storage.entries.set(AUTOSAVE_KEY,'{corrupt');storage.entries.set('legacy','keep');
  assert.match(client.load(storage).message,/corrompu/);assert.equal(storage.entries.get(AUTOSAVE_KEY),'{corrupt');
  const blocked={getItem(){throw Error('read');},setItem(){throw Error('write');},removeItem(){throw Error('remove');}};
  assert.match(client.load(blocked).message,/Lecture.*indisponible/);assert.match(client.save(createSceneDocument(),blocked).message,/quota/);assert.match(client.clear(blocked).message,/Suppression.*indisponible/);
  assert.equal(client.clear(storage).ok,true);assert.equal(client.clear(storage).ok,true);assert.deepEqual([...storage.entries],[['legacy','keep']]);
});
test('slow/failed Effect import never delays saves, replays old writes, resurrects a deletion or caches documents', async () => {
  const loading=deferred(),client=createScenePersistence(()=>loading.promise),storage=memoryStorage();const first=createSceneDocument('bois','M'),second=createSceneDocument('torche','S');
  const preparing=client.prepare();assert.equal(client.save(first,storage).ok,true);assert.equal(client.save(second,storage).ok,true);assert.equal(client.load(storage).value.preset,'torche');assert.equal(client.clear(storage).ok,true);
  const before=storage.calls.length;loading.resolve(runtime);await preparing;assert.equal(storage.calls.length,before);assert.equal(client.load(storage).value,null);
  assert.equal(client.save(first,storage).ok,true);first.camera.position[0]=20;assert.notEqual(client.load(storage).value.camera.position[0],20);
  const refused=createScenePersistence(()=>{throw Error('offline');});assert.equal(await refused.prepare(),false);assert.equal(refused.save(second,storage).ok,true);assert.equal(refused.clear(storage).ok,true);
});
test('cold and warm sharing call the real clipboard port in the original stack, before loading/awaiting Effect', async () => {
  for(const warm of [false,true]) {
    const loading=deferred(),events=[],client=createScenePersistence(()=>{events.push('import');return loading.promise;});
    if(warm){loading.resolve(runtime);await client.prepare();events.length=0;}
    const scene=createSceneDocument('bougie','S'),copy=deferred();
    const result=client.share(scene,{baseUrl:'https://example.test/studio?x=1',clipboard:()=>({writeText(url){events.push('write');assert.deepEqual(readSceneFromUrl(url),scene);return copy.promise;}})});
    assert.deepEqual(events,['write']);await tick();loading.resolve(runtime);copy.resolve();assert.equal((await result).copied,true);
  }
});
test('clipboard rejection/getter refusal is observed immediately and remains a selectable URL without retry', async () => {
  for(const warm of [false,true]) for(const getterThrows of [false,true]) {
    let writes=0;const client=createScenePersistence(async()=>runtime);if(warm)await client.prepare();
    const result=await client.share(createSceneDocument(),{baseUrl:'flame-lab://app/index.html',clipboard:()=>{
      if(getterThrows)throw Error('getter refused');return {writeText(){writes++;return Promise.reject(Error('denied'));}};
    }});
    assert.equal(result.copied,false);assert.match(result.message,/Copie automatique indisponible/);assert.deepEqual(readSceneFromUrl(result.url),createSceneDocument());assert.equal(writes,getterThrows?0:1);
  }
});
test('cold import failure/hang cannot hold up completed clipboard feedback or dispatch a duplicate copy', async () => {
  for(const fail of [true,false]) {
    let writes=0;const client=createScenePersistence(()=>fail?Promise.reject(Error('offline')):new Promise(()=>{}));
    const result=await client.share(createSceneDocument(),{baseUrl:'https://example.test',clipboard:()=>({writeText(){writes++;return Promise.resolve();}})});
    assert.equal(result.copied,true);assert.equal(writes,1);
  }
});
test('sharing respects pre-abort, interrupts pending observation and ignores a late native copy result', async () => {
  const client=await prepared(),controller=new AbortController(),copy=deferred();let writes=0;
  const options={baseUrl:'https://example.test',signal:controller.signal,clipboard:()=>({writeText(){writes++;return copy.promise;}})};
  const pending=client.share(createSceneDocument(),options);const reason=new DOMException('unmounted','AbortError');controller.abort(reason);
  await assert.rejects(pending,error=>error===reason);assert.equal(writes,1);copy.reject(Error('late native refusal'));await tick();
  await assert.rejects(client.share(createSceneDocument(),options),error=>error===reason);assert.equal(writes,1);
});

async function shareBar(client,clipboard) {
  const {readFile}=await import('node:fs/promises');const {runInNewContext}=await import('node:vm');
  const {transformWithOxc}=await import('vite');const {parseAst}=await import('rolldown/parseAst');
  const {code}=await transformWithOxc(await readFile(new URL('../src/app/ActionBar.tsx',import.meta.url),'utf8'),'ActionBar.tsx');
  const ast=parseAst(code),node=ast.body.map(n=>n.declaration??n).find(n=>n.id?.name==='ActionBar');
  const updates=[],cleanup=[];
  const jsx=(type,props)=>({type,props});
  const context={AbortController,Error,Date,setTimeout,clearTimeout,Icon:()=>null,
    useRef:value=>({current:value}),useState:value=>{const changes=[];updates.push(changes);return[value,next=>changes.push(next)];},
    useEffect:effect=>{const release=effect();if(release)cleanup.push(release);},useDesktopCommands(){},
    scenePersistence:{share:(document,options)=>client.share(document,{...options,clipboard,baseUrl:'https://example.test/studio?kept=yes'})},
    window:{location:{protocol:'https:'}},
  };
  for(const item of ast.body.filter(n=>n.type==='ImportDeclaration'&&n.source.value.includes('jsx-runtime')))for(const spec of item.specifiers)context[spec.local.name]=jsx;
  const ActionBar=runInNewContext(`(${code.slice(node.start,node.end)})`,context);
  const tree=ActionBar({ready:true,canvasRef:{current:null},coreRef:{current:null},snapshotDocument:()=>createSceneDocument('bougie','S'),onReset:async()=>{},notice:'',paused:false,onTogglePause(){}});
  const find=node=>{
    if(!node||typeof node!=='object')return null;
    if(node.type==='button'&&[].concat(node.props.children).includes('Partager'))return node;
    for(const child of [].concat(node.props?.children??[])){const result=find(child);if(result)return result;}
  };
  const button=find(tree);assert.ok(button);
  return {click:()=>button.props.onClick(),updates,unmount:()=>cleanup.forEach(release=>release())};
}
const until=async predicate=>{for(let i=0;i<100&&!predicate();i++)await tick();assert.ok(predicate(),'share handler did not settle');};
test('real ActionBar share handler dispatches once and suppresses a pending native result after unmount', async()=>{
  const client=await prepared(),copy=deferred();let writes=0;
  const bar=await shareBar(client,()=>({writeText(){writes++;return copy.promise;}}));
  bar.click();bar.click();assert.equal(writes,1);bar.unmount();copy.resolve();await tick();await tick();
  assert.deepEqual(bar.updates,[[],[],[]]);
});
test('real ActionBar share handler exposes a selectable fallback and can copy again after refusal',async()=>{
  const client=await prepared(),copies=[deferred(),deferred()];let writes=0;
  const bar=await shareBar(client,()=>({writeText(){return copies[writes++].promise;}}));
  try {
    bar.click();copies[0].reject(Error('native refusal'));await until(()=>bar.updates[1].length===1);
    assert.equal(readSceneFromUrl(bar.updates[1][0]).preset,'bougie');assert.match(bar.updates[0][0],/Copie automatique indisponible/);
    bar.click();assert.equal(writes,2);copies[1].resolve();await until(()=>bar.updates[1].at(-1)==='');
    assert.equal(bar.updates[0].at(-1),'Lien de scène copié.');
  } finally {bar.unmount();}
});
