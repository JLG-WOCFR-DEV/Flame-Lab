#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputU;
[[vk::binding(2,0)]] Texture2D<float> inputV;
[[vk::binding(3,0)]] Texture2D<float> inputSdf;
[[vk::binding(4,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputCurl;
float loadR32(Texture2D<float> tex,int2 c){uint w,h;tex.GetDimensions(w,h);return tex.Load(int3(clamp(c,0,int2(int(w)-1,int(h)-1)),0));}float bilinear(Texture2D<float> tex,float2 q){int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(loadR32(tex,b),loadR32(tex,b+int2(1,0)),f.x),lerp(loadR32(tex,b+int2(0,1)),loadR32(tex,b+int2(1,1)),f.x),f.y);}float sampleU(float2 p){return bilinear(inputU,p-float2(0,0.5));}float sampleV(float2 p){return bilinear(inputV,p-float2(0.5,0));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputCurl.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(inputSdf.Load(int3(c,0))<0){outputCurl.Store(c,0);return;}float2 p=float2(id.xy)+0.5;float dv=sampleV(p+float2(0.5,0))-sampleV(p-float2(0.5,0));float du=sampleU(p+float2(0,0.5))-sampleU(p-float2(0,0.5));outputCurl.Store(c,dv-du);}
