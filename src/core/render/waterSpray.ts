import { CanvasTexture, Group, Sprite, SpriteMaterial, Vector3, DynamicDrawUsage, SphereGeometry, InstancedMesh, MeshPhongMaterial, Object3D } from 'three/webgpu';
import { STEAM_LIFETIME, type SteamPuff, type FlameBrush } from '../sim/emitters.ts';
import { wateringCan } from './wateringCan.ts';
import { laneAt, type PourLanes, type PourPlan } from '../pick/pourPath.ts';

const count = 200;

/** Height of the rose above the target, as a fraction of the domain height (C170: the pour starts there). */
export const SPRAY_ROSE_HEIGHT = 0.31;

/** In the local frame the perforated rose sits above the target, facing down. */
export function fillWaterSpray(vertices: Float32Array, brush: FlameBrush, height: number, time: number) {
  for (let i=0; i<count; i++) {
    const hole = i % 40, angle = hole * 2.39996;
    const radius = Math.sqrt((hole+0.5)/40);
    const t = (Math.floor(i/40)/5 + hole*0.618 + time*(1.65+0.05*(hole%4))) % 1;
    const at = i*6;
    for (let tip=0; tip<2; tip++) {
      const u = Math.min(1,t+tip*0.024);
      const spread = radius * (0.026 + 0.059*u);
      vertices[at+tip*3] = brush.a[0]+height*spread*Math.cos(angle);
      vertices[at+tip*3+1] = brush.a[1]+height*SPRAY_ROSE_HEIGHT*(1-0.26*u-0.74*u*u);
      vertices[at+tip*3+2] = brush.a[2]+height*spread*Math.sin(angle);
    }
  }
}
export const waterSprayVertices = () => new Float32Array(count * 6);

/** C215: how far the can leans while it pours beside the aim (rad), the back of its body up. */
const POUR_LEAN = 0.42;

