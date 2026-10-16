import * as THREE from 'three/webgpu';
import { inheritEmitterMaterialVisibility } from './emitterMaterialVisibility.ts';
import { color, float, materialColor, materialEmissive, mix, normalLocal, positionLocal, texture,
  triplanarTexture, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import type { WoodVfxLogState } from '../interactions/woodVfxSource.ts';
import type { VolumeEngineCoreHost } from './engine/volumeEngineHost';
import { createWoodCharPattern, WOOD_CHAR_PATTERN_METHOD, WOOD_CHAR_PATTERN_SIZE } from './woodCharAppearance.ts';

type Tone = {material:THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial; color:THREE.Color; emissive:THREE.Color;
  roughness:number; intensity:number; log:WoodVfxLogState; charNode:{value:number} | null};
type Binding = {original:THREE.Material | THREE.Material[]; originalGeometry:THREE.BufferGeometry | null;
  tones:Tone[]; keys:string[]};
const EMBER_COLOR = new THREE.Color(0xff4811);

/** Reversible surface-only presentation. Geometry positions and collision/source catalogs stay unchanged. */
export class WoodVfxPresentation {
  private readonly bindings=new Map<THREE.Mesh,Binding>();
  private pattern:THREE.DataTexture | null=null;
  private patternTexture():THREE.DataTexture {
    if(!this.pattern) {
      const pattern=new THREE.DataTexture(createWoodCharPattern(),WOOD_CHAR_PATTERN_SIZE,WOOD_CHAR_PATTERN_SIZE,
        THREE.RGBAFormat,THREE.UnsignedByteType);
      pattern.name=WOOD_CHAR_PATTERN_METHOD;
      pattern.colorSpace=THREE.NoColorSpace;
      pattern.wrapS=pattern.wrapT=THREE.RepeatWrapping;
      pattern.magFilter=THREE.LinearFilter; pattern.minFilter=THREE.LinearMipmapLinearFilter;
      pattern.generateMipmaps=true; pattern.needsUpdate=true;
      this.pattern=pattern;
    }
    return this.pattern;
  }
  private tone(base:THREE.Material, log:WoodVfxLogState, hasVertexColor:boolean):Tone | null {
    if(!(base as THREE.MeshStandardMaterial).isMeshStandardMaterial) return null;
    // Custom author nodes retain their existing graph and historical presentation.
    const custom=(base as THREE.MeshStandardNodeMaterial).isNodeMaterial;
    const material=custom ? (base as THREE.MeshStandardMaterial).clone()
      : (base as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial
        ? new THREE.MeshPhysicalNodeMaterial().copy(base)
        : new THREE.MeshStandardNodeMaterial().copy(base);
    inheritEmitterMaterialVisibility(base, material);
    const charNode=custom ? null : uniform(0);
    if(charNode) {
      const nodeMaterial=material as THREE.MeshStandardNodeMaterial;
      // Authored scene meshes have no UVs. Local projection follows the object,
      // while guarded normals also keep degenerate normals finite.
      // Six cells at 4/3 repeats per local unit keep eight plates per unit,
      // with 36 different plates per tile instead of the first probe's 16.
      const packed=triplanarTexture(texture(this.patternTexture()),null,null,float(4/3),positionLocal,
        normalLocal.abs().max(vec3(.000001))).toVar('woodCharPattern');
      // Preserve the complete author albedo when cold. Charcoal uses a neutral,
      // matte palette instead of inheriting the brown grain beneath every plate.
      const baseColor=vec4(materialColor,1);
      const authorColor=nodeMaterial.vertexColors && hasVertexColor ? baseColor.mul(vertexColor()) : baseColor;
      nodeMaterial.vertexColors=false;
      const plate=packed.g.mul(.7).add(.6).mul(mix(.4,1,packed.r.oneMinus()));
      nodeMaterial.colorNode=vec4(mix(authorColor.rgb,color(0x1b1c1e).mul(plate),charNode.pow(2)),authorColor.a);
      nodeMaterial.emissiveNode=materialEmissive.mul(mix(1,packed.r.mul(6.5).add(.03),charNode));
    }
    material.name='wood-vfx-char-embers-v1';
    return {material,color:material.color.clone(),emissive:material.emissive.clone(),
      roughness:material.roughness,intensity:material.emissiveIntensity,log,charNode};
  }
  sync(host:VolumeEngineCoreHost):void {
    const desired=new Map<THREE.Mesh,Map<number,{id:string;log:WoodVfxLogState}>>();
    for(const record of host.emitters.values()) {
      const state=record.woodVfxState;
      if(!record.settings.woodVfxSource || !state) continue;
      for(let i=0;i<state.primitiveIds.length;i++) {
        const primitive=record.catalog.primitives.find(p=>p.info.id===state.primitiveIds[i]);
        if(!primitive) continue;
        const groups=desired.get(primitive.mesh) ?? new Map();
        groups.set(primitive.info.groupIndex,{id:primitive.info.id,log:state.logs[i]});
        desired.set(primitive.mesh,groups);
      }
    }
    for(const [mesh,binding] of this.bindings) {
      const groups=desired.get(mesh);
      const selected=groups ? [...groups.values()] : [];
      if(selected.length!==binding.keys.length || selected.some((item,i)=>item.id!==binding.keys[i]
        || item.log!==binding.tones[i]?.log)) this.release(mesh);
    }
    for(const [mesh,groups] of desired) {
      if(this.bindings.has(mesh)) continue;
      const original=mesh.material, bases=Array.isArray(original) ? original : [original];
      const tones:Tone[]=[], keys:string[]=[];
      let originalGeometry:THREE.BufferGeometry | null=null;
      if(mesh.geometry.groups.length) {
        const geometry=mesh.geometry.clone(), replacement=[...bases];
        for(const [index,item] of groups) {
          const group=geometry.groups[index];
          if(!group) continue;
          const tone=this.tone(bases[group.materialIndex ?? 0] ?? bases[0],item.log,mesh.geometry.hasAttribute('color'));
          if(!tone) continue;
          tones.push(tone); keys.push(item.id);
          group.materialIndex=replacement.length; replacement.push(tone.material);
        }
        if(!tones.length) {geometry.dispose(); continue;}
        originalGeometry=mesh.geometry; mesh.geometry=geometry; mesh.material=replacement;
      } else {
        const item=groups.get(0);
        if(!item) continue;
        const tone=this.tone(bases[0],item.log,mesh.geometry.hasAttribute('color'));
        if(!tone) continue;
        tones.push(tone); keys.push(item.id); mesh.material=tone.material;
      }
      this.bindings.set(mesh,{original,originalGeometry,tones,keys});
    }
    this.update();
  }
  update():void {
    for(const binding of this.bindings.values()) for(const tone of binding.tones) {
      const char=tone.log.char;
      if(tone.charNode) tone.charNode.value=char;
      tone.material.color.copy(tone.color).multiplyScalar(1-.94*char);
      tone.material.roughness=tone.roughness+(1-tone.roughness)*char;
      tone.material.emissive.copy(tone.emissive).lerp(EMBER_COLOR,char*tone.log.heat);
      tone.material.emissiveIntensity=tone.intensity*(1-char)+.16*char*char*tone.log.heat*tone.log.heat;
    }
  }
  private release(mesh:THREE.Mesh):void {
    const binding=this.bindings.get(mesh);
    if(!binding) return;
    mesh.material=binding.original;
    if(binding.originalGeometry) {mesh.geometry.dispose(); mesh.geometry=binding.originalGeometry;}
    for(const tone of binding.tones) tone.material.dispose();
    this.bindings.delete(mesh);
    if(!this.bindings.size) {this.pattern?.dispose(); this.pattern=null;}
  }
  releaseRoot(root:THREE.Object3D):void {root.traverse(object=>{if((object as THREE.Mesh).isMesh) this.release(object as THREE.Mesh);});}
  dispose():void {for(const mesh of this.bindings.keys()) this.release(mesh);}
}
