#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputU;
[[vk::binding(2,0)]] Texture2D<float> inputV;
[[vk::binding(3,0)]] Texture2D<float> inputSdf;
[[vk::binding(4,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputDivergence;
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputDivergence.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(inputSdf.Load(int3(c,0))<0){outputDivergence.Store(c,0);return;}float left=inputU.Load(int3(c,0)),right=inputU.Load(int3(c+int2(1,0),0)),bottom=inputV.Load(int3(c,0)),top=inputV.Load(int3(c+int2(0,1),0));outputDivergence.Store(c,(right-left)+(top-bottom));}
