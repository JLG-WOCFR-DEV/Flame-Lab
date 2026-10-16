/** CPU oracle for the conservative GPU box, not a GPU timing or compilation proof. */
export const FLAME_ACTIVE_BOX_METHOD = 'gpu-dense-flame-active-box-hysteresis-v1' as const;
export const FLAME_BOX_HOLD_STEPS = 120;
export const FLAME_BOX_PADDING_CELLS = 2;
export interface FlameActiveBox {
  min: [number,number,number]; max: [number,number,number]; hold: number;
}
export function computeFlameActiveBox(input: {
  grid: readonly [number,number,number]; worldSize: readonly [number,number,number];
  flame: ArrayLike<number>; density: ArrayLike<number>; velocity: ArrayLike<number>;
  deltaSeconds: number; previous?: FlameActiveBox;
}): FlameActiveBox {
  const {grid,worldSize,flame,density,velocity,previous}=input;
  const count=grid.reduce((a,b)=>a*b,1);
  if(!grid.every(v=>Number.isInteger(v)&&v>0)||!worldSize.every(v=>Number.isFinite(v)&&v>0)
    ||flame.length!==count||density.length!==count||velocity.length!==count*3) throw new Error('Invalid active-box fields');
  const dt=Number.isFinite(input.deltaSeconds)?Math.max(0,Math.min(1/30,input.deltaSeconds)):0;
  const low=[...grid],high=[0,0,0],pad=[0,0,0];let found=false,invalid=false;
  for(let i=0;i<count;i++) {
    const p=[i%grid[0],Math.floor(i/grid[0])%grid[1],Math.floor(i/(grid[0]*grid[1]))];
    if(!Number.isFinite(flame[i])||!Number.isFinite(density[i]))invalid=true;
    if(flame[i]>0||density[i]>0){found=true;for(let k=0;k<3;k++){low[k]=Math.min(low[k],p[k]);high[k]=Math.max(high[k],p[k]);}}
    for(let k=0;k<3;k++) {
      const v=velocity[i*3+k];if(!Number.isFinite(v))invalid=true;
      pad[k]=Math.max(pad[k],Math.min(grid[k],Math.ceil(Math.abs(v)*dt*grid[k]/worldSize[k])));
    }
  }
  if(invalid){found=true;for(let k=0;k<3;k++){low[k]=0;high[k]=grid[k]-1;pad[k]=grid[k];}}
  const min: [number,number,number]=[0,0,0],max: [number,number,number]=[0,0,0];
  const hold=previous?.hold??0;
  for(let k=0;k<3;k++) {
    if(found){min[k]=Math.max(0,low[k]-pad[k]-FLAME_BOX_PADDING_CELLS);max[k]=Math.min(grid[k],high[k]+pad[k]+FLAME_BOX_PADDING_CELLS+1);}
    if(previous&&hold>0){min[k]=Math.min(min[k],previous.min[k]);max[k]=Math.max(max[k],previous.max[k]);}
  }
  return {min,max,hold:hold>0?hold-1:FLAME_BOX_HOLD_STEPS};
}
