import * as THREE from 'three/webgpu';
import {float,vec4} from 'three/tsl';
import type {VolumeRenderHost} from './engine/volumeEngineHost';
import {runCancellableBakeTick,throwIfBakeCancelled} from './bakeCancellation';

type Host=Pick<VolumeRenderHost,'renderer'|'scene'|'renderScene'|'camera'|'scenePass'|'volumePass'|'blurredVolumePass'|'controlsSnapshot'> & {
  canvas:HTMLCanvasElement;device:GPUDevice;assertAlive():void;
  activeAlphaCoverageCapture?:AlphaCoverageCapture|null;
  snapshotCaptureInProgress?:boolean;
};

/** Export-only 2D coverage. Shares the active renderer/device and existing passes. */
export class AlphaCoverageCapture {
  private readonly target:THREE.RenderTarget;
  private readonly pipeline:THREE.RenderPipeline;
  private disposed=false;
  constructor(private readonly host:Host){
    host.assertAlive();
    if(host.snapshotCaptureInProgress!==true)throw new Error('La couverture alpha exige un export explicite réservé.');
    if(host.activeAlphaCoverageCapture)throw new Error('Une capture de couverture alpha est déjà en cours.');
    if(!host.scenePass||!host.volumePass)throw new Error('Passes de couverture indisponibles.');
    const {width,height}=host.canvas;
    if(width<1||height<1||width*height>4096*4096)throw new Error('Capture alpha hors limite de 4096² pixels.');
    this.target=new THREE.RenderTarget(width,height,{type:THREE.UnsignedByteType,depthBuffer:false,stencilBuffer:false});
    this.target.texture.name='Flame Lab export alpha coverage';
    const sceneOpacity=host.scenePass.a.clamp(0,1);
    // Legacy additive volume alpha is not optical opacity. Geometry remains
    // covered there; emissive support is handled by the CPU PNG transform.
    const volume=host.blurredVolumePass??host.volumePass;
    const volumeOpacity=host.controlsSnapshot.compositeMode==='transmittance'?volume.a.clamp(0,1):float(0);
    const coverage=sceneOpacity.add(float(1).sub(sceneOpacity).mul(volumeOpacity)).clamp(0,1);
    this.pipeline=new THREE.RenderPipeline(host.renderer,vec4(coverage,coverage,coverage,1));
    this.pipeline.outputColorTransform=false;
    // The engine must close this target before renderer.dispose removes the
    // RenderTarget listener. The staging buffer remains owned by capture's
    // finally, including when disposal arrives after mapAsync resolves.
    host.activeAlphaCoverageCapture=this;
  }
  async capture(signal?:AbortSignal):Promise<Uint8Array>{
    if(this.disposed)throw new Error('Capture alpha déjà libérée.');
    const h=this.host,r=h.renderer,scene=h.renderScene??h.scene;
    h.assertAlive();throwIfBakeCancelled(signal);
    if(h.snapshotCaptureInProgress!==true)throw new Error('Réservation de capture alpha absente.');
    const saved={background:scene.background,clearColor:r.getClearColor(new THREE.Color()),clearAlpha:r.getClearAlpha(),
      target:r.getRenderTarget(),mrt:r.getMRT(),toneMapping:r.toneMapping,colorSpace:r.outputColorSpace,xr:r.xr.enabled,
      autoClear:r.autoClear,transparent:r.transparent,opaque:r.opaque,context:r.contextNode,layers:h.camera.layers.mask,override:scene.overrideMaterial};
    let staging:GPUBuffer|undefined;
    try{
      scene.background=null;r.setClearColor(0x000000,0);r.setRenderTarget(this.target);
      await runCancellableBakeTick(r,signal,()=>{h.assertAlive();this.pipeline.render();});
      h.assertAlive();throwIfBakeCancelled(signal);
      const backend=r.backend as unknown as {get(texture:THREE.Texture):{texture?:GPUTexture}};
      const texture=backend.get(this.target.texture).texture;
      if(!texture||texture.dimension!=='2d'||texture.depthOrArrayLayers!==1||!['rgba8unorm','bgra8unorm'].includes(texture.format))throw new Error('Texture RGBA8 2D de couverture indisponible.');
      const {width,height}=this.target,row=Math.ceil(width*4/256)*256;
      staging=h.device.createBuffer({label:'Flame Lab export alpha readback',size:row*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const encoder=h.device.createCommandEncoder();encoder.copyTextureToBuffer({texture},{buffer:staging,bytesPerRow:row},[width,height]);
      h.device.queue.submit([encoder.finish()]);await staging.mapAsync(GPUMapMode.READ);
      h.assertAlive();throwIfBakeCancelled(signal);
      const bytes=new Uint8Array(staging.getMappedRange()),coverage=new Uint8Array(width*height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++)coverage[y*width+x]=bytes[y*row+x*4];
      return coverage;
    }finally{
      staging?.destroy();scene.background=saved.background;scene.overrideMaterial=saved.override;h.camera.layers.mask=saved.layers;
      r.setRenderTarget(saved.target);r.setMRT(saved.mrt);r.setClearColor(saved.clearColor,saved.clearAlpha);
      r.toneMapping=saved.toneMapping;r.outputColorSpace=saved.colorSpace;r.xr.enabled=saved.xr;
      r.autoClear=saved.autoClear;r.transparent=saved.transparent;r.opaque=saved.opaque;r.contextNode=saved.context;
    }
  }
  dispose():void {if(this.disposed)return;this.disposed=true;if(this.host.activeAlphaCoverageCapture===this)this.host.activeAlphaCoverageCapture=null;this.pipeline.dispose();this.target.dispose();}
}
