/** Display-only reconstruction. These artistic transfer functions do not feed
 * the solver and are not calibrated spectroscopy, soot or condensation. */
export const visualVertexWgsl = /* wgsl */ `
struct Varying { @builtin(position) position:vec4f, @location(0) uv:vec2f }
@vertex fn vs(@builtin(vertex_index) index:u32)->Varying {
  var vertices=array<vec2f,3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));
  let p=vertices[index]; var out:Varying;
  out.position=vec4f(p,0.0,1.0); out.uv=vec2f(p.x*0.5+0.5,0.5-p.y*0.5);
  return out;
}`;

export interface LiquidVisualFieldConfig {
  nx: number; ny: number; stride: number; solidField: number; cellVolume: number;
  thermalFields?: readonly number[];
}

export function liquidVisualFieldWgsl(c: LiquidVisualFieldConfig): string {
  if (c.thermalFields && c.thermalFields.length !== 8) throw new Error('Invalid visual thermal layout');
  const thermal = c.thermalFields?.map((field, i) =>
    `const T${i}:u32=${field * c.stride}u;`).join('\n') ?? '';
  const heat = c.thermalFields ? /* wgsl */ `
  let fuelGas=sampleField(T2,indices,weights); let oxygen=sampleField(T3,indices,weights);
  let products=sampleField(T4,indices,weights); let steam=sampleField(T5,indices,weights);
  let inert=sampleField(T6,indices,weights);
  let capacity=fuelGas*2000.0+oxygen*918.0+products*1500.0+steam*1860.0+inert*1040.0;
  let energy=sampleField(T7,indices,weights);
  // Interpolate conserved energy and capacities first, never temperature ratios.
  let temperature=293.15+energy/max(capacity,1e-12);
  let hot=smoothstep(600.0,1000.0,temperature);
  let luminousProducts=smoothstep(0.001,0.08,products/CELL);
  let reactionProxy=hot*smoothstep(0.00001,0.008,fuelGas/CELL)
    *smoothstep(0.015,0.12,oxygen/CELL);
  let power=pow(clamp((temperature-550.0)/1100.0,0.0,3.0),2.0);
  let warm=mix(vec3f(1.0,0.075,0.008),vec3f(1.0,0.40,0.055),smoothstep(800.0,1600.0,temperature));
  let thermalColor=mix(warm,vec3f(1.0,0.79,0.46),smoothstep(1600.0,2600.0,temperature));
  emission=gas*power*(thermalColor*hot*luminousProducts*4.0
    +vec3f(0.08,0.25,1.0)*reactionProxy*0.4);
  // Cool, steam-rich gas is a visual mist proxy. No soot is invented from CO2.
  let mist=smoothstep(0.003,0.15,steam/CELL)*(1.0-smoothstep(330.0,550.0,temperature))*gas;
  let transmittance=exp(-mist*0.8);
  background=background*transmittance+vec3f(0.14,0.16,0.18)*(1.0-transmittance);
  ` : '';
  return /* wgsl */ `${visualVertexWgsl}
const NX:u32=${c.nx}u; const NY:u32=${c.ny}u;
const FUEL:u32=${c.stride}u; const SOLID:u32=${c.solidField * c.stride}u;
const CELL:f32=${c.cellVolume};
${thermal}
@group(0) @binding(0) var<storage,read> slab:array<f32>;
@group(0) @binding(1) var<storage,read> displayCounters:array<u32>;
fn indexAt(p:vec2i)->u32 {let q=clamp(p,vec2i(0),vec2i(i32(NX)-1,i32(NY)-1));return u32(q.y)*NX+u32(q.x);}
fn sampleField(offset:u32,indices:vec4u,weights:vec4f)->f32 {
  return dot(vec4f(slab[offset+indices.x],slab[offset+indices.y],slab[offset+indices.z],slab[offset+indices.w]),weights);
}
struct Display { @location(0) base:vec4f, @location(1) glow:vec4f }
@fragment fn fs(in:Varying)->Display {
  let world=vec2f(in.uv.x,1.0-in.uv.y)*vec2f(f32(NX),f32(NY));
  let nearest=indexAt(vec2i(floor(world)));
  var out:Display;
  if(slab[SOLID+nearest]>0.5){
    let edge=fract(world);
    let bevel=smoothstep(0.02,0.18,min(min(edge.x,1.0-edge.x),min(edge.y,1.0-edge.y)));
    out.base=vec4f(mix(vec3f(0.055,0.064,0.074),vec3f(0.080,0.090,0.104),bevel),1.0);
    out.glow=vec4f(0.0);return out;
  }
  let p=world-vec2f(0.5);let b=vec2i(floor(p));let t=fract(p);
  let indices=vec4u(indexAt(b),indexAt(b+vec2i(1,0)),indexAt(b+vec2i(0,1)),indexAt(b+vec2i(1,1)));
  var weights=vec4f((1.0-t.x)*(1.0-t.y),t.x*(1.0-t.y),(1.0-t.x)*t.y,t.x*t.y);
  // Avoid interpolating gas/liquid through an occupied neighbour.
  weights*=vec4f(1.0)-vec4f(slab[SOLID+indices.x],slab[SOLID+indices.y],slab[SOLID+indices.z],slab[SOLID+indices.w]);
  weights/=max(dot(weights,vec4f(1.0)),1e-8);
  let water=clamp(sampleField(0u,indices,weights),0.0,1.0);
  let fuel=clamp(sampleField(FUEL,indices,weights),0.0,1.0);
  let gas=clamp(1.0-water-fuel,0.0,1.0);
  var background=vec3f(0.003,0.005,0.008);
  var emission=vec3f(0.0);
${heat}
  let liquid=water+fuel;
  let fuelShare=fuel/max(liquid,1e-8);
  let tint=mix(vec3f(0.018,0.14,0.25),vec3f(0.28,0.095,0.013),fuelShare);
  let opacity=1.0-exp(-liquid*8.0);
  let edgeLight=opacity*(1.0-opacity)*0.18;
  background=mix(background,tint,opacity)+edgeLight*vec3f(0.4,0.7,0.9);
  out.base=vec4f(background+emission,0.0);
  out.glow=vec4f(emission,0.0);
  return out;
}`;
}

