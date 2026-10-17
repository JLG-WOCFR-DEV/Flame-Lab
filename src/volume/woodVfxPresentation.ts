import * as THREE from 'three/webgpu';
import { inheritEmitterMaterialVisibility } from './emitterMaterialVisibility.ts';
import { color, float, materialColor, materialEmissive, mix, normalLocal, positionLocal, texture,
  triplanarTexture, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import {MATERIAL_VFX_SOURCE_METHOD,type WoodVfxLogState} from '../interactions/woodVfxSource.ts';
import type { VolumeEngineCoreHost } from './engine/volumeEngineHost';
import { createWoodCharPattern, WOOD_CHAR_PATTERN_METHOD, WOOD_CHAR_PATTERN_SIZE } from './woodCharAppearance.ts';
import type {SurfaceMaterialPresetId} from '../interactions/materialPresets.ts';

type Tone = {material:THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial | THREE.MeshBasicNodeMaterial; color:THREE.Color; emissive:THREE.Color;
  roughness:number; intensity:number; metalness:number|null; log:WoodVfxLogState; charNode:{value:number} | null; heatNode:{value:number}|null};
type Binding = {original:THREE.Material | THREE.Material[]; originalGeometry:THREE.BufferGeometry | null;
  tones:Tone[]; keys:string[]};
const EMBER_COLOR = new THREE.Color(0xff4811);
const authoredTones=new WeakMap<THREE.Material,{color:THREE.Color;emissive:THREE.Color;intensity:number}>();
/** Builtin preview polish is transient; consuming objects keep a stable cold basis across reloads. */
export function rememberMaterialVfxAuthor(material:THREE.MeshStandardMaterial):void {
  authoredTones.set(material,{color:material.color.clone(),emissive:material.emissive.clone(),intensity:material.emissiveIntensity});
}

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
  private tone(base:THREE.Material, log:WoodVfxLogState, hasVertexColor:boolean,kind?:SurfaceMaterialPresetId,hasNormal=true):Tone | null {
    const basic=Boolean(kind&&(base as THREE.MeshBasicMaterial).isMeshBasicMaterial);
    if(!(base as THREE.MeshStandardMaterial).isMeshStandardMaterial&&!basic) return null;
    // Custom author nodes retain their existing graph and historical presentation.
    const custom=(base as THREE.MeshStandardNodeMaterial).isNodeMaterial;
    const material=basic ? new THREE.MeshBasicNodeMaterial().copy(base as THREE.MeshBasicMaterial)
      : custom ? (base as THREE.MeshStandardMaterial).clone()
      : (base as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial
        ? new THREE.MeshPhysicalNodeMaterial().copy(base)
        : new THREE.MeshStandardNodeMaterial().copy(base);
    inheritEmitterMaterialVisibility(base, material);
    const author=kind?authoredTones.get(base):undefined;
    if(author){
      material.color.copy(author.color);
      const lit=material as THREE.MeshStandardMaterial;
      lit.emissive.copy(author.emissive);lit.emissiveIntensity=author.intensity;
    }
    const charNode=custom&&!basic ? null : uniform(0);
    const heatNode=basic?uniform(0):null;
    if(charNode) {
      const nodeMaterial=material as THREE.MeshStandardNodeMaterial;
      // Authored scene meshes have no UVs. Local projection follows the object,
      // while guarded normals also keep degenerate normals finite.
      // Six cells at 4/3 repeats per local unit keep eight plates per unit,
      // with 36 different plates per tile instead of the first probe's 16.
      const packed=(kind&&!hasNormal?texture(this.patternTexture(),positionLocal.xy.mul(4/3))
        :triplanarTexture(texture(this.patternTexture()),null,null,float(4/3),positionLocal,
          normalLocal.abs().max(vec3(.000001)))).toVar('woodCharPattern');
      // Preserve the complete author albedo when cold. Charcoal uses a neutral,
      // matte palette instead of inheriting the brown grain beneath every plate.
      const baseColor=vec4(materialColor,1);
      const authorColor=nodeMaterial.vertexColors && hasVertexColor ? baseColor.mul(vertexColor()) : baseColor;
      nodeMaterial.vertexColors=false;
      const wood=!kind||kind==='wood-v1';
      const plate=wood?packed.g.mul(.7).add(.6).mul(mix(.4,1,packed.r.oneMinus())):packed.g.mul(.2).add(.9);
      const albedo=mix(authorColor.rgb,color(0x1b1c1e).mul(plate),charNode.pow(2));
      nodeMaterial.colorNode=vec4(heatNode?albedo.add(color(0xff4811).mul(charNode.pow(2)).mul(heatNode.pow(2)).mul(.25)):albedo,authorColor.a);
      if(!basic)nodeMaterial.emissiveNode=materialEmissive.mul(wood?mix(1,packed.r.mul(6.5).add(.03),charNode):float(1));
    }
    material.name=kind?'material-vfx-char-embers-v1':'wood-vfx-char-embers-v1';
    const lit=material as THREE.MeshStandardMaterial;
    return {material,color:material.color.clone(),emissive:lit.emissive?.clone()??new THREE.Color(0),
      roughness:lit.roughness??1,intensity:lit.emissiveIntensity??0,metalness:kind&&!basic?lit.metalness:null,log,charNode,heatNode};
  }
  sync(host:VolumeEngineCoreHost):void {
    const desired=new Map<THREE.Mesh,Map<number,{id:string;log:WoodVfxLogState;kind?:SurfaceMaterialPresetId}>>();
    for(const record of host.emitters.values()) {
      const state=record.woodVfxState;
      if(!record.settings.woodVfxSource || !state) continue;
      const primitives=new Map(record.catalog.primitives.map(primitive=>[primitive.info.id,primitive]));
      for(let i=0;i<state.primitiveIds.length;i++) {
        const primitive=primitives.get(state.primitiveIds[i]);
        if(!primitive) continue;
        const groups=desired.get(primitive.mesh) ?? new Map();
        groups.set(primitive.info.groupIndex,{id:primitive.info.id,log:state.logs[state.method===MATERIAL_VFX_SOURCE_METHOD?0:i],
          kind:state.method===MATERIAL_VFX_SOURCE_METHOD?record.material.presetId:undefined});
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
        // A singleton material originally covers every group, even when a
        // built-in geometry carries cap/face indices 1..N. Preserve that
        // coverage before switching the mesh to an explicit material array.
        if(!Array.isArray(original))for(const group of geometry.groups)group.materialIndex=0;
        for(const [index,item] of groups) {
          const group=geometry.groups[index];
          if(!group) continue;
          const tone=this.tone(bases[group.materialIndex ?? 0] ?? bases[0],item.log,mesh.geometry.hasAttribute('color'),item.kind,mesh.geometry.hasAttribute('normal'));
          if(!tone) continue;
          tones.push(tone); keys.push(item.id);
          group.materialIndex=replacement.length; replacement.push(tone.material);
        }
        if(!tones.length) {geometry.dispose(); continue;}
        originalGeometry=mesh.geometry; mesh.geometry=geometry; mesh.material=replacement;
      } else {
        const item=groups.get(0);
        if(!item) continue;
        const tone=this.tone(bases[0],item.log,mesh.geometry.hasAttribute('color'),item.kind,mesh.geometry.hasAttribute('normal'));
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
      if(tone.heatNode)tone.heatNode.value=tone.log.heat;
      tone.material.color.copy(tone.color).multiplyScalar(1-.94*char);
      const lit=tone.material as THREE.MeshStandardMaterial;
      if(lit.isMeshStandardMaterial){
        lit.roughness=tone.roughness+(1-tone.roughness)*char;
        if(tone.metalness!==null)lit.metalness=tone.metalness*(1-char);
        lit.emissive.copy(tone.emissive).lerp(EMBER_COLOR,char*tone.log.heat);
        lit.emissiveIntensity=tone.intensity*(1-char)+.16*char*char*tone.log.heat*tone.log.heat;
      }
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
