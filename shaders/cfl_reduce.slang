#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputMaximum;
[[vk::binding(2,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputMaximum;
float loadMaximum(int2 c){uint w,h;inputMaximum.GetDimensions(w,h);if(any(c<0)||c.x>=int(w)||c.y>=int(h))return 0;return inputMaximum.Load(int3(c,0));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputMaximum.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 start=int2(id.xy)*4;float maximum=0;[unroll]for(int y=0;y<4;y++)[unroll]for(int x=0;x<4;x++)maximum=max(maximum,loadMaximum(start+int2(x,y)));outputMaximum.Store(int2(id.xy),maximum);}