export function createWaterSpray() {
  const mesh = new InstancedMesh(new SphereGeometry(1,5,3),new MeshPhongMaterial({
    color:0xc2d9df, emissive:0x63777c, transparent:true, opacity:0.72, depthWrite:false,
  }),count);
  const can = wateringCan();
  const pivot = new Group();
  pivot.add(can.group); mesh.add(pivot);
  mesh.name='Arrosoir'; mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const positions=waterSprayVertices(), drop=new Object3D(), direction=new Vector3();
  mesh.addEventListener('dispose',()=>{can.dispose(); mesh.geometry.dispose(); mesh.material.dispose();});
  return {mesh,
  /** C170.3: drops along the planned lanes, each cut at its own first contact. */
  updatePour(plan: PourPlan, lanes: PourLanes, time: number) {
    // C215: the can itself (a 4 m tube before), held on the side the water comes from, at its real size.
    pivot.position.set(...plan.spout);
    pivot.scale.setScalar(1);
    pivot.rotation.y = Math.atan2(plan.edge[2],-plan.edge[0]);
    can.group.rotation.z = -POUR_LEAN;
    const perLane = Math.floor(count/lanes.ends.length);
    for(let i=0;i<count;i++){
      const lane = Math.min(lanes.ends.length-1,Math.floor(i/perLane)), k = i%perLane;
      const end = lanes.ends[lane];
      const u = (k/perLane + lane*0.618 + time*2.2) % 1;
      const t = u*end, tail = Math.min(end,t+0.012);
      drop.position.set(...laneAt(plan,lanes,lane,t));
      direction.set(...laneAt(plan,lanes,lane,tail));
      const length=direction.distanceTo(drop.position);
      if (length > 1e-6) drop.lookAt(direction);
      drop.scale.set(0.0025,0.0025,Math.max(0.0027,length*0.55));
      drop.updateMatrix(); mesh.setMatrixAt(i,drop.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  },
  update(brush: FlameBrush,h:number,time:number) {
    pivot.position.set(brush.a[0],brush.a[1]+h*SPRAY_ROSE_HEIGHT,brush.a[2]);
    pivot.scale.setScalar(h);
    pivot.rotation.y=Math.atan2(-brush.direction[0],-brush.direction[2]);
    can.group.rotation.z=-0.24*Math.min(1,brush.strength/14);
    fillWaterSpray(positions,brush,h,time);
    for(let i=0;i<count;i++){
      const k=i*6;
      drop.position.fromArray(positions,k);
      direction.fromArray(positions,k+3);
      const length=direction.distanceTo(drop.position);
      drop.lookAt(direction);
      drop.scale.set(h*0.0014,h*0.0014,Math.max(h*0.0015,length*0.55));
      drop.updateMatrix(); mesh.setMatrixAt(i,drop.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  }};
}

/** Screen-space silhouette for the Canvas renderer, anchored at the same rose. */
export function drawWateringCan(ctx: CanvasRenderingContext2D,x:number,y:number,scale:number,gain:number) {
  ctx.save();
  ctx.translate(x,y); ctx.scale(scale,scale); ctx.rotate(0.24*Math.min(1,gain));
  ctx.strokeStyle='#769891'; ctx.lineWidth=0.012;
  ctx.beginPath();ctx.ellipse(-0.275,-0.045,0.047,0.065,-0.2,0,2*Math.PI);ctx.stroke();
  ctx.fillStyle='#5c8881';
  ctx.beginPath();ctx.moveTo(-0.28,-0.084);ctx.lineTo(-0.133,-0.084);ctx.lineTo(-0.12,0.046);
  ctx.lineTo(-0.285,0.046);ctx.closePath();ctx.fill();
  ctx.beginPath();ctx.moveTo(-0.14,0.04);ctx.lineTo(0,-0.044);ctx.lineTo(0,-0.027);ctx.lineTo(-0.13,0.065);ctx.fill();
  ctx.fillStyle='#293e3b';ctx.beginPath();ctx.ellipse(-0.207,-0.084,0.072,0.013,0,0,2*Math.PI);ctx.fill();
  ctx.fillStyle='#be9e77';ctx.beginPath();ctx.moveTo(-0.008,-0.045);ctx.lineTo(-0.03,0);ctx.lineTo(0.029,0.002);ctx.closePath();ctx.fill();
  ctx.restore();
}

/** Deterministic value in 0…1 (looks only). */
const scatter = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
export const STEAM_VARIANTS = 4;

/**
 * A wisp of steam, shared by both renderers. C211: strands of many small faint blobs, then torn by a few holes;
 * the cluster of nine blobs of before read as a white ball.
 */
export function steamImage(variant = 0) {
  const canvas = document.createElement('canvas'), size = 128;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const blob = (x: number, y: number, r: number, alpha: number) => {
    const gradient = ctx.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gradient.addColorStop(0.5, `rgba(255,255,255,${alpha*0.38})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  };
  for (let strand = 0; strand < 5; strand++) {
    const seed = variant*97 + strand*31;
    const x0 = size*(0.32+0.36*scatter(seed)), bend = size*0.16*(scatter(seed+1)-0.5), turn = 3+4*scatter(seed+2);
    for (let i = 0; i < 18; i++) {
      const u = i/17, fade = Math.sin(Math.PI*(0.08+0.84*u));
      blob(x0+bend*Math.sin(turn*u+seed)+size*0.05*(scatter(seed+i+5)-0.5), size*(0.2+0.6*u), size*(0.07+0.11*scatter(seed+i+40)), 0.17*fade);
    }
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 9; i++) blob(size*(0.2+0.6*scatter(variant*53+i+70)), size*(0.15+0.7*scatter(variant*53+i+90)), size*(0.08+0.09*scatter(i+variant)), 0.5);
  return canvas;
}

export function steamPose(p: SteamPuff, time: number) {
  const t = Math.min(1, Math.max(0, (time-p.born)/STEAM_LIFETIME));
  // C211: puffs leave from a small patch, not from one point, and drift apart as they rise.
  const away = 0.03+0.09*t, side = scatter(p.phase);
  return {
    x: p.x + p.height*away*Math.cos(p.phase+t*1.4),
    y: p.y + p.height*(0.02+(0.4+0.14*side)*t**0.85),
    z: p.z + p.height*away*Math.sin(p.phase+t*1.4),
    size: p.height*(0.11+0.3*Math.sqrt(t)), opacity: Math.min(1,t*7)*(1-t)**1.4*(0.34+0.22*side),
  };
}

export function createFireSteam() {
  const group = new Group();
  group.name = 'Vapeur d’extinction';
  const maps: CanvasTexture[] = [];
  const sprites: Sprite[] = [];
  /** `fire`: strength of the fire that lights the steam from below (0: the grey of the night). */
  return { group, update(puffs: readonly SteamPuff[], time: number, fire = 1) {
    for (let i=0; i<Math.max(sprites.length,puffs.length); i++) {
      const p = puffs[i];
      let sprite = sprites[i];
      if (!p || time-p.born >= STEAM_LIFETIME) { if (sprite) sprite.visible = false; continue; }
      if (!sprite) {
        sprite = new Sprite(new SpriteMaterial({map:(maps[i % STEAM_VARIANTS] ??= new CanvasTexture(steamImage(i % STEAM_VARIANTS))), transparent:true, depthWrite:false}));
        sprites[i] = sprite; group.add(sprite);
      }
      const pose = steamPose(p,time);
      sprite.visible = true;
      sprite.position.set(pose.x,pose.y,pose.z);
      sprite.scale.set(pose.size*0.82,pose.size*1.2,1);
      const lit = Math.min(1,Math.max(0,fire))*(1-0.6*Math.min(1,(time-p.born)/STEAM_LIFETIME));
      sprite.material.color.setRGB(0.36+0.6*lit,0.4+0.34*lit,0.45+0.12*lit);
      sprite.material.opacity = pose.opacity;
      sprite.material.rotation = 0.5*Math.sin(p.phase)+0.4*Math.sin(p.phase*3+(time-p.born));
    }
  }, dispose() {
    group.removeFromParent();
    sprites.forEach(s => s.material.dispose());
    maps.forEach(m => m.dispose());
  }};
}

export function createRunoffMesh() {
  const geometry = new SphereGeometry(1,8,5);
  const material = new MeshPhongMaterial({color:0xaccad6, emissive:0x465b64, specular:0xffffff, shininess:110, transparent:true, opacity:0.72, depthWrite:false});
  const mesh = new InstancedMesh(geometry,material,96);
  mesh.name = 'Ruissellement';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const bead = new Object3D();
  return { mesh, update(drops: readonly {x:number;y:number;z:number;falling:boolean;vx:number;vy:number}[], h:number) {
    mesh.count = drops.length;
    mesh.visible = mesh.count > 0;
    drops.forEach((drop,i) => {
      bead.position.set(drop.x,drop.y,drop.z);
      bead.rotation.z = Math.atan2(drop.vy,drop.vx);
      bead.scale.set(h*(drop.falling ? 0.009 : 0.016),h*0.0035,h*0.004);
      bead.updateMatrix();
      mesh.setMatrixAt(i,bead.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, dispose() { mesh.removeFromParent(); mesh.dispose(); geometry.dispose(); material.dispose(); }};
}