export const liquidBlurWgsl = /* wgsl */ `${visualVertexWgsl}
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var linearSampler:sampler;
fn blur(uv:vec2f,direction:vec2f)->vec4f {
  let delta=direction*2.0/vec2f(textureDimensions(source));
  var color=textureSampleLevel(source,linearSampler,uv,0.0)*0.227027;
  let weights=array<f32,4>(0.1945946,0.1216216,0.054054,0.016216);
  for(var i=0u;i<4u;i++){
    let offset=delta*f32(i+1u);
    color+=(textureSampleLevel(source,linearSampler,uv+offset,0.0)
      +textureSampleLevel(source,linearSampler,uv-offset,0.0))*weights[i];
  }
  return color;
}
@fragment fn horizontal(in:Varying)->@location(0) vec4f{return blur(in.uv,vec2f(1.0,0.0));}
@fragment fn vertical(in:Varying)->@location(0) vec4f{return blur(in.uv,vec2f(0.0,1.0));}
`;

export function liquidCompositeWgsl(flagIndex:number):string { return /* wgsl */ `${visualVertexWgsl}
@group(0) @binding(0) var base:texture_2d<f32>;
@group(0) @binding(1) var glow:texture_2d<f32>;
@group(0) @binding(2) var linearSampler:sampler;
@group(0) @binding(3) var<storage,read> displayCounters:array<u32>;
@fragment fn fs(in:Varying)->@location(0) vec4f {
  let scene=textureSampleLevel(base,linearSampler,in.uv,0.0);
  let halo=textureSampleLevel(glow,linearSampler,in.uv,0.0).rgb;
  let hdr=max(vec3f(0.0),scene.rgb+halo*0.20*(1.0-scene.a));
  let mapped=vec3f(1.0)-exp(-hdr*1.1);
  var color=pow(mapped,vec3f(1.0/2.2));
  if(displayCounters[${flagIndex}u]!=0u && (in.uv.x<0.013 || in.uv.x>0.987 || in.uv.y<0.013 || in.uv.y>0.987)){
    color=vec3f(0.95,0.08,0.08);
  }
  return vec4f(color,1.0);
}`; }
