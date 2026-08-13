#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] ConstantBuffer<AdvectionPassParams> passParams;
[[vk::binding(2,0)]] Texture2D<float> originalField;
[[vk::binding(3,0)]] Texture2D<float> backwardField;
[[vk::binding(4,0)]] Texture2D<float> velocityU;
[[vk::binding(5,0)]] Texture2D<float> velocityV;
[[vk::binding(6,0)]] Texture2D<float> inputSdf;
[[vk::binding(7,0)]] Texture2D<float> cflMaximum;
[[vk::binding(8,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputField;
float loadR32(Texture2D<float> tex,int2 c){uint w,h;tex.GetDimensions(w,h);return tex.Load(int3(clamp(c,0,int2(int(w)-1,int(h)-1)),0));}
float bilinearR32(Texture2D<float> tex,float2 q){int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(loadR32(tex,b),loadR32(tex,b+int2(1,0)),f.x),lerp(loadR32(tex,b+int2(0,1)),loadR32(tex,b+int2(1,1)),f.x),f.y);}
float2 sampleVelocity(float2 p){return float2(bilinearR32(velocityU,p-float2(0,0.5)),bilinearR32(velocityV,p-float2(0.5,0)));}
float sdfCell(int2 c){int2 size=int2(params.grid.xy);if(any(c<0)||any(c>=size))return 1;return inputSdf.Load(int3(c,0));}
float2 facePosition(int2 c,uint axis){return axis==0?float2(float(c.x),float(c.y)+0.5):float2(float(c.x)+0.5,float(c.y));}float2 fieldCoordinate(float2 p,uint axis){return axis==0?p-float2(0,0.5):p-float2(0.5,0);}
bool faceBlocked(int2 c,uint axis){int w=int(params.grid.x),h=int(params.grid.y);if(axis==0){if(c.x<=0||c.x>=w||c.y<0||c.y>=h)return true;return faceSolidFromSdf(sdfCell(int2(c.x-1,c.y)),sdfCell(int2(c.x,c.y)));}if(c.x<0||c.x>=w||c.y<=0)return true;if(c.y>=h)return sdfCell(int2(c.x,h-1))<0;return faceSolidFromSdf(sdfCell(int2(c.x,c.y-1)),sdfCell(int2(c.x,c.y)));}
float correctedAt(int2 c){float original=loadR32(originalField,c);return original+0.5*(original-loadR32(backwardField,c));}
float sampleCorrected(float2 q){int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(correctedAt(b),correctedAt(b+int2(1,0)),f.x),lerp(correctedAt(b+int2(0,1)),correctedAt(b+int2(1,1)),f.x),f.y);}
void sourceBounds(float2 q,out float lo,out float hi){int2 b=int2(floor(q));lo=1e20;hi=-1e20;[unroll]for(int y=0;y<2;y++)[unroll]for(int x=0;x<2;x++){float v=loadR32(originalField,b+int2(x,y));lo=min(lo,v);hi=max(hi,v);}}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputField.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);uint axis=uint(passParams.data.y+0.5);if(faceBlocked(c,axis)){outputField.Store(c,0);return;}float2 p=facePosition(c,axis);float2 q=fieldCoordinate(p-effectiveDt(cflMaximum,params)*sampleVelocity(p),axis);float lo,hi;sourceBounds(q,lo,hi);float value=clamp(sampleCorrected(q),lo,hi)*exp(-max(params.flow.w,0.0)*effectiveDt(cflMaximum,params));value=clamp(value,-max(params.numerics.x,1.0),max(params.numerics.x,1.0));if(axis==1&&c.y==int(params.grid.y))value=max(value,0);outputField.Store(c,value);}
