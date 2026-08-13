#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> finePressure;
[[vk::binding(2,0)]] Texture2D<float> coarsePressure;
[[vk::binding(3,0)]] Texture2D<float> fineSdf;
[[vk::binding(4,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputPressure;
float loadCoarse(int2 c){uint w,h;coarsePressure.GetDimensions(w,h);return coarsePressure.Load(int3(clamp(c,0,int2(int(w)-1,int(h)-1)),0));}float sampleCoarse(float2 q){int2 b=int2(floor(q));float2 f=frac(q);return lerp(lerp(loadCoarse(b),loadCoarse(b+int2(1,0)),f.x),lerp(loadCoarse(b+int2(0,1)),loadCoarse(b+int2(1,1)),f.x),f.y);}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint fw,fh,cw,ch;outputPressure.GetDimensions(fw,fh);coarsePressure.GetDimensions(cw,ch);if(id.x>=fw||id.y>=fh)return;int2 c=int2(id.xy);if(fineSdf.Load(int3(c,0))<0||c.y==int(fh)-1){outputPressure.Store(c,0);return;}float2 uv=(float2(id.xy)+0.5)/float2(fw,fh);float2 q=uv*float2(cw,ch)-0.5;outputPressure.Store(c,finePressure.Load(int3(c,0))+sampleCoarse(q));}
