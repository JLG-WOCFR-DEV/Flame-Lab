import type { PaddleMotion } from './paddleMotion.ts';
import { createBrush, type FlameBrush } from './sim/emitters.ts';

interface Drop {
  localX: number; localZ: number; falling: boolean;
  x: number; y: number; z: number; vx: number; vy: number;
  dose: number;
}

export class PaddleRunoff {
  readonly drops: Drop[] = [];
  readonly impacts: FlameBrush[] = [];
  intercepted = false;
  private accumulated = 0;
  private sequence = 0;

  step(pose: PaddleMotion, jet: FlameBrush | undefined, dt: number, height: number) {
    const [cx, cy, cz] = pose.center, [hx, hy, hz] = pose.halfSize;
    const c = Math.cos(pose.angle), s = Math.sin(pose.angle);
    this.impacts.length = 0;
    this.intercepted = false;
    if (jet) {
      const dx = jet.a[0]-cx, dy = jet.a[1]-cy, z = jet.a[2]-cz;
      const x = c*dx+s*dy, normal = -s*dx+c*dy;
      const margin = height*0.004;
      this.intercepted = Math.abs(x)<=hx+margin && Math.abs(normal)<=hy+margin && Math.abs(z)<=hz+margin;
      if (this.intercepted) {
        this.accumulated += Math.min(1, jet.strength/7)*dt;
        if (this.accumulated >= 0.05 && this.drops.length < 96) {
          const localZ = Math.max(-hz, Math.min(hz, z+Math.sin(++this.sequence*2.4)*hz*0.06));
          this.drops.push({ localX:x, localZ, falling:false, x:0,y:0,z:0,vx:0,vy:0,dose:this.accumulated });
          this.accumulated = 0;
        }
      }
    }
    if (!this.intercepted) this.accumulated = 0;
    for (let i=this.drops.length-1; i>=0; i--) {
      const drop = this.drops[i];
      if (!drop.falling) {
        const side = Math.abs(s)>0.025 ? -Math.sign(s) : (drop.localX<0 ? -1 : 1);
        const speed = side*hx*(1.3+3*Math.abs(s));
        drop.localX += speed*dt;
        drop.falling = Math.abs(drop.localX)>=hx;
        drop.localX = Math.max(-hx,Math.min(hx,drop.localX));
        drop.x = cx+c*drop.localX-s*(hy+height*0.002);
        drop.y = cy+s*drop.localX+c*(hy+height*0.002);
        drop.z = cz+drop.localZ;
        drop.vx = speed*c*0.18;
        drop.vy = speed*s*0.18;
      } else {
        drop.vy -= height*3*dt;
        drop.x += drop.vx*dt;
        drop.y += drop.vy*dt;
        if (drop.y <= 0) {
          const point = [drop.x, 0, drop.z] as const;
          this.impacts.push(createBrush('ruissellement', { kind:'quench', shape:'sphere', a:point,b:point,
            radius:height*0.036, softness:height*0.021, strength:7*drop.dose/dt }));
          this.drops.splice(i,1);
        }
      }
    }
  }
}
