import assert from 'node:assert/strict';
import {motionFieldMetrics,densePressureResidual} from './lib/volume-motion-metrics.mjs';
const grid=[8,6,10],size=[16,6,40],n=grid.reduce((a,b)=>a*b,1),h=size.map((v,k)=>v/grid[k]);
function field(fn){const a=new Float64Array(n*4);for(let i=0;i<n;i++){const xyz=[i%grid[0],Math.floor(i/grid[0])%grid[1],Math.floor(i/(grid[0]*grid[1]))].map((v,k)=>(v+.5)*h[k]-size[k]/2);a.set([...fn(...xyz),0],i*4)}return a}
const dye=field(()=>[2,3,0]);const constant=motionFieldMetrics(field(()=>[3,4,0]),dye,grid,size);
assert.equal(constant.maxSpeed,5);assert(Math.abs(constant.kineticProxy-12.5*size.reduce((a,b)=>a*b,1))<1e-8);assert.equal(constant.enstrophyProxy,0);assert.equal(constant.divergenceRms,0);assert.equal(constant.velocityLaplacianSquared,0);
const rotation=motionFieldMetrics(field((x,y)=>[-2*y,2*x,0]),dye,grid,size);assert.equal(rotation.divergenceRms,0);assert.equal(rotation.velocityLaplacianSquared,0);assert.equal(rotation.enstrophyProxy,8*rotation.interiorSamples*h.reduce((a,b)=>a*b,1));
const expanding=motionFieldMetrics(field((x,y,z)=>[x,-2*y,4*z]),dye,grid,size);assert.equal(expanding.divergenceRms,3);assert.equal(expanding.enstrophyProxy,0);
const nan=field(()=>[0,0,0]);nan[4]=NaN;assert.equal(motionFieldMetrics(nan,dye,grid,size).invalid,1);
assert.throws(()=>motionFieldMetrics([],[],[256,256,256],[1,1,1]),/budget/);assert.throws(()=>motionFieldMetrics([],dye,grid,size),/fields/);
const p=new Float64Array(n),rhs=new Float64Array(n);assert.equal(densePressureResidual(p,rhs,grid,size).rms,0);p.fill(11);assert.equal(densePressureResidual(p,rhs,grid,size).rms,0);assert.equal(densePressureResidual(p,rhs,grid,size).pressureGaugeFreeRms,0);
rhs.fill(3);assert.equal(densePressureResidual(p,rhs,grid,size).rms,3);assert.equal(densePressureResidual(p,rhs,grid,size).rhsMean,3);
assert.throws(()=>motionFieldMetrics(field(()=>[0,0,0]),dye,grid,size,{roiMargin:NaN}),/fields/);
console.log('[volume-motion-metrics] PASS: anisotropic constant/rotation/divergent manufactured fields, gauge-free dense operator, invalid data and cost bound; CPU only.');
