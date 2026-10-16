import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import * as THREE from 'three/webgpu';
import {generateFlameDetailNoise,FLAME_DETAIL_NOISE_SIZE,sanitizeFlameDetail} from '../src/volume/flameDetailModel.ts';
import {createFlameDetailNoiseTexture} from '../src/volume/flameDetailNoise.ts';
import {sanitizeVolumeControls} from '../src/scene/sceneDocument.ts';
import {createLookSnapshot,parseLookSnapshot} from '../src/diagnostics/lookSnapshot.ts';
import {validateLookSnapshot} from '../src/diagnostics/lookImageComparison.ts';
const source=await readFile(new URL('../src/components/volumeControlConfig.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace("'../volume/domain'",JSON.stringify(new URL('../src/volume/domain.ts',import.meta.url).href)));
const {DEFAULT_VOLUME_CONTROLS}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const data=generateFlameDetailNoise(),n=FLAME_DETAIL_NOISE_SIZE;
assert.equal(data.byteLength,32768);assert.deepEqual(generateFlameDetailNoise(),data);assert.notDeepEqual(generateFlameDetailNoise(42),data);
const mean=data.reduce((a,b)=>a+b,0)/data.length;
assert(Math.abs(mean-127.5)<1);assert(Math.min(...data)<64);assert(Math.max(...data)>191);
let maxNeighbour=0,interiorMax=0;
for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const value=data[(z*n+y)*n+x];
  for(const [xx,yy,zz] of [[(x+1)%n,y,z],[x,(y+1)%n,z],[x,y,(z+1)%n]]){
    const d=Math.abs(value-data[(zz*n+yy)*n+xx]);maxNeighbour=Math.max(maxNeighbour,d);
    if(xx>x||yy>y||zz>z)interiorMax=Math.max(interiorMax,d);
  }
}
assert(maxNeighbour<=32,'smooth periodic field must not introduce a discontinuous seam');
assert(maxNeighbour<=interiorMax+1);
const texture=createFlameDetailNoiseTexture();
assert.deepEqual([texture.image.width,texture.image.height,texture.image.depth],[32,32,32]);
assert.equal(texture.format,THREE.RedFormat);assert.equal(texture.type,THREE.UnsignedByteType);
assert.equal(texture.minFilter,THREE.LinearFilter);assert.equal(texture.magFilter,THREE.LinearFilter);
assert.equal(texture.wrapS,THREE.RepeatWrapping);assert.equal(texture.wrapT,THREE.RepeatWrapping);assert.equal(texture.wrapR,THREE.RepeatWrapping);
assert.equal(texture.generateMipmaps,false);assert.equal(texture.colorSpace,THREE.NoColorSpace);
let disposed=0;texture.addEventListener('dispose',()=>disposed++);texture.dispose();assert.equal(disposed,1);
for(const v of [undefined,null,true,'1',NaN,Infinity,-Infinity]){
  assert.equal(sanitizeFlameDetail(v),0);assert.equal(sanitizeVolumeControls({flameDetail:v},{...DEFAULT_VOLUME_CONTROLS,flameDetail:.8}).flameDetail,0);
}
assert.equal(sanitizeFlameDetail(-2),0);assert.equal(sanitizeFlameDetail(2),1);assert.equal(sanitizeFlameDetail(.35),.35);
const old=createLookSnapshot({controls:DEFAULT_VOLUME_CONTROLS,label:'old'});delete old.fingerprint.values.flameDetail;
assert.equal(parseLookSnapshot(old).fingerprint.values.flameDetail,0);assert.equal(validateLookSnapshot(old).fingerprint.values.flameDetail,0);
const bad=structuredClone(old);bad.fingerprint.values.flameDetail=true;assert.equal(validateLookSnapshot(bad).ok,false);
console.log(JSON.stringify({method:'flame-detail-cpu-v1',bytes:data.byteLength,mean,min:Math.min(...data),max:Math.max(...data),maxNeighbour,sha256:createHash('sha256').update(data).digest('hex'),claim:'CPU generation, texture metadata/dispose and migration only; native shader and look separate',result:'PASS'}));
