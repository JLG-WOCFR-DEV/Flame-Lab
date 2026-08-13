#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float> inputU;
[[vk::binding(2,0)]] Texture2D<float> inputV;
[[vk::binding(3,0)]] Texture2D<float4> inputScalars;
[[vk::binding(4,0)]] Texture2D<float> inputSdf;
[[vk::binding(5,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputU;
[[vk::binding(6,0)]] [[vk::image_format("r32f")]] WTexture2D<float> outputV;
[[vk::binding(7,0)]] [[vk::image_format("rgba16f")]] WTexture2D<float4> outputScalars;
float hash21(float2 p){return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453123);}
float sdfCell(int2 c){int2 size=int2(params.grid.xy);if(any(c<0)||any(c>=size))return 1.0;return inputSdf.Load(int3(c,0));}
bool uBlocked(int2 c){int w=int(params.grid.x),h=int(params.grid.y);if(c.x<=0||c.x>=w||c.y<0||c.y>=h)return true;return faceSolidFromSdf(sdfCell(int2(c.x-1,c.y)),sdfCell(int2(c.x,c.y)));}
bool vBlocked(int2 c){int w=int(params.grid.x),h=int(params.grid.y);if(c.x<0||c.x>=w||c.y<=0)return true;if(c.y>=h)return sdfCell(int2(c.x,h-1))<0;return faceSolidFromSdf(sdfCell(int2(c.x,c.y-1)),sdfCell(int2(c.x,c.y)));}
float sourceMask(float2 uv,float jitter){float width=max(params.emitter.y,0.005);float2 local=float2((uv.x-(params.emitter.x+jitter))/width,(uv.y-0.075)/0.058);float envelope=1-smoothstep(0.55,1,length(local));float pulse=0.88+0.12*sin(params.time.y*19+uv.x*41);return saturate(envelope*pulse);}
float sootPattern(float2 uv){float t=params.time.y;float coarse=0.5+0.5*sin(uv.x*53+t*1.1)*sin(uv.y*29-t*0.47);float detail=0.5+0.5*sin(uv.x*137+uv.y*43-t*1.37);return lerp(0.72,1.18,0.68*coarse+0.32*detail);}
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){int2 c=int2(id.xy);float pulseCell=floor(params.time.y*18);float jitter=(hash21(float2(pulseCell,19.17))-0.5)*params.emitter.y*0.28;uint uw,uh,vw,vh,sw,sh;outputU.GetDimensions(uw,uh);outputV.GetDimensions(vw,vh);outputScalars.GetDimensions(sw,sh);if(id.x<uw&&id.y<uh){float value=inputU.Load(int3(c,0));float2 uv=float2(float(c.x),float(c.y)+0.5)/params.grid.xy;float source=sourceMask(uv,jitter);float lateral=hash21(float2(float(id.x),pulseCell+3.7))-0.5;value=lerp(value,lateral*params.time.z*0.12,clamp(source*(0.42+params.time.x*5),0,0.92));if(uBlocked(c))value=0;outputU.Store(c,value);}if(id.x<vw&&id.y<vh){float value=inputV.Load(int3(c,0));float2 uv=float2(float(c.x)+0.5,float(c.y))/params.grid.xy;float source=sourceMask(uv,jitter);float injectVelocity=params.time.z*(0.86+0.14*sin(params.time.y*19+uv.x*41));value=lerp(value,injectVelocity,clamp(source*(0.42+params.time.x*5),0,0.92));if(vBlocked(c))value=0;if(c.y==int(params.grid.y))value=max(value,0);outputV.Store(c,value);}if(id.x<sw&&id.y<sh){float4 q=inputScalars.Load(int3(c,0));float2 uv=(float2(id.xy)+0.5)/params.grid.xy;float source=sourceMask(uv,jitter);if(sdfCell(c)<0)q=float4(0,0,0,1);else{float sootSource=max(params.numerics.z,0);q.x=clamp(max(q.x,source*params.emitter.z),0,1.5);q.y=clamp(max(q.y,source*params.emitter.w),0,3);q.z=saturate(max(q.z,source*sootSource*sootPattern(uv)));q.w=saturate(lerp(q.w,min(q.w,0.08),source*0.86));}outputScalars.Store(c,q);}}
