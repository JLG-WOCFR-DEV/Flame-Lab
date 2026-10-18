// QA-only temporal mean prototype, using pinned Three.js r185 AfterImage infrastructure (MIT).
// No production import. A convex EMA replaces the maximum; reset/resize invalidate history.
import AfterImageNode from 'three/addons/tsl/display/AfterimageNode.js';
import {NodeMaterial} from 'three/webgpu';
import {Fn,If,float,uv,nodeObject,convertToTexture,uniform} from 'three/tsl';
export class TemporalMeanNode extends AfterImageNode {
 static get type(){return 'QaTemporalMeanNode';}
 constructor(textureNode,damp=float(.84)){super(textureNode,damp);this.historyValid=uniform(0);this._qaWidth=0;this._qaHeight=0;this._qaType=null;this.disposeCalls=0;}
 resetHistory(){this.historyValid.value=0;}
 setSize(w,h){if(w!==this._qaWidth||h!==this._qaHeight){this.resetHistory();this._qaWidth=w;this._qaHeight=h;}super.setSize(w,h);}
 updateBefore(frame){if(this.textureNode.value.type!==this._qaType){this.resetHistory();this._qaType=this.textureNode.value.type;}super.updateBefore(frame);this.historyValid.value=1;}
 setup(builder){
  if(!this._textureNodeOld||!this._textureNode)throw Error('Pinned AfterImage API absent');
  const current=this.textureNode,previous=this._textureNodeOld;previous.uvNode=current.uvNode||uv();
  const mean=Fn(()=>{const now=current.sample().toVar(),old=previous.sample().toVar(),result=now.toVar();
   If(this.historyValid.greaterThan(.5),()=>{result.assign(now.mul(float(1).sub(this.damp)).add(old.mul(this.damp)));});return result;});
  const material=this._materialComposed||(this._materialComposed=new NodeMaterial());material.name='QA Temporal Mean';material.fragmentNode=mean();material.toneMapped=false;
  builder.getNodeProperties(this).textureNode=current;return this._textureNode;
 }
 dispose(){this.disposeCalls++;if(this.disposeCalls>1)throw Error('Temporal mean disposed twice');super.dispose();}
}
export const temporalMean=(node,damp=.84)=>new TemporalMeanNode(convertToTexture(node),nodeObject(damp));
