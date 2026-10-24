import {injectNonce} from './nonce.mjs';

/** Instrument the native WebGPU boundary for BOTH engines, before any imports.
 * Hashes are calculated only after first-frame completion. No frame readbacks.
 * Spans are inclusive and may overlap: first-submit-to-completion is NOT added
 * to synchronous pipeline calls that occur inside the same interval.
 */
export function instrument(nonce) {
  const events=[], shaders=[], pipelines=[], resources=new WeakMap();
  const started=performance.now();let active=true, id=0, firstSubmit, lastSubmit, ended;
  const stamp=(kind,start,end,details={})=>events.push({kind,start:start-started,end:end-started,...details});
  const identify=(value,kind)=>{resources.set(value,`${kind}:${id++}`);return value;};
  const plain=value=>{
    if(value===null||typeof value!=='object')return value;
    if(resources.has(value))return resources.get(value);
    if(Array.isArray(value))return value.map(plain);
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,plain(value[k])]));
  };
  const requestAdapter=navigator.gpu.requestAdapter.bind(navigator.gpu);
  navigator.gpu.requestAdapter=async(...args)=>{
    const start=performance.now(),adapter=await requestAdapter(...args);stamp('adapter',start,performance.now());
    if(!adapter)throw new Error('No WebGPU adapter');
    const requestDevice=adapter.requestDevice.bind(adapter);
    adapter.requestDevice=async(...args)=>{
      const start=performance.now(),device=await requestDevice(...args);stamp('device',start,performance.now());
      device.addEventListener('uncapturederror',e=>window.__S1_ERRORS__.push(String(e.error)));
      const module=device.createShaderModule.bind(device);
      device.createShaderModule=desc=>{
        const start=performance.now();const injected=nonce===null?{code:desc.code,stages:[]}:injectNonce(desc.code,nonce);
        const transformed=performance.now();const shader=module({...desc,code:injected.code});
        if(active)stamp('shader',start,performance.now(),{transformMs:transformed-start});
        resources.set(shader,`shader:${shaders.length}`);
        shaders.push({original:desc.code,code:injected.code,stages:injected.stages,label:desc.label??''});return shader;
      };
      for(const method of ['createComputePipeline','createRenderPipeline','createComputePipelineAsync','createRenderPipelineAsync']){
        const original=device[method].bind(device);
        device[method]=desc=>{
          const start=performance.now(),descriptor=plain(desc),result=original(desc);
          if(method.endsWith('Async'))return result.then(value=>{if(active)stamp('pipelineAsync',start,performance.now(),{method});pipelines.push({method,descriptor});return identify(value,'pipeline');});
          if(active)stamp('pipelineSync',start,performance.now(),{method});pipelines.push({method,descriptor});return identify(result,'pipeline');
        };
      }
      for(const method of ['createTexture','createBuffer','createSampler','createBindGroupLayout','createPipelineLayout']){
        const original=device[method].bind(device);
        device[method]=desc=>{const start=active?performance.now():0,result=original(desc);if(active)stamp(method==='createTexture'?'textures':'resources',start,performance.now(),{method});return identify(result,method);};
      }
      for(const method of ['writeTexture','writeBuffer','submit']){
        const original=device.queue[method].bind(device.queue);
        device.queue[method]=(...args)=>{
          if(!active)return original(...args);
          const start=performance.now();if(method==='submit'){firstSubmit??=start;lastSubmit=start;}
          const result=original(...args);stamp(method==='submit'?'submit':'uploads',start,performance.now(),{method});return result;
        };
      }
      return device;
    };
    return adapter;
  };
  return {
    mark(kind,start,end=performance.now()){stamp(kind,start,end);},
    complete(){ended=performance.now();active=false;navigator.gpu.requestAdapter=requestAdapter;},
    async snapshot(){
      if(active)throw new Error('Snapshot before startup completion');
      const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
      const hashed=await Promise.all(shaders.map(async s=>({...s,originalHash:await hash(s.original),hash:await hash(s.code)})));
      const normalized=pipelines.map(p=>JSON.stringify(p).replace(/shader:(\d+)/g,(_,i)=>hashed[Number(i)].hash));
      const sums={};for(const e of events)sums[e.kind]=(sums[e.kind]??0)+e.end-e.start;
      return {nonce,elapsedMs:ended-started,events,sums,shaderTransformMs:events.reduce((s,e)=>s+(e.transformMs??0),0),firstSubmitToCompleteMs:ended-firstSubmit,lastSubmitToCompleteMs:ended-lastSubmit,shaders:hashed,pipelines,shaderSetHash:await hash(hashed.map(s=>s.hash).join('\n')),pipelineSetHash:await hash(normalized.join('\n'))};
    },
  };
}
