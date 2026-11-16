import * as THREE from 'three/webgpu';
import { abs, float, length, max, min, select, smoothstep, uniform, vec3 } from 'three/tsl';
import { PADDLE_RESPONSE, validateMovingObstacle, type MovingObstacle } from './movingObstacle.ts';

// TSL r185 nodes are dynamically typed, as in FlameSolver.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Allocated only for the C74 opt-in solver. Mirrors: movingObstacle.ts. */
export class MovingObstacleNodes {
  private readonly center: Node = uniform(new THREE.Vector3());
  private readonly size: Node = uniform(new THREE.Vector3(1, 1, 1));
  private readonly rotation: Node = uniform(new THREE.Vector2(1, 0));
  private readonly velocity: Node = uniform(new THREE.Vector3());
  private readonly spin: Node = uniform(0);
  private readonly enabled: Node = uniform(0);

  set(body: MovingObstacle | null, h: number): void {
    if (!body) { this.enabled.value = 0; this.velocity.value.set(0, 0, 0); this.spin.value = 0; return; }
    validateMovingObstacle(body, h); // Atomic: no old uniform is changed on rejection.
    this.center.value.set(...body.center);
    this.size.value.set(...body.halfSize);
    this.rotation.value.set(Math.cos(body.angle), Math.sin(body.angle));
    this.velocity.value.set(...body.velocity);
    this.spin.value = body.angularVelocity;
    this.enabled.value = 1;
  }

  distance(p: Node): Node {
    const v = p.sub(this.center), c = this.rotation.x, s = this.rotation.y;
    const local: Node = vec3(c.mul(v.x).add(s.mul(v.y)), c.mul(v.y).sub(s.mul(v.x)), v.z);
    const q: Node = abs(local).sub(this.size);
    return length(max(q, vec3(0))).add(min(max(q.x, max(q.y, q.z)), 0));
  }

  coverage(p: Node, spacing: Node, fine: boolean): Node {
    const d = this.distance(p);
    return this.enabled.mul(fine ? select(d.lessThan(0), float(1), float(0)) : float(0.5).sub(d.div(spacing)).clamp(0, 1));
  }

  wallVelocity(p: Node): Node {
    const v = p.sub(this.center);
    return this.velocity.add(vec3(this.spin.mul(v.y).negate(), this.spin.mul(v.x), 0)).mul(this.enabled);
  }

  dragWeight(p: Node, h: Node, dt: Node): Node {
    return float(1).sub(smoothstep(0, h.mul(2), this.distance(p)))
      .mul(float(1).sub(dt.mul(-PADDLE_RESPONSE).exp())).mul(this.enabled);
  }
}
