import { CanvasTexture, Group, Sprite, SpriteMaterial, BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, DoubleSide, DynamicDrawUsage, SphereGeometry, InstancedMesh, MeshPhongMaterial, Object3D } from 'three/webgpu';
import { STEAM_LIFETIME, type SteamPuff, type FlameBrush } from '../sim/emitters.ts';

const count = 192;
export function fillWaterSpray(vertices: Float32Array, brush: FlameBrush, height: number, time: number) {
  const [x, y, z] = brush.a;
  const [dx, dy, dz] = brush.direction;
  const horizontal = Math.max(0.01, Math.hypot(dx, dz));
  const sideX = -dz / horizontal, sideZ = dx / horizontal;
  for (let i = 0; i < count; i++) {
    const t = (i * 0.618034 + time * (1.9 + (i % 7) * 0.06)) % 1;
    const angle = i * 2.39996;
    const splash = i % 4 === 0;
    const spread = splash ? 0.085 * t : (0.0018 + 0.019 * t*t) * ((i % 11 + 1) / 11);
    const reach = splash ? 0 : (t - 1) * 0.44;
    const lateral = splash ? 0 : 0.25 * (1 - t);
    const arc = splash ? 0.16 * t * (1-t) : (1-t) * (0.06 + 0.065*t);
    const sx = spread * Math.cos(angle), sz = spread * Math.sin(angle);
    const k = i * 6;
    vertices[k] = x + height * (dx * reach + sideX * lateral + sx);
    vertices[k+1] = y + height * (dy * reach + arc + (splash ? 0 : sz));
    vertices[k+2] = z + height * (dz * reach + sideZ * lateral + sz);
    vertices[k+3] = vertices[k] + height * (splash ? Math.cos(angle)*0.085 : dx*0.44-sideX*0.25) * 0.04;
    vertices[k+4] = vertices[k+1] + height * (splash ? 0.16*(1-2*t) : dy*0.44+0.005-0.13*t) * 0.04;
    vertices[k+5] = vertices[k+2] + height * (splash ? Math.sin(angle)*0.085 : dz*0.44-sideZ*0.25) * 0.04;
  }
}
export const waterSprayVertices = () => new Float32Array(count * 6);

/** A tapered liquid core joins the droplets for the coherent part of the stream. */
function createJetCore() {
  const rings = 20, sides = 6;
  const geometry = new BufferGeometry();
  const positions = new Float32BufferAttribute(rings * sides * 3, 3).setUsage(DynamicDrawUsage);
  const indices: number[] = [];
  for (let r = 1; r < rings; r++) for (let s = 0; s < sides; s++) {
    const a = (r-1)*sides+s, b = (r-1)*sides+(s+1)%sides;
    indices.push(a, b, a+sides, b, b+sides, a+sides);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', positions);
  const material = new MeshBasicMaterial({ color: 0xb4d4df, transparent: true, opacity: 0.34, depthWrite: false, side: DoubleSide });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, update(brush: FlameBrush, h: number, time: number) {
    const [dx,dy,dz] = brush.direction, horizontal = Math.hypot(dx,dz);
    const sx = horizontal > 0.01 ? -dz/horizontal : 1, sz = horizontal > 0.01 ? dx/horizontal : 0;
    for (let r = 0; r < rings; r++) {
      const progress = r/(rings-1), t = progress*0.84, reach = (t-1)*0.44, lateral = 0.25*(1-t);
      const radius = 0.006*(1-progress**3)*(0.9+0.1*Math.sin(time*28-r*0.9));
      for (let s = 0; s < sides; s++) {
        const angle = s * Math.PI*2/sides, u = radius*Math.cos(angle), v = radius*Math.sin(angle);
        positions.setXYZ(r*sides+s, brush.a[0]+h*(dx*reach+sx*(lateral+u)-sz*dy*v),
          brush.a[1]+h*(dy*reach+(1-t)*(0.06+0.065*t)+horizontal*v),
          brush.a[2]+h*(dz*reach+sz*(lateral+u)+sx*dy*v));
      }
    }
    positions.needsUpdate = true;
  }};
}

export function createWaterSpray() {
  const mesh = new InstancedMesh(new SphereGeometry(1, 6, 4), new MeshPhongMaterial({ color: 0xaac8d3, emissive: 0x465b64, specular: 0xffffff, shininess: 110, transparent: true, opacity: 0.64, depthWrite: false }), count);
  const core = createJetCore();
  mesh.add(core.mesh);
  mesh.name = 'Jet d’eau';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const positions = waterSprayVertices();
  const drop = new Object3D();
  mesh.addEventListener('dispose', () => {
    core.mesh.geometry.dispose(); core.mesh.material.dispose();
    mesh.geometry.dispose(); mesh.material.dispose();
  });
  return { mesh, update(brush: FlameBrush, height: number, time: number) {
    core.update(brush, height, time);
    fillWaterSpray(positions, brush, height, time);
    for (let i = 0; i < count; i++) {
      const offset = i * 6;
      drop.position.fromArray(positions, offset);
      drop.lookAt(positions[offset + 3], positions[offset + 4], positions[offset + 5]);
      const radius = height * (0.0011 + 0.00019 * (i % 7));
      drop.scale.set(radius, radius, (i % 4 === 0 ? 1.6 : 5.5) * radius);
      drop.updateMatrix();
      mesh.setMatrixAt(i, drop.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }};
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
