#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> finePressure;
[[vk::binding(2,0)]] Texture2D<float> fineRhs;
[[vk::binding(3,0)]] Texture2D<float> fineSdf;
[[vk::binding(4,0)]] Texture2D<float> coarseSdf;
[[vk::binding(5,0)]] [[vk::image_format("r32f")]] WTexture2D<float> coarseRhs;
bool fineFluid(int2 c){uint w,h;fineSdf.GetDimensions(w,h);if(any(c<0)||c.x>=int(w)||c.y>=int(h))return false;return fineSdf.Load(int3(c,0))>=0;}float residual(int2 c){uint w,h;finePressure.GetDimensions(w,h);if(!fineFluid(c)||c.y==int(h)-1)return 0;float sum=0,count=0;int2 offsets[4]={int2(-1,0),int2(1,0),int2(0,-1),int2(0,1)};[unroll]for(int i=0;i<4;i++){int2 n=c+offsets[i];if(n.y>=int(h))count+=1;else if(fineFluid(n)){sum+=finePressure.Load(int3(n,0));count+=1;}}float cellSize=params.grid.x/float(w);float a=(sum-count*finePressure.Load(int3(c,0)))/(cellSize*cellSize);return fineRhs.Load(int3(c,0))-a;}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;coarseRhs.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(coarseSdf.Load(int3(c,0))<0||c.y==int(h)-1){coarseRhs.Store(c,0);return;}int2 base=c*2;float sum=0,weight=0;[unroll]for(int y=0;y<2;y++)[unroll]for(int x=0;x<2;x++){int2 f=base+int2(x,y);if(fineFluid(f)){sum+=residual(f);weight+=1;}}coarseRhs.Store(c,sum/max(weight,1.0));}
