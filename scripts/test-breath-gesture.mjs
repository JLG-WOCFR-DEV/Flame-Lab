import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {DEFAULT_VOLUME_INTERACTION_SETTINGS} from '../src/interactions/interactionStroke.ts';
import {DEFAULT_BREATH_SETTINGS,breathRequestForDrag,parseBreathRequest,createBreathForce} from '../src/interactions/breathGesture.ts';
import {DIRECTED_FLOW_PULSE,transientFlowForceTimeGain} from '../src/volume/transientFlowForce.ts';
import {createAuthoredFlowForce,flowForceTimeGain,parseAuthoredFlowForces} from '../src/volume/authoredFlowForces.ts';
import {createFlowForceUniforms,queueTransientFlowForce,setAuthoredFlowForces,syncAuthoredFlowForces} from '../src/volume/engine/volumeFlowForceOps.ts';
import {volumeBreathOps} from '../src/volume/engine/volumeBreathOps.ts';
assert.equal(DEFAULT_VOLUME_INTERACTION_SETTINGS.radius,.45);assert.equal(DEFAULT_BREATH_SETTINGS.radius,1.4);
const request=breathRequestForDrag([0,2,0],[1,3,0],120,DEFAULT_BREATH_SETTINGS);assert(request);for(let i=0;i<3;i++)assert(Math.abs(request.direction[i]-[Math.SQRT1_2,Math.SQRT1_2,0][i])<1e-15);
assert.equal(breathRequestForDrag([0,2,0],[1,3,0],5,DEFAULT_BREATH_SETTINGS),null);assert.equal(breathRequestForDrag([0,2,0],[0,2,0],120,DEFAULT_BREATH_SETTINGS),null);
assert.equal(breathRequestForDrag([0,2,0],[NaN,2,0],120,DEFAULT_BREATH_SETTINGS),null);
const copy=parseBreathRequest(request);copy.point[0]=9;assert.equal(request.point[0],0);
for(const patch of[{method:'future'},{direction:[0,0,0]},{direction:[2,0,0]},{point:[Infinity,0,0]},{radius:0},{strength:21},{unversioned:true}])assert.equal(parseBreathRequest({...request,...patch}),null);
const force={...createBreathForce('breath-test',request,.1037),response:DIRECTED_FLOW_PULSE};
for(const dt of[1/60,1/120,1/240]){let sum=0;for(let i=1;i<500;i++)sum+=transientFlowForceTimeGain(force,i*dt,dt);assert(Math.abs(sum-1)<1e-12,'A directed pulse integrates to one impulse regardless of step partition');}
assert.equal(transientFlowForceTimeGain(force,.2,0),0);assert.equal(transientFlowForceTimeGain({...force,enabled:false},.2,1/120),0);assert.equal(transientFlowForceTimeGain(force,1,1/120),0);
const radial=createAuthoredFlowForce('impulse','radial');for(const end of[1/120,2/120,.2])assert.equal(transientFlowForceTimeGain(radial,end,1/120),flowForceTimeGain(radial,end,1/120));
assert.throws(()=>parseAuthoredFlowForces([force]),'Runtime response metadata cannot enter an authored document');
const host={};createFlowForceUniforms(host);
queueTransientFlowForce(host,createBreathForce('partial',request,.1037),DIRECTED_FLOW_PULSE);let integrated=0;
for(let i=1;i<100;i++){syncAuthoredFlowForces(host,i/120,1/120);if(host.uFlowForceActiveCount.value)integrated+=host.authoredFlowForceSlots[0].gain.value;}
assert(Math.abs(integrated-1)<1e-12,'The final partial interval must be applied before recycling the pulse');assert.equal(host.transientFlowForces.length,0);
const authors=Array.from({length:7},(_,i)=>({...createAuthoredFlowForce('wind','author-'+i),enabled:false}));setAuthoredFlowForces(host,authors);const protectedAuthors=structuredClone(host.authoredFlowForces);
assert(queueTransientFlowForce(host,createBreathForce('first',request,0),DIRECTED_FLOW_PULSE));syncAuthoredFlowForces(host,1/120,1/120);
assert.equal(host.authoredFlowForceSlots[7].kind.value,4);assert(Math.abs(host.authoredFlowForceSlots[7].gain.value-1/48)<1e-15);
assert(queueTransientFlowForce(host,createBreathForce('second',request,.1),DIRECTED_FLOW_PULSE));assert.deepEqual(host.transientFlowForces.map(f=>f.id),['second']);assert.deepEqual(host.authoredFlowForces,protectedAuthors);
setAuthoredFlowForces(host,[...authors,{...createAuthoredFlowForce('wind','author-7'),enabled:false}]);assert.equal(host.transientFlowForces.length,0);assert.equal(queueTransientFlowForce(host,createBreathForce('full',request,0),DIRECTED_FLOW_PULSE),false);assert.equal(host.authoredFlowForces.length,8);
assert.throws(()=>queueTransientFlowForce(host,radial,'future'));setAuthoredFlowForces(host,[]);
const camera=new THREE.PerspectiveCamera(45,1280/900,.1,500);camera.position.set(5,4,8);camera.lookAt(0,2,0);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
const record={id:'source',selectedPrimitiveIds:['p'],emissionWorldCenter:new THREE.Vector3(0,1,0),worldCenter:new THREE.Vector3(0,1,0),worldBounds:new THREE.Box3(new THREE.Vector3(-1,0,-1),new THREE.Vector3(1,2,1)),catalog:{name:'Source'}};
const warmups=[];Object.assign(host,volumeBreathOps,{camera,disposed:false,gpuDeviceLost:false,simulationTime:1,breathSerial:0,selectedEmitterId:'source',emitters:new Map([['source',record]]),
 canvas:{getBoundingClientRect:()=>({left:0,top:0,width:1280,height:900})},volumeCenter:new THREE.Vector3(0,6,0),domainMinimum:new THREE.Vector3(-6,0,-6),domainMaximum:new THREE.Vector3(6,12,6),
 interactionPickNormal:new THREE.Vector3(),interactionPickDirection:new THREE.Vector3(),interactionPickBoxPoint:new THREE.Vector3(),interactionPickPoint:new THREE.Vector3(),interactionPointerNdc:new THREE.Vector2(),interactionRaycaster:new THREE.Raycaster(),interactionPickPlane:new THREE.Plane(),
 updateEmitterSpatialMetadata(){},getInteractionSelectionPoint:()=>[0,2.1,0],advectVelocityForcePass:{name:'force'},advectVelocityForceDirectionalPass:{name:'directional-force'},renderer:{compute(passes,count){warmups.push({passes,count});}},device:{queue:{onSubmittedWorkDone:()=>Promise.resolve()}}});
