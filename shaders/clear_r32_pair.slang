#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputA;
[[vk::binding(2,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputB;
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputA.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);outputA.Store(c,0);outputB.Store(c,0);}
