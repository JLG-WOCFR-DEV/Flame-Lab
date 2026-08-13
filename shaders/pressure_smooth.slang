#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputPressure;
[[vk::binding(2,0)]] Texture2D<float> inputRhs;
[[vk::binding(3,0)]] Texture2D<float> inputSdf;
[[vk::binding(4,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputPressure;
bool fluid(int2 c){uint w,h;inputSdf.GetDimensions(w,h);if(any(c<0)||c.x>=int(w)||c.y>=int(h))return false;return inputSdf.Load(int3(c,0))>=0;}float pressure(int2 c){return inputPressure.Load(int3(c,0));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputPressure.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(!fluid(c)||c.y==int(h)-1){outputPressure.Store(c,0);return;}float sum=0,count=0;int2 offsets[4]={int2(-1,0),int2(1,0),int2(0,-1),int2(0,1)};[unroll]for(int i=0;i<4;i++){int2 n=c+offsets[i];if(n.y>=int(h))count+=1;else if(fluid(n)){sum+=pressure(n);count+=1;}}float cellSize=params.grid.x/float(w);float rhs=inputRhs.Load(int3(c,0));float candidate=(sum-cellSize*cellSize*rhs)/max(count,1.0);outputPressure.Store(c,lerp(pressure(c),candidate,0.82));}
