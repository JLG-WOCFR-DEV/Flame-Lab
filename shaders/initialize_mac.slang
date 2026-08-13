#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputU;
[[vk::binding(2,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputV;
[[vk::binding(3,0)]] [[vk::image_format("rgba16f")]] WTexture2D<float4> outputScalars;
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID)
{
    uint uw,uh,vw,vh,sw,sh; outputU.GetDimensions(uw,uh); outputV.GetDimensions(vw,vh); outputScalars.GetDimensions(sw,sh);
    int2 c=int2(id.xy); if(id.x<uw&&id.y<uh) outputU.Store(c,0.0); if(id.x<vw&&id.y<vh) outputV.Store(c,0.0);
    if(id.x<sw&&id.y<sh) outputScalars.Store(c,float4(0,0,0,1));
}
