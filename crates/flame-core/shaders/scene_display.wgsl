// Control image only: same ACES fitted transform and sRGB output as Three r185.
@group(0) @binding(0) var scene:texture_2d<f32>;
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.0-1.0,0,1);
}
fn aces(color:vec3f)->vec3f {
    let input=mat3x3f(vec3f(0.59719,0.07600,0.02840),vec3f(0.35458,0.90834,0.13383),vec3f(0.04823,0.01566,0.83777));
    let output=mat3x3f(vec3f(1.60475,-0.10208,-0.00327),vec3f(-0.53108,1.10813,-0.07276),vec3f(-0.07367,-0.00605,1.07602));
    let v=input*(color/0.6);let a=v*(v+0.0245786)-0.000090537;let b=v*(v+0.4329510)*0.983729+0.238081;
    return clamp(output*(a/b),vec3f(0),vec3f(1));
}
@fragment fn display(@builtin(position) pixel:vec4f)->@location(0) vec4f {
    let color=aces(textureLoad(scene,vec2i(pixel.xy),0).rgb);
    return vec4f(select(1.055*pow(color,vec3f(1.0/2.4))-0.055,color*12.92,color<=vec3f(0.0031308)),1);
}
