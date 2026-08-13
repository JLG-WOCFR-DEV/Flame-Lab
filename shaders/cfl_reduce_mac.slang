#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputU;
[[vk::binding(2,0)]] Texture2D<float> inputV;
[[vk::binding(3,0)]] Texture2D<float> inputSdf;
[[vk::binding(4,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputMaximum;
bool cellFluid(int2 c){int2 size=int2(params.grid.xy);if(any(c<0)||any(c>=size))return false;return inputSdf.Load(int3(c,0))>=0;}
float cellSpeed(int2 c){if(!cellFluid(c))return 0;float u=0.5*(inputU.Load(int3(c,0))+inputU.Load(int3(c+int2(1,0),0)));float v=0.5*(inputV.Load(int3(c,0))+inputV.Load(int3(c+int2(0,1),0)));return length(float2(u,v));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputMaximum.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 start=int2(id.xy)*4;float maximum=0;[unroll]for(int y=0;y<4;y++)[unroll]for(int x=0;x<4;x++)maximum=max(maximum,cellSpeed(start+int2(x,y)));outputMaximum.Store(int2(id.xy),maximum);}
