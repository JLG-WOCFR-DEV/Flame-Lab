import * as THREE from 'three/webgpu';
export async function opaqueBlackBake(options={}){
 const c=window.flameCampaign,e=c.engine;await e.prepareInteractiveMaterials();
 const document=e.createSceneDocument('reset');document.emitters=[];Object.assign(document.controls,{paused:true,emissionEnabled:false,showFloorGrid:false,showDomainBounds:false,showWorldAxes:false,showEmitterWireframe:false,denoise:false,bloom:false,sharpen:false,temporalDenoise:false,fireIntensity:0,pointLightIntensity:0,keyLightIntensity:0,toneLut:.5});
 await e.restoreSceneSessionSnapshot({document,assets:[]},{restoreFields:false,announce:false});Object.assign(c.controls,document.controls);e.applyControls(c.controls,false);e.applyCameraPose({position:[0,2,8],target:[0,2,0],fov:40,freeFly:false});
 e.volumeMesh.visible=options.unlitSmoke===true;if(e.volumeShadowMesh)e.volumeShadowMesh.visible=false;
 if(options.unlitSmoke){e.applyCameraPose({position:[0,2,20],target:[0,2,0],fov:40,freeFly:false});e.scene.traverse(o=>{if(o.isLight)o.visible=false;});const reset=e.reset,seed=()=>{c.seed(e.dyeA,new Float32Array(c.grid.reduce((a,b)=>a*b,1)*4).map((_,i)=>i%4===0?.02:0));e.renderer.compute(e.downsampleCoarseDensityPass);};seed();e.reset=function(...args){const result=reset.apply(this,args);seed();return result;};}
 if(options.legacyComposite){c.controls.compositeMode='legacy';e.applyControls(c.controls,false);}
 const opacity=options.opacity??1;
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(2,2,.5),new THREE.MeshBasicMaterial({color:0x000000,opacity,transparent:opacity<1}));mesh.position.set(...(options.asymmetric?[-1.5,3.3,0]:[0,2,0]));if(!options.empty&&!options.unlitSmoke)e.scene.add(mesh);mesh.updateMatrixWorld(true);e.camera.updateMatrixWorld();
 const projected=mesh.position.clone().project(e.camera),point=[Math.floor((projected.x+1)*e.canvas.width/2),Math.floor((1-projected.y)*e.canvas.height/2)];
 const artifact=await e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:0,seed:1179402573,legacyAlpha:options.legacyAlpha===true});
 const atlas=await e.bakeDeterministicFlipbook({frameCount:1,startTime:0,seed:1179402573,legacyAlpha:options.legacyAlpha===true});
 const still=await e.captureHighQualityFrameBlob(c.controls,{seed:117,denoise:false,still:{framing:'canvas',background:'transparent',legacyAlpha:options.legacyAlpha===true}});
 const data=new Uint8Array(await artifact.blob.arrayBuffer()),parts=[];for(let i=0;i<data.length;i+=32768)parts.push(String.fromCharCode(...data.subarray(i,i+32768)));
 const pixels=await new Promise(resolve=>requestAnimationFrame(()=>{e.renderPipeline.render();resolve(e.canvas.toDataURL('image/png').split(',')[1]);}));
 e.scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();e.dispose();c.runtime.device.destroy();
 const encode=async blob=>{const data=new Uint8Array(await blob.arrayBuffer()),p=[];for(let i=0;i<data.length;i+=32768)p.push(String.fromCharCode(...data.subarray(i,i+32768)));return btoa(p.join(''));};
 return {archive:btoa(parts.join('')),atlas:await encode(atlas.blob),still:await encode(still.blob),atlasMetadata:atlas.sidecar,stillOptions:still.options,beauty:pixels,metadata:artifact.sequenceManifest,point,options,environment:c.runtime.capabilities,cleanup:{engineDisposed:e.disposed,checkpointReleased:e.activeBakeCheckpoint===null,deviceDestroyed:true}};
}
