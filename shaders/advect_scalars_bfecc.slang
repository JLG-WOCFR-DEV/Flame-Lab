#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] ConstantBuffer<AdvectionPassParams> passParams;
[[vk::binding(2,0)]] Texture2D<float4> sourceScalars;
[[vk::binding(3,0)]] Texture2D<float> velocityU;
[[vk::binding(4,0)]] Texture2D<float> velocityV;
[[vk::binding(5,0)]] Texture2D<float> inputSdf;
[[vk::binding(6,0)]] Texture2D<float> cflMaximum;
[[vk::binding(7,0)]] [[vk::image_format("rgba16f")]] WTexture2D<float4> outputScalars;
float loadR32(Texture2D<float> tex,int2 c){uint w,h;tex.GetDimensions(w,h);return tex.Load(int3(clamp(c,0,int2(int(w)-1,int(h)-1)),0));}
float bilinearR32(Texture2D<float> tex,float2 q){int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(loadR32(tex,b),loadR32(tex,b+int2(1,0)),f.x),lerp(loadR32(tex,b+int2(0,1)),loadR32(tex,b+int2(1,1)),f.x),f.y);}
float2 sampleVelocity(float2 p){return float2(bilinearR32(velocityU,p-float2(0,0.5)),bilinearR32(velocityV,p-float2(0.5,0)));}
float4 ambient(){return float4(0,0,0,1);}float4 loadScalar(int2 c){int2 size=int2(params.grid.xy);if(any(c<0)||any(c>=size))return ambient();if(inputSdf.Load(int3(c,0))<0)return ambient();return sourceScalars.Load(int3(c,0));}
float4 sampleScalars(float2 p){float2 q=p-0.5;int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(loadScalar(b),loadScalar(b+int2(1,0)),f.x),lerp(loadScalar(b+int2(0,1)),loadScalar(b+int2(1,1)),f.x),f.y);}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputScalars.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(inputSdf.Load(int3(c,0))<0){outputScalars.Store(c,ambient());return;}float2 p=float2(id.xy)+0.5;float2 backtraced=p-passParams.data.x*effectiveDt(cflMaximum,params)*sampleVelocity(p);outputScalars.Store(c,sampleScalars(backtraced));}