const first=host.prepareBreathInteraction(),same=host.prepareBreathInteraction();assert.equal(first,same);assert.equal(await first,true);assert.equal(warmups.length,1);assert.equal(warmups[0].count,0);
const hit=host.pickBreathTarget(640,450);assert(hit);assert(Math.abs(hit.point[0])<1e-12&&Math.abs(hit.point[1]-2)<1e-12&&Math.abs(hit.point[2])<1e-12);assert.equal(hit.projectionNormal[1],0);
assert.equal(host.pickBreathTarget(-10000,450),null);assert(host.pickBreathTarget(-10000,450,hit.point),'An anchored release outside the viewport still determines the drag axis');
assert.equal(host.queueBreathImpulse(request),'queued');assert.equal(host.breathSerial,1);assert.equal(host.transientFlowForces[0].response,DIRECTED_FLOW_PULSE);assert.equal(host.transientFlowForces[0].duration,.4);assert.equal(host.transientFlowForces[0].kind,'impulse');
assert.equal(host.queueBreathImpulse({...request,method:'future'}),'invalid');assert.equal(host.queueBreathImpulse({...request,point:[100,2,0]}),'outside');assert.equal(host.breathSerial,1);
assert.equal(host.queueSelectionBreath(DEFAULT_BREATH_SETTINGS),'queued');assert.equal(host.breathSerial,2);
setAuthoredFlowForces(host,Array.from({length:8},(_,i)=>({...radial,id:'protected-'+i})));const preserved=structuredClone(host.authoredFlowForces);assert.equal(host.queueBreathImpulse(request),'forces-full');assert.equal(host.breathSerial,2);assert.deepEqual(host.authoredFlowForces,preserved);
host.breathPreparation=null;const cancelled=host.prepareBreathInteraction();host.disposed=true;assert.equal(await cancelled,false);assert.equal(warmups.length,1,'No GPU warmup after disposal');assert.equal(host.queueBreathImpulse(request),'unavailable');
console.log('[breath-gesture] PASS: drag direction/threshold, neutral old settings, fixed 0.4s pulse integral, unchanged radial forces, eight protected slots, CPU depth plane, rejection/cancellation and zero-workgroup warmup. GPU behavior separate.');
