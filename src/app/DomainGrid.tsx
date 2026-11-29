import { useEffect, useRef } from 'react';
import { Matrix4, Vector3 } from 'three/webgpu';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';

/** Floor subdivisions and the twelve edges of the simulation domain, in camera space. */
export function DomainGrid({core, wire}: {core: FlameEngine; wire: boolean}) {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    const a = new Vector3(), b = new Vector3();
    const lastView = new Matrix4(), lastProjection = new Matrix4();
    let lastGrid: object | undefined;
    const draw = () => {
      const solver = core.solverForTools;
      const camera = core.camera;
      if (lastGrid === solver.grid && lastView.equals(camera.matrixWorldInverse) && lastProjection.equals(camera.projectionMatrix)) return;
      lastGrid = solver.grid;
      lastView.copy(camera.matrixWorldInverse);
      lastProjection.copy(camera.projectionMatrix);
      const { min, size } = solver.bounds;
      let d = '';
      const line = (x:number,y:number,z:number,u:number,v:number,w:number) => {
        a.set(x,y,z).multiply(size).add(min).applyMatrix4(camera.matrixWorldInverse);
        b.set(u,v,w).multiply(size).add(min).applyMatrix4(camera.matrixWorldInverse);
        const near = -camera.near;
        if (a.z > near && b.z > near) return;
        if (a.z > near) a.lerp(b,(near-a.z)/(b.z-a.z));
        if (b.z > near) b.lerp(a,(near-b.z)/(a.z-b.z));
        a.applyMatrix4(camera.projectionMatrix);
        b.applyMatrix4(camera.projectionMatrix);
        d += 'M'+(50+50*a.x).toFixed(2)+' '+(50-50*a.y).toFixed(2)+'L'+(50+50*b.x).toFixed(2)+' '+(50-50*b.y).toFixed(2);
      };
      for (let i=0;i<=8;i++) {line(i/8,0,0,i/8,0,1);line(0,0,i/8,1,0,i/8);}
      for (const i of [0,1]) {line(i,1,0,i,1,1);line(0,1,i,1,1,i);line(i,0,0,i,1,0);line(i,0,1,i,1,1);}
      if (wire) for (let i = 1; i < 8; i++) {
        const t = i / 8;
        for (const side of [0, 1]) {
          line(side,t,0,side,t,1); line(side,0,t,side,1,t);
          line(0,t,side,1,t,side); line(t,0,side,t,1,side);
        }
        line(t,1,0,t,1,1); line(0,1,t,1,1,t);
      }
      path.current?.setAttribute('d',d);
    };
    draw();
    return core.onMetrics(draw);
  },[core, wire]);
  return <svg aria-hidden="true" className="domain-grid" viewBox="0 0 100 100" preserveAspectRatio="none"><path ref={path} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" /></svg>;
}
