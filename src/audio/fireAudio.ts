/** Procedural accompaniment of CPU envelopes. No simulation readback or acoustic model. */
import {flamethrowerStrength,type FlamethrowerGesture} from '../interactions/flamethrowerGesture.ts';

export interface FireAudioActivity { fire:number; jet:number }
export interface FireAudioPreferences { muted:boolean; volume:number }
export type FireAudioStatus='locked'|'running'|'muted'|'unavailable';
export const FIRE_AUDIO_KEY='flame-lab:fire-audio:v1';
const unit=(x:number)=>Number.isFinite(x)?Math.min(1,Math.max(0,x)):0;
export function loadFireAudioPreferences(storage:Pick<Storage,'getItem'>|undefined):FireAudioPreferences {
 try{const p=JSON.parse(storage?.getItem(FIRE_AUDIO_KEY)??'null');
  if(p&&typeof p.muted==='boolean'&&typeof p.volume==='number'&&Number.isFinite(p.volume)&&p.volume>=0&&p.volume<=1)return {muted:p.muted,volume:p.volume};
 }catch{/* Private storage or malformed preference: retain the product defaults. */}
 return {muted:false,volume:.3};
}
export function saveFireAudioPreferences(storage:Pick<Storage,'setItem'>|undefined,p:FireAudioPreferences):void {
 try{storage?.setItem(FIRE_AUDIO_KEY,JSON.stringify(p));}catch{/* Session controls still work. */}
}
export function fireAudioSuppressed(search:string):boolean {
 return [...new URLSearchParams(search).keys()].some(key=>/campaign|campagne|baseline|autorun/i.test(key));
}
interface AudioEnvelopeHost {
 controlsSnapshot:{emissionEnabled:boolean;paused:boolean;fireIntensity:number}; simulationTime:number;
 emitters:ReadonlyMap<string,{envelope:number;uEnvelope?:{value:number};settings:{temperature:number;woodVfxSource?:unknown}}>;
 flamethrowerGesture:FlamethrowerGesture|null;
}
export function readFireAudioActivity(host:AudioEnvelopeHost):FireAudioActivity {
 if(host.controlsSnapshot.paused)return {fire:0,jet:0};
 let fire=0;
 if(host.controlsSnapshot.emissionEnabled&&host.controlsSnapshot.fireIntensity>0)for(const r of host.emitters.values()){
  // Cold smoke and inactive material stocks remain quiet. This estimates activity,
  // including floor-source envelopes, rather than inspecting the fuel/heat texture.
  if(Number.isFinite(r.settings.temperature)&&r.settings.temperature>0)fire+=unit(r.settings.woodVfxSource?r.uEnvelope?.value??0:r.envelope);
 }
 return {fire:Math.min(8,fire),jet:host.flamethrowerGesture?unit(flamethrowerStrength(host.flamethrowerGesture,host.simulationTime)):0};
}

/** Independent octave sample-and-hold rows approximate pink noise; original synthesis. */
export function fireNoise(length:number,pink:boolean,seed=0x46495245):Float32Array<ArrayBuffer> {
 const data=new Float32Array(length),rows=new Float32Array(10);let state=seed>>>0,mean=0;
 const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296*2-1;};
 for(let i=0;i<length;i++){
  let sample=random();if(pink){for(let row=0;row<rows.length;row++){if(i%(2**row)===0)rows[row]=random();sample+=rows[row];}sample/=Math.sqrt(11);}
  data[i]=sample;mean+=sample;
 }
 mean/=Math.max(1,length);let peak=0;for(let i=0;i<length;i++){data[i]-=mean;peak=Math.max(peak,Math.abs(data[i]));}
 for(let i=0;i<length;i++)data[i]/=Math.max(1,peak);return data;
}

