#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputU;
[[vk::binding(2,0)]] Texture2D<float> inputV;
[[vk::binding(3,0)]] Texture2D<float> inputPressure;
[[vk::binding(4,0)]] Texture2D<float> inputSdf;
[[vk::binding(5,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputU;
[[vk::binding(6,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputV;
bool fluid(int2 c){int2 size=int2(params.grid.xy);if(any(c<0)||any(c>=size))return false;return inputSdf.Load(int3(c,0))>=0;}float p(int2 c){return inputPressure.Load(int3(c,0));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){int2 c=int2(id.xy);int w=int(params.grid.x),h=int(params.grid.y);uint uw,uh,vw,vh;outputU.GetDimensions(uw,uh);outputV.GetDimensions(vw,vh);if(id.x<uw&&id.y<uh){float value=0;if(c.x>0&&c.x<w&&fluid(int2(c.x-1,c.y))&&fluid(int2(c.x,c.y)))value=inputU.Load(int3(c,0))-(p(int2(c.x,c.y))-p(int2(c.x-1,c.y)));outputU.Store(c,value);}if(id.x<vw&&id.y<vh){float value=0;if(c.y>0&&c.y<h&&fluid(int2(c.x,c.y-1))&&fluid(int2(c.x,c.y)))value=inputV.Load(int3(c,0))-(p(int2(c.x,c.y))-p(int2(c.x,c.y-1)));else if(c.y==h&&fluid(int2(c.x,h-1)))value=max(inputV.Load(int3(c,0))-(0-p(int2(c.x,h-1))),0);outputV.Store(c,value);}}
