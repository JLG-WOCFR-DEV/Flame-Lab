import { CanvasTexture, Group, Sprite, SpriteMaterial, CylinderGeometry, TorusGeometry, Vector3, Mesh, MeshBasicMaterial, DoubleSide, DynamicDrawUsage, SphereGeometry, InstancedMesh, MeshPhongMaterial, Object3D } from 'three/webgpu';
import { STEAM_LIFETIME, type SteamPuff, type FlameBrush } from '../sim/emitters.ts';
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

function wateringCan() {
  const group = new Group();
  const enamel = new MeshPhongMaterial({color:0x497b74,emissive:0x36564e,shininess:48,side:DoubleSide});
  const brass = new MeshPhongMaterial({color:0xbd9666,emissive:0x766045,shininess:70});
  const inside = new MeshBasicMaterial({color:0x263d39});
  const part = (geometry: CylinderGeometry | TorusGeometry, material: MeshPhongMaterial | MeshBasicMaterial,
    x:number,y:number,rotation=0) => {
    const mesh = new Mesh(geometry,material);
    mesh.position.set(x,y,0); mesh.rotation.z=rotation; group.add(mesh); return mesh;
  };
  // Rose at the origin. The neck rises from the bottom of the enamel body.
  part(new CylinderGeometry(0.074,0.084,0.127,28),enamel,-0.205,0.02,0.19);
  part(new CylinderGeometry(0.062,0.062,0.003,28),inside,-0.217,0.084,0.19);
  part(new CylinderGeometry(0.085,0.085,0.005,28),enamel,-0.193,-0.040,0.19);
  part(new CylinderGeometry(0.075,0.075,0.004,28),enamel,-0.217,0.083,0.19);
  const handle = part(new TorusGeometry(0.059,0.008,8,32),enamel,-0.28,0.038);
  handle.scale.set(0.75,1.13,1);
  const neck = part(new CylinderGeometry(0.010,0.017,0.162,16),enamel,-0.076,0.005);
  neck.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(1,0.35,0).normalize());
  part(new CylinderGeometry(0.011,0.030,0.030,20),brass,-0.003,0.018,-0.24);
  part(new CylinderGeometry(0.029,0.029,0.003,20),inside,0,0.002,-0.24);
  for(let n=0;n<15;n++) {
    const radius=0.024*Math.sqrt((n+0.5)/15);
    const hole=part(new CylinderGeometry(0.002,0.002,0.002,6),brass,Math.cos(n*2.4)*radius,-0.001);
    hole.position.z=Math.sin(n*2.4)*radius;
  }
  return {group,dispose() {
    for (const m of group.children) (m as Mesh).geometry.dispose();
    enamel.dispose(); brass.dispose(); inside.dispose();
  }};
}

/** C170.3 A/B: `bec` draws a spout entering from the side of the frame, `seul` the water alone. */
export type WaterJetStyle = 'bec' | 'seul';

/**
 * C170.3: the spout of the A option, in metres (not scaled by the domain). Tip at
 * the origin, the tube running back along +X, rose facing -X.
 */
function spoutTube() {
  const group = new Group();
  const enamel = new MeshPhongMaterial({color:0x497b74,emissive:0x36564e,shininess:48});
  const brass = new MeshPhongMaterial({color:0xbd9666,emissive:0x766045,shininess:70});
  // Long enough to leave the frame in the widest framings of the studio.
  const tube = new Mesh(new CylinderGeometry(0.010,0.016,4,16),enamel);
  tube.rotation.z = Math.PI/2; tube.position.x = 2 + 0.012; group.add(tube);
  const rose = new Mesh(new CylinderGeometry(0.026,0.014,0.024,24),brass);
  rose.rotation.z = Math.PI/2; group.add(rose);
  return {group,dispose() {
    tube.geometry.dispose(); rose.geometry.dispose(); enamel.dispose(); brass.dispose();
  }};
}

export function createWaterSpray() {
  const mesh = new InstancedMesh(new SphereGeometry(1,5,3),new MeshPhongMaterial({
    color:0xc2d9df, emissive:0x63777c, transparent:true, opacity:0.72, depthWrite:false,
  }),count);
  const can = wateringCan();
  const pivot = new Group();
  pivot.add(can.group); mesh.add(pivot);
  const spout = spoutTube();
  mesh.add(spout.group);
  const back = new Vector3(), xAxis = new Vector3(1,0,0);
  mesh.name='Arrosoir'; mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const positions=waterSprayVertices(), drop=new Object3D(), direction=new Vector3();
  mesh.addEventListener('dispose',()=>{can.dispose(); spout.dispose(); mesh.geometry.dispose(); mesh.material.dispose();});
  return {mesh,
  /** C170.3: drops along the planned lanes, each cut at its own first contact. */
  updatePour(plan: PourPlan, lanes: PourLanes, style: WaterJetStyle, time: number) {
    pivot.visible = false;
    spout.group.visible = style === 'bec';
    if (style === 'bec') {
      spout.group.position.set(...plan.spout);
      back.set(...plan.edge);
      spout.group.quaternion.setFromUnitVectors(xAxis,back);
    }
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
    pivot.visible = true;
    spout.group.visible = false;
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

/** A cluster of soft overlapping droplets, shared by both renderers. */
export function steamImage() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const x = 32 + Math.sin(i*2.4)*12, y = 32 + Math.cos(i*2.4)*10;
    const gradient = ctx.createRadialGradient(x,y,0,x,y,19);
    gradient.addColorStop(0, 'rgba(235,239,241,0.52)');
    gradient.addColorStop(1, 'rgba(220,228,232,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,64,64);
  }
  return canvas;
}

export function steamPose(p: SteamPuff, time: number) {
  const t = Math.min(1, Math.max(0, (time-p.born)/STEAM_LIFETIME));
  return {
    x: p.x + p.height*t*0.055*Math.sin(p.phase+t*2),
    y: p.y + p.height*(0.025+0.38*t),
    z: p.z + p.height*t*0.04*Math.cos(p.phase+t*2),
    size: p.height*(0.065+0.23*t), opacity: Math.min(1,t*12)*(1-t)**1.5*0.72,
  };
}

export function createFireSteam() {
  const group = new Group();
  group.name = 'Vapeur d’extinction';
  const map = new CanvasTexture(steamImage());
  const sprites: Sprite[] = [];
  return { group, update(puffs: readonly SteamPuff[], time: number) {
    for (let i=0; i<Math.max(sprites.length,puffs.length); i++) {
      const p = puffs[i];
      let sprite = sprites[i];
      if (!p || time-p.born >= STEAM_LIFETIME) { if (sprite) sprite.visible = false; continue; }
      if (!sprite) {
        sprite = new Sprite(new SpriteMaterial({map, transparent:true, depthWrite:false}));
        sprites[i] = sprite; group.add(sprite);
      }
      const pose = steamPose(p,time);
      sprite.visible = true;
      sprite.position.set(pose.x,pose.y,pose.z);
      sprite.scale.setScalar(pose.size);
      sprite.material.opacity = pose.opacity;
      sprite.material.rotation = p.phase;
    }
  }, dispose() {
    group.removeFromParent();
    sprites.forEach(s => s.material.dispose());
    map.dispose();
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