/** One lazily created context, two loop sources, at most eight short crackles. */
export class FireAudioPlayer {
 private context:AudioContext|null=null;
 private nodes:AudioNode[]=[];
 private loops:AudioBufferSourceNode[]=[];
 private pops=new Map<AudioBufferSourceNode,BiquadFilterNode>();
 private rumble:GainNode|null=null;private breath:GainNode|null=null;private master:GainNode|null=null;
 private crackle:AudioBuffer|null=null;private nextCrackle=0;private disposed=false;
 private preferences:FireAudioPreferences={muted:false,volume:.3};
 private allowed=false;private unlocked=false;private status:FireAudioStatus='locked';
 private readonly onStatus:(status:FireAudioStatus)=>void;
 private readonly factory:()=>AudioContext;
 private readonly random:()=>number;
 constructor(onStatus:(status:FireAudioStatus)=>void=()=>{},factory:()=>AudioContext=()=>new AudioContext({latencyHint:'interactive'}),random:()=>number=Math.random){this.onStatus=onStatus;this.factory=factory;this.random=random;}
 private report(status:FireAudioStatus){if(status!==this.status){this.status=status;this.onStatus(status);}}
 setPreferences(p:FireAudioPreferences):void {
  this.preferences={muted:p.muted,volume:unit(p.volume)};
  if(p.muted){this.silence();this.report('muted');}
  else if(this.status!=='unavailable'&&(!this.context||this.context.state!=='running'))this.report('locked');
 }
 setAllowed(allowed:boolean):void {
  const resume=allowed&&!this.allowed&&this.unlocked&&this.context&&!this.preferences.muted;
  this.allowed=allowed;if(!allowed)this.silence();else if(resume)void this.activate();
 }
 private silence():void {
  if(!this.context)return;this.master?.gain.cancelScheduledValues(this.context.currentTime);this.master?.gain.setValueAtTime(0,this.context.currentTime);
  for(const pop of this.pops.keys()){pop.stop();this.releasePop(pop);}this.nextCrackle=0;
  if(this.context.state==='running')void this.context.suspend().catch(()=>{});
 }
 async activate():Promise<void>{
  if(this.disposed||!this.allowed||this.preferences.muted)return;
  try{
   if(!this.context)this.createGraph(this.factory());
   const context=this.context!;await context.resume();
   if(this.disposed||!this.allowed||this.preferences.muted){this.silence();return;}
   if(context.state==='running')this.unlocked=true;
   this.report(context.state==='running'?'running':'locked');
  }catch{if(!this.disposed){this.report('unavailable');this.disposeGraph();}}
 }
 private createGraph(ctx:AudioContext):void {
  this.context=ctx;const master=ctx.createGain(),low=ctx.createBiquadFilter(),high=ctx.createBiquadFilter(),air=ctx.createBiquadFilter();
  this.master=master;master.gain.value=0;master.connect(ctx.destination);
  low.type='lowpass';low.frequency.value=550;high.type='highpass';high.frequency.value=45;air.type='bandpass';air.frequency.value=1600;air.Q.value=.65;
  this.rumble=ctx.createGain();this.rumble.gain.value=0;this.breath=ctx.createGain();this.breath.gain.value=0;
  const pink=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),white=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
  pink.copyToChannel(fireNoise(pink.length,true),0);white.copyToChannel(fireNoise(white.length,false,71),0);
  const rumble=ctx.createBufferSource(),breath=ctx.createBufferSource();rumble.buffer=pink;breath.buffer=white;rumble.loop=breath.loop=true;
  rumble.connect(high).connect(low).connect(this.rumble).connect(master);breath.connect(air).connect(this.breath).connect(master);
  this.nodes=[rumble,breath,high,low,air,this.rumble,this.breath,master];this.loops=[rumble,breath];rumble.start();breath.start();
  this.crackle=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.06),ctx.sampleRate);const samples=fireNoise(this.crackle.length,false,14);
  for(let i=0;i<samples.length;i++)samples[i]*=Math.exp(-i/(ctx.sampleRate*.008))*Math.min(1,i/(ctx.sampleRate*.0005));this.crackle.copyToChannel(samples,0);
 }
 update(activity:FireAudioActivity):void {
  const ctx=this.context;if(!ctx||ctx.state!=='running'||this.disposed||!this.allowed||this.preferences.muted)return;
  const fire=Number.isFinite(activity.fire)?Math.min(8,Math.max(0,activity.fire)):0,jet=unit(activity.jet),time=ctx.currentTime;
  this.master!.gain.setTargetAtTime(this.preferences.volume*.5,time,.03);
  this.rumble!.gain.setTargetAtTime(.35*Math.sqrt(fire/8),time,.08);this.breath!.gain.setTargetAtTime(.35*jet,time,.05);
  if(fire===0){this.nextCrackle=0;return;}
  if(!this.nextCrackle||this.nextCrackle<time-.15)this.nextCrackle=time-Math.log(Math.max(.000001,this.random()))/(fire*2.5);
  let scheduled=0;while(this.nextCrackle<time+.12&&scheduled++<4){
   if(this.pops.size<8){const pop=ctx.createBufferSource(),filter=ctx.createBiquadFilter();pop.buffer=this.crackle;pop.playbackRate.value=.75+this.random()*.8;filter.type='bandpass';filter.frequency.value=900+this.random()*2800;filter.Q.value=.8;
    pop.connect(filter).connect(this.master!);this.pops.set(pop,filter);pop.onended=()=>this.releasePop(pop);pop.start(Math.max(time,this.nextCrackle));
   }
   this.nextCrackle-=Math.log(Math.max(.000001,this.random()))/(fire*2.5);
  }
 }
 private releasePop(pop:AudioBufferSourceNode):void {pop.onended=null;pop.disconnect();this.pops.get(pop)?.disconnect();this.pops.delete(pop);}
 private disposeGraph():void {
  for(const pop of this.pops.keys()){pop.stop();this.releasePop(pop);}
  for(const source of this.loops)source.stop();for(const node of this.nodes)node.disconnect();
  const ctx=this.context;this.context=null;this.nodes=[];this.loops=[];this.master=this.rumble=this.breath=null;this.crackle=null;
  if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});
 }
 dispose():void {if(this.disposed)return;this.disposed=true;this.disposeGraph();}
}
