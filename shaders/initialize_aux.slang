#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputDivergence;
[[vk::binding(2,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputCurl;
[[vk::binding(3,0)]] [[vk::image_format("rgba16f")]] WTexture2D<float4> outputTexture;
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputDivergence.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);outputDivergence.Store(c,0);outputCurl.Store(c,0);outputTexture.Store(c,float4(0,0,0,1));}
