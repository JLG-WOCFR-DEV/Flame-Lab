import {Fn,float,instanceIndex,ivec3,texture3D,textureStore,vec3,vec4} from 'three/tsl';
const check=(v,m)=>{if(!v)throw new Error(m);};
export async function scalarFilterPrecision(c){
 const e=c.engine,records=[],center=Math.floor(c.grid[0]/4);
 c.seed(e.dyeA,(x)=>{const v=.75*Math.exp(-.5*((x-center)/2)**2);return [v,v,0,0];});
 const input=Array.from((await c.read(e.dyeA)).slice(0,c.grid[0]*4));
 for(const fraction of [.25,.5,.75]){
  const pass=Fn(()=>{
   const i=float(instanceIndex),coord=e.getVoxelCoord(instanceIndex),uvw=vec3(i.add(.5+fraction).div(c.grid[0]),.5/c.grid[1],.5/c.grid[2]);
   const filtered=texture3D(e.dyeA).sample(uvw).level(0).r;
   const left=texture3D(e.dyeA).load(ivec3(i,0,0)).level(0).r,right=texture3D(e.dyeA).load(ivec3(i.add(1).min(c.grid[0]-1),0,0)).level(0).r;
   const manual=left.mul(1-fraction).add(right.mul(fraction));
   textureStore(e.flameA,coord,vec4(filtered,0,0,0)).toWriteOnly();
   textureStore(e.flameB,coord,vec4(manual,0,0,0)).toWriteOnly();
   textureStore(e.dyeB,coord,vec4(filtered,manual,0,0)).toWriteOnly();
  })().compute(c.grid[0]).setName('validation/half-filter-return-and-storage-precision');
  try{await c.compute(pass);const filtered=await c.read(e.flameA),manual=await c.read(e.flameB),stored=await c.read(e.dyeB);records.push({fraction,filtered:Array.from(filtered.slice(0,c.grid[0])),manual:Array.from(manual.slice(0,c.grid[0])),stored:Array.from(stored.slice(0,c.grid[0]*4))});}finally{pass.dispose();}
 }
 check(c.errors.length===0,c.errors.join(';'));return {method:'rgba16f-hardware-filter-vs-f32-manual-and-half-store-v1',grid:c.grid,input,records,errors:[...c.errors]};
}
