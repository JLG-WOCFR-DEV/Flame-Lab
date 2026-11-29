import { Color, DodecahedronGeometry, InstancedMesh, MeshBasicMaterial, Object3D } from 'three/webgpu';
import { BED_SIZE, type FlameBrush, type WetFuel } from '../sim/emitters.ts';

const count = BED_SIZE ** 2;
const grain = (i: number) => {
  const n = Math.sin(73.3*i+8.7)*43973.13;
  return n-Math.floor(n);
};

export function coalLayout(source: FlameBrush) {
  return Array.from({length: count}, (_,i) => {
    const size = (0.75+0.35*grain(i+1))*source.b[0]/BED_SIZE;
    return {
      x: source.a[0]+((i%BED_SIZE+0.25+0.5*grain(i))/BED_SIZE*2-1)*source.b[0],
      z: source.a[2]+((Math.floor(i/BED_SIZE)+0.25+0.5*grain(i+5))/BED_SIZE*2-1)*source.b[2],
      y: source.a[1]+size*0.15, size, ash:0.4+grain(i+3)*0.55, angle:grain(i+8)*Math.PI,
    };
  });
}

export function createCoalBed(source: FlameBrush) {
  const layout = coalLayout(source);
  const geometry = new DodecahedronGeometry(1,0);
  const material = new MeshBasicMaterial();
  const mesh = new InstancedMesh(geometry,material,count*2);
  mesh.name = 'Braises sous les cendres';
  const pose = new Object3D(), color = new Color();
  for (const [i,c] of layout.entries()) {
    pose.position.set(c.x,c.y,c.z);
    pose.rotation.set(0,c.angle,0.1);
    pose.scale.set(c.size*1.3,c.size*0.7,c.size);
    pose.updateMatrix(); mesh.setMatrixAt(i,pose.matrix);
    pose.position.y += c.size*0.31;
    pose.scale.set(c.size*c.ash*1.35,c.size*0.52,c.size*c.ash);
    pose.updateMatrix(); mesh.setMatrixAt(i+count,pose.matrix);
    const ash = 0.045+c.ash*0.07;
    mesh.setColorAt(i+count,color.setRGB(ash,ash*0.92,ash*0.84));
  }
  let last = -Infinity, lastState: WetFuel | undefined;
  return {mesh,update(wet: WetFuel | undefined,time: number) {
    if (lastState===wet && time>=last && (wet ? time-last<0.1 : Number.isFinite(last))) return;
    last = time; lastState = wet;
    for (let i=0;i<count;i++) {
      const heat = wet?.heatAt(i,time) ?? 1;
      mesh.setColorAt(i,color.setRGB(0.014+0.68*heat**1.5,0.004+0.026*heat**4,0.003+0.004*heat**4));
    }
    mesh.instanceColor!.needsUpdate = true;
  },dispose() { mesh.removeFromParent(); mesh.dispose(); geometry.dispose(); material.dispose(); }};
}
