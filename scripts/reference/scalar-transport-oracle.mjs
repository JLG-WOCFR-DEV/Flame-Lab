/** Diagnostic oracle, independent of TSL. Float64 interpolation followed by
 * explicit storage rounding; does not certify shader arithmetic or physics. */
const requireValue=(v,m)=>{if(!v)throw new Error(m);};
function even(v){const a=Math.floor(v),d=v-a;return d<.5?a:d>.5?a+1:a%2===0?a:a+1;}
export function roundBinary16(v){
 requireValue(Number.isFinite(v)&&Math.abs(v)<=65504,'Finite binary16 range required');
 if(v===0)return v;
 const a=Math.abs(v),step=a<2**-14?2**-24:2**(Math.floor(Math.log2(a))-10);
 return Math.sign(v)*even(a/step)*step;
}
const quantizer=format=>{requireValue(['float16','float32','float64'].includes(format),'Unsupported storage format');return format==='float16'?roundBinary16:format==='float32'?Math.fround:v=>v;};
function validate(a,c,n){requireValue(a&&Number.isInteger(a.length)&&a.length>=2&&a.length<=4096,'Bounded profile required');requireValue(Array.from(a).every(v=>Number.isFinite(v)&&v>=0&&v<=12),'Nonnegative finite profile <=12 required');requireValue(Number.isFinite(c)&&Math.abs(c)<=1,'Courant in [-1,1] required');requireValue(Number.isInteger(n)&&n>=0&&n<=128,'Bounded integer steps required');}
const at=(a,i)=>a[Math.max(0,Math.min(a.length-1,i))];
export function sampleLinearClamped(a,p){requireValue(Number.isFinite(p),'Finite sampling position required');const lo=Math.floor(p),w=p-lo;return at(a,lo)*(1-w)+at(a,lo+1)*w;}
export function transportProfile(initial,{courant,steps,scheme='semi-lagrangian',format='float16'}){
 validate(initial,courant,steps);requireValue(['semi-lagrangian','maccormack'].includes(scheme),'Unsupported transport scheme');
 const q=quantizer(format);let values=Float64Array.from(initial,q);
 for(let n=0;n<steps;n++){
  const forward=Float64Array.from(values,(_,i)=>q(sampleLinearClamped(values,i-courant)));
  if(scheme==='semi-lagrangian'){values=forward;continue;}
  const corrected=Float64Array.from(forward,(v,i)=>{
   const previous=i-courant,lo=Math.floor(previous),left=at(values,lo),right=at(values,lo+1);
   const estimate=v+.5*(values[i]-sampleLinearClamped(forward,i+courant));
   return q(Math.max(Math.min(left,right),Math.min(Math.max(left,right),estimate)));
  });values=corrected;
 }
 return values;
}
/** Closed binomial convolution of the unrounded linear operator. Nearest
 * boundary extension is explicit; moment conservation requires interior support. */
export function binomialProfile(initial,courant,steps){
 validate(initial,courant,steps);const c=Math.abs(courant),sign=Math.sign(courant);
 if(c===0||steps===0)return Float64Array.from(initial);
 if(c===1)return Float64Array.from(initial,(_,i)=>at(initial,i-sign*steps));
 const weights=new Float64Array(steps+1);weights[0]=(1-c)**steps;
 for(let k=1;k<=steps;k++)weights[k]=weights[k-1]*(steps-k+1)/k*c/(1-c);
 return Float64Array.from(initial,(_,i)=>{let sum=0;for(let k=0;k<=steps;k++)sum+=weights[k]*at(initial,i-sign*k);return sum;});
}
export function profileMoments(values){
 validate(values,0,0);let sum=0,first=0,peak=0;
 for(let i=0;i<values.length;i++){sum+=values[i];first+=i*values[i];peak=Math.max(peak,values[i]);}
 requireValue(sum>0,'Positive mass required for moments');const center=first/sum;
 let variance=0;for(let i=0;i<values.length;i++)variance+=(i-center)**2*values[i];
 return {sum,center,variance:variance/sum,peak};
}
export function gaussianProfile(length,center,sigma,amplitude=.75,format='float32'){
 requireValue(Number.isInteger(length)&&length>=2&&length<=4096,'Bounded Gaussian length required');requireValue(Number.isFinite(center)&&center>=0&&center<length&&Number.isFinite(sigma)&&sigma>0&&sigma<=length/4&&Number.isFinite(amplitude)&&amplitude>0&&amplitude<=1,'Invalid Gaussian fixture');
 const q=quantizer(format);return Float64Array.from({length},(_,i)=>q(amplitude*Math.exp(-.5*((i-center)/sigma)**2)));
}
