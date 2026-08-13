#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputSdf;
float2 rotatePoint(float2 p,float angle){float c=cos(angle),s=sin(angle);return float2(c*p.x+s*p.y,-s*p.x+c*p.y);}
float roundedBoxSdf(float2 p,float2 halfSize,float radius){float2 q=abs(p)-max(halfSize-radius,0.0);return length(max(q,0.0))+min(max(q.x,q.y),0.0)-radius;}
float sceneSdf(float2 uv){uint mode=uint(max(params.obstacleA.x,0.0)+0.5);if(mode==0)return 1.0;float2 center=params.obstacleA.yz;float size=max(params.obstacleA.w,0.005);float aspect=max(params.obstacleB.x,0.12);float angle=params.obstacleB.y;float roundness=clamp(params.obstacleB.z,0.0,0.95)*size;if(mode==1)return length(uv-center)-size;if(mode==2)return roundedBoxSdf(rotatePoint(uv-center,angle),float2(size,size*aspect),roundness);float2 offset=float2(size*1.55,0);float2 halfSize=float2(size*0.48,size*aspect);return min(roundedBoxSdf(rotatePoint(uv-(center-offset),angle),halfSize,roundness*0.55),roundedBoxSdf(rotatePoint(uv-(center+offset),angle),halfSize,roundness*0.55));}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){
  uint w,h;outputSdf.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;
  // 2×2 analytic supersample inside the cell: sharper obstacle edges on coarse
  // multigrid levels and less staircasing on diagonal baffles.
  float2 inv=1.0/float2(w,h);
  float2 base=(float2(id.xy)+0.5)*inv;
  float2 o=0.25*inv;
  float d=0.25*(
    sceneSdf(base+float2(-o.x,-o.y))+
    sceneSdf(base+float2( o.x,-o.y))+
    sceneSdf(base+float2(-o.x, o.y))+
    sceneSdf(base+float2( o.x, o.y))
  );
  outputSdf.Store(int2(id.xy),d);
}
