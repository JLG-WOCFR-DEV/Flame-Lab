/** Explicit diagnostic Float64 reductions of decoded fields; no runtime hooks. */
const MAX_VOXELS=2_000_000;
function dimensions(grid,size){
 if(grid.length!==3||size.length!==3||grid.some(v=>!Number.isInteger(v)||v<3)||size.some(v=>!Number.isFinite(v)||v<=0))throw new Error('Invalid motion diagnostic domain');
 const n=grid[0]*grid[1]*grid[2];if(n>MAX_VOXELS)throw new Error('Motion diagnostic voxel budget exceeded');
 return {n,h:size.map((v,k)=>v/grid[k]),cellVolume:size.reduce((a,b)=>a*b,1)/n};
}
export function motionFieldMetrics(velocity,dye,grid,size,{dt=1/120,roiMargin=.12}={}){
 const {n,h,cellVolume}=dimensions(grid,size);if(velocity.length!==4*n||dye.length!==4*n||!Number.isFinite(dt)||dt<=0||!Number.isFinite(roiMargin)||roiMargin<0||roiMargin>=.5)throw new Error('Invalid motion diagnostic fields');
 const out={voxels:n,invalid:0,negativeDensity:0,negativeTemperature:0,negativeFuel:0,densityIntegral:0,temperatureIntegral:0,fuelIntegral:0,maxSpeed:0,maxCourant:0,kineticProxy:0,enstrophyProxy:0,divergenceSquared:0,velocityLaplacianSquared:0,densityGradientSquared:0,temperatureGradientSquared:0,interiorSamples:0,roi:{samples:0,kineticProxy:0,enstrophyProxy:0,divergenceSquared:0,velocityLaplacianSquared:0,densityGradientSquared:0,temperatureGradientSquared:0}};
 const [gx,gy,gz]=grid,offsets=[1,gx,gx*gy],gradient=new Float64Array(9);
 for(let i=0;i<n;i++){
  let finite=true;for(let k=0;k<4;k++)finite&&=Number.isFinite(velocity[i*4+k])&&Number.isFinite(dye[i*4+k]);
  if(!finite){out.invalid++;continue}
  const u=velocity[i*4],v=velocity[i*4+1],w=velocity[i*4+2],speed2=u*u+v*v+w*w;
  out.maxSpeed=Math.max(out.maxSpeed,Math.sqrt(speed2));out.maxCourant=Math.max(out.maxCourant,dt*Math.max(Math.abs(u)/h[0],Math.abs(v)/h[1],Math.abs(w)/h[2]));out.kineticProxy+=.5*speed2*cellVolume;
  out.densityIntegral+=dye[i*4]*cellVolume;out.temperatureIntegral+=dye[i*4+1]*cellVolume;out.fuelIntegral+=dye[i*4+3]*cellVolume;
  out.negativeDensity+=dye[i*4]<0;out.negativeTemperature+=dye[i*4+1]<0;out.negativeFuel+=dye[i*4+3]<0;
  const x=i%gx,y=Math.floor(i/gx)%gy,z=Math.floor(i/(gx*gy));if(x===0||y===0||z===0||x===gx-1||y===gy-1||z===gz-1)continue;
  let velocityLaplacianSquared=0,densityGradientSquared=0,temperatureGradientSquared=0;
  for(let k=0;k<3;k++){let laplacian=0;for(let a=0;a<3;a++){const left=velocity[(i-offsets[a])*4+k],right=velocity[(i+offsets[a])*4+k];gradient[k*3+a]=(right-left)/(2*h[a]);laplacian+=(right-2*velocity[i*4+k]+left)/(h[a]*h[a]);}velocityLaplacianSquared+=laplacian*laplacian;}
  for(let a=0;a<3;a++){const d=(dye[(i+offsets[a])*4]-dye[(i-offsets[a])*4])/(2*h[a]),t=(dye[(i+offsets[a])*4+1]-dye[(i-offsets[a])*4+1])/(2*h[a]);densityGradientSquared+=d*d;temperatureGradientSquared+=t*t;}
  const ox=gradient[7]-gradient[5],oy=gradient[2]-gradient[6],oz=gradient[3]-gradient[1],enstrophyProxy=.5*(ox*ox+oy*oy+oz*oz)*cellVolume,divergenceSquared=(gradient[0]+gradient[4]+gradient[8])**2;
  out.interiorSamples++;out.enstrophyProxy+=enstrophyProxy;out.divergenceSquared+=divergenceSquared;out.velocityLaplacianSquared+=velocityLaplacianSquared;out.densityGradientSquared+=densityGradientSquared;out.temperatureGradientSquared+=temperatureGradientSquared;
  if((x+.5)/gx>=roiMargin&&(x+.5)/gx<=1-roiMargin&&(y+.5)/gy>=roiMargin&&(y+.5)/gy<=1-roiMargin&&(z+.5)/gz>=roiMargin&&(z+.5)/gz<=1-roiMargin){
   out.roi.samples++;out.roi.kineticProxy+=.5*speed2*cellVolume;out.roi.enstrophyProxy+=enstrophyProxy;out.roi.divergenceSquared+=divergenceSquared;out.roi.velocityLaplacianSquared+=velocityLaplacianSquared;out.roi.densityGradientSquared+=densityGradientSquared;out.roi.temperatureGradientSquared+=temperatureGradientSquared;
  }
 }
 for(const [value,count]of [[out,out.interiorSamples],[out.roi,out.roi.samples]]){value.velocityLaplacianRms=Math.sqrt(value.velocityLaplacianSquared/Math.max(1,count));value.densityGradientRms=Math.sqrt(value.densityGradientSquared/Math.max(1,count));value.temperatureGradientRms=Math.sqrt(value.temperatureGradientSquared/Math.max(1,count));}
 out.divergenceRms=Math.sqrt(out.divergenceSquared/Math.max(1,out.interiorSamples));out.roi.divergenceRms=Math.sqrt(out.roi.divergenceSquared/Math.max(1,out.roi.samples));
 return {...out,method:'decoded-collocated-interior-motion-proxies-v1',grid:[...grid],worldSize:[...size],dt,roiMargin,physicalEnergy:false};
}
/** Dense, collisions-disabled, nearest clamped six-neighbor operator only. */
export function densePressureResidual(pressure,rhs,grid,size){
 const {n,h}=dimensions(grid,size);if(pressure.length!==n||rhs.length!==n)throw new Error('Invalid pressure diagnostic fields');
 const [gx,gy,gz]=grid,step=[1,gx,gx*gy],inv=h.map(v=>1/(v*v));let invalid=0,sum=0,max=0,pMean=0,rhsMean=0;
 for(let i=0;i<n;i++){pMean+=pressure[i];rhsMean+=rhs[i]}pMean/=n;rhsMean/=n;let pressureGaugeFreeSquared=0;
 for(let i=0;i<n;i++){const c=[i%gx,Math.floor(i/gx)%gy,Math.floor(i/(gx*gy))];let laplace=0;
  for(let a=0;a<3;a++){const left=c[a]>0?i-step[a]:i,right=c[a]<grid[a]-1?i+step[a]:i;laplace+=(pressure[left]-2*pressure[i]+pressure[right])*inv[a]}
  const residual=laplace-rhs[i];if(!Number.isFinite(residual)||!Number.isFinite(pressure[i])){invalid++;continue}sum+=residual*residual;max=Math.max(max,Math.abs(residual));pressureGaugeFreeSquared+=(pressure[i]-pMean)**2;
 }
 return {method:'dense-nearest-clamped-six-neighbor-pressure-residual-v1',invalid,rms:Math.sqrt(sum/n),max,rhsMean,pressureMean:pMean,pressureGaugeFreeRms:Math.sqrt(pressureGaugeFreeSquared/n),matchesSolidOperator:false};
}
