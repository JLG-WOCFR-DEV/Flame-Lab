#include "common.slang"
[[vk::binding(0,0)]] ConstantBuffer<SimulationParams> params;
[[vk::binding(1,0)]] Texture2D<float4> inputScalars;
[[vk::binding(2,0)]] Texture2D<float> inputSdf;
[[vk::binding(3,0)]] Texture2D<float> cflMaximum;
[[vk::binding(4,0)]] [[vk::image_format("rgba16f")]] WTexture2D<float4> outputScalars;
[shader("compute")][numthreads(8,8,1)]
void computeMain(uint3 id:SV_DispatchThreadID){uint w,h;outputScalars.GetDimensions(w,h);if(id.x>=w||id.y>=h)return;int2 c=int2(id.xy);if(inputSdf.Load(int3(c,0))<0){outputScalars.Store(c,float4(0,0,0,1));return;}float4 q=inputScalars.Load(int3(c,0));float fuel=max(q.x,0),temperature=max(q.y,0),soot=max(q.z,0),oxygen=saturate(q.w);float dt=effectiveDt(cflMaximum,params);float ignition=smoothstep(0.1,0.34,temperature);float available=min(fuel,oxygen);float reacted=min(available,available*(1-exp(-max(params.chemistry.x,0)*ignition*dt)));fuel-=reacted;oxygen-=reacted;temperature+=reacted*max(params.chemistry.y,0);float richness=fuel/max(oxygen+0.04,0.04);soot+=reacted*lerp(0.08,0.55,smoothstep(0.65,2.4,richness));float cooling=max(params.chemistry.z,0);temperature=max(temperature-cooling*temperature*dt-cooling*0.035*pow(temperature,4)*dt,0);soot*=exp(-(0.045+0.25*oxygen*ignition)*dt);oxygen=lerp(oxygen,1.0,1-exp(-0.035*dt));outputScalars.Store(c,float4(clamp(fuel,0,1.5),clamp(temperature,0,3),saturate(soot),saturate(oxygen)));}
