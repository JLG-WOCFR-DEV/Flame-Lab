import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
export function jetStripeSignal(p) {
const roi={x0:300,x1:560,y0:460,y1:530},bound=2;
if(p.width!==879||p.height!==779)throw Error('Stripe proxy requires the fixed 879 x 779 view');
const luminance=(x,y)=>{const i=4*(y*p.width+x);return .2126*p.data[i]+.7152*p.data[i+1]+.0722*p.data[i+2];};
let sum=0,dx=0,dy=0,n=0;
for(let y=roi.y0+4;y<roi.y1-4;y++)for(let x=roi.x0;x<roi.x1;x++){
  let average=0;for(let k=-4;k<=4;k++)average+=luminance(x,y+k)/9;
  sum+=Math.abs(luminance(x,y)-average);dx+=Math.abs(luminance(x+1,y)-luminance(x,y));dy+=Math.abs(luminance(x,y+1)-luminance(x,y));n++;
}
return {method:'fixed-roi-local-nine-row-highpass-v1',roi,
 localVerticalHighpassMeanCodes:sum/n,verticalToHorizontalGradientRatio:dy/dx,acceptanceBoundCodes:bound,
 verdict:sum/n>bound?'red-local-striation-proxy':'green-below-bound',symptomProxyOnly:true,perceptualQualityScoreClaimed:false,
 limits:'Can flag fine detail or grain; passing does not approve silhouette, motion, flame quality or a fix.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
const path=process.argv[2],bytes=await readFile(path),p=utils.PNG.sync.read(bytes);
const result={...jetStripeSignal(p),path,pngSha256:sha256(bytes),pixelSha256:sha256(p.data)};
if(process.argv[3])await writeFile(process.argv[3],JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));if(result.verdict==='red-local-striation-proxy')process.exitCode=1;
}
