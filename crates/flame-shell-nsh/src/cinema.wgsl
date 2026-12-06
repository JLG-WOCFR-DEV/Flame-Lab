// Passe post-FX Cinéma + Écrins + Pluie éclairée par la flamme (Metal / wgpu 30).
// Entrée : sortie composée de Flame Core (sRGB). Sortie : swapchain Bgra8Unorm.

struct CinemaUniforms {
    // x = width, y = height, z = time_s, w = cinema_grade (0..1)
    size_time: vec4f,
    // x = halation (0..1), y = ambience (0=studio, 1=lune, 2=pierre, 3=forge), z = rain (0..1), w = vignette (0..1)
    fx: vec4f,
}

@group(0) @binding(0) var<uniform> u: CinemaUniforms;
@group(0) @binding(1) var linear_s: sampler;
@group(0) @binding(2) var source_tex: texture_2d<f32>;

@vertex
fn vs_fullscreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(xy * 2.0 - 1.0, 0.0, 1.0);
}

fn srgb_to_linear(c: vec3f) -> vec3f {
    let lo = c / 12.92;
    let hi = pow(max((c + 0.055) / 1.055, vec3f(0.0)), vec3f(2.4));
    return select(hi, lo, c <= vec3f(0.04045));
}

fn linear_to_srgb(c: vec3f) -> vec3f {
    let clamped = clamp(c, vec3f(0.0), vec3f(1.0));
    let lo = clamped * 12.92;
    let hi = 1.055 * pow(clamped, vec3f(1.0 / 2.4)) - 0.055;
    return select(hi, lo, clamped <= vec3f(0.0031308));
}

// Approximation AgX (inset + sigmoid + outset) préservant l'or/ambre dans les pics HDR.
fn agx_curve(v: vec3f) -> vec3f {
    let inset = mat3x3f(
        vec3f(0.84247906, 0.04232824, 0.04237565),
        vec3f(0.07843360, 0.87846864, 0.07843360),
        vec3f(0.07922375, 0.07916613, 0.87914297),
    );
    let outset = mat3x3f(
        vec3f(1.19687900, -0.05289685, -0.05297163),
        vec3f(-0.09802088, 1.15190313, -0.09804345),
        vec3f(-0.09902975, -0.09896118, 1.15107367),
    );
    var x = inset * max(v, vec3f(1e-6));
    let min_ev = -12.47393;
    let max_ev = 4.026069;
    x = clamp((log2(x) - min_ev) / (max_ev - min_ev), vec3f(0.0), vec3f(1.0));
    let x2 = x * x;
    let x4 = x2 * x2;
    let y = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    let out_lin = clamp(outset * clamp(y, vec3f(0.0), vec3f(1.0)), vec3f(0.0), vec3f(1.0));
    return pow(out_lin, vec3f(2.2));
}

fn hash21(p: vec2f) -> f32 {
    var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
    p3 += vec3f(dot(p3, p3.yzx + vec3f(33.33)));
    return fract((p3.x + p3.y) * p3.z);
}

// Pluie procédurale en 2 plans de profondeur, éclairée par la lueur locale du feu.
fn rain_layer(uv: vec2f, t: f32, cols: f32, speed: f32, slant: f32, seed: f32) -> f32 {
    let p = vec2f(uv.x + uv.y * slant, uv.y);
    let col_id = floor(p.x * cols);
    let col_u = fract(p.x * cols) - 0.5;
    let rnd = hash21(vec2f(col_id, seed));
    let row_y = p.y * 5.0 + t * speed * (0.75 + 0.5 * rnd) + rnd * 17.0;
    let cell_y = fract(row_y);
    let cell_id = floor(row_y);
    let is_drop = step(0.52, hash21(vec2f(col_id, cell_id + seed * 13.0)));
    let streak = smoothstep(0.08, 0.0, abs(col_u)) * smoothstep(0.0, 0.18, cell_y) * smoothstep(0.95, 0.25, cell_y);
    return streak * is_drop;
}

@fragment
fn fs_cinema(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let uv = pixel.xy / max(u.size_time.xy, vec2f(1.0));
    let base_srgb = textureSampleLevel(source_tex, linear_s, uv, 0.0).rgb;
    var lin = srgb_to_linear(base_srgb);

    let grade = u.size_time.w;
    let halation = u.fx.x;
    let ambience = i32(round(u.fx.y));
    let rain = u.fx.z;
    let vignette = u.fx.w;
    let time_s = u.size_time.z;

    // 1. Halation film 35 mm (anneau 8-tap rouge-ambre autour des pics lumineux)
    var fire_glow = vec3f(0.0);
    if halation > 0.01 || rain > 0.01 || ambience > 0 {
        let texel = vec2f(1.0) / max(u.size_time.xy, vec2f(1.0));
        let r1 = texel * 5.5;
        let r2 = texel * 13.0;
        let dirs = array<vec2f, 8>(
            vec2f(1.0, 0.0), vec2f(-1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, -1.0),
            vec2f(0.707, 0.707), vec2f(-0.707, 0.707), vec2f(0.707, -0.707), vec2f(-0.707, -0.707)
        );
        var acc = vec3f(0.0);
        for (var k = 0; k < 8; k++) {
            let s1 = srgb_to_linear(textureSampleLevel(source_tex, linear_s, uv + dirs[k] * r1, 0.0).rgb);
            let s2 = srgb_to_linear(textureSampleLevel(source_tex, linear_s, uv + dirs[k] * r2, 0.0).rgb);
            acc += s1 * 0.65 + s2 * 0.35;
        }
        fire_glow = acc / 8.0;
        let peak = max(fire_glow - vec3f(0.32), vec3f(0.0));
        lin += peak * vec3f(0.68, 0.16, 0.03) * (halation * 0.55);
    }

    // 2. Écrins / Ambiances (injectés dans les zones sombres pour ne jamais délaver la flamme)
    let flame_mask = smoothstep(0.015, 0.22, dot(lin, vec3f(0.2126, 0.7152, 0.0722)));
    let bg_mask = 1.0 - flame_mask;
    if ambience == 1 {
        // Nuit de pleine lune : contre-jour bleu-argenté froid + brume au sol
        let sky_grad = mix(vec3f(0.018, 0.034, 0.072), vec3f(0.004, 0.010, 0.026), smoothstep(0.0, 0.75, uv.y));
        let moon_pos = vec2f(0.78, 0.18);
        let moon_d = length((uv - moon_pos) * vec2f(u.size_time.x / max(u.size_time.y, 1.0), 1.0));
        let moon_halo = exp(-moon_d * 5.2) * vec3f(0.09, 0.14, 0.24);
        let mist = smoothstep(0.55, 1.0, uv.y) * vec3f(0.012, 0.022, 0.038);
        lin += (sky_grad + moon_halo + mist) * bg_mask;
    } else if ambience == 2 {
        // Cheminée / Pierre : âtre sombre texturé + reflets chauds sur pierres au sol
        let brick_uv = uv * vec2f(14.0, 9.0);
        let row = floor(brick_uv.y);
        let stagger = brick_uv.x + (row % 2.0) * 0.5;
        let mortar = smoothstep(0.04, 0.08, fract(stagger)) * smoothstep(0.04, 0.08, fract(brick_uv.y));
        let stone_tone = mix(0.62, 1.0, hash21(vec2f(floor(stagger), row))) * mortar;
        let hearth = smoothstep(0.15, 1.0, uv.y) * stone_tone;
        let warm_bounce = (vec3f(0.042, 0.020, 0.011) + fire_glow * vec3f(0.28, 0.14, 0.06)) * hearth;
        lin += warm_bounce * bg_mask;
    } else if ambience == 3 {
        // Forge industrielle : acier sombre brossé + lueur basse de braises
        let brush = 0.85 + 0.15 * sin(uv.y * 220.0 + hash21(floor(uv * 80.0)) * 6.28);
        let steel = vec3f(0.012, 0.015, 0.020) * brush;
        let forge_floor = smoothstep(0.58, 1.0, uv.y) * (vec3f(0.06, 0.018, 0.005) + fire_glow * 0.22);
        lin += (steel + forge_floor) * bg_mask;
    }

    // 3. Pluie interactive éclairée par la flamme (s'évapore au cœur très chaud)
    if rain > 0.01 {
        let r_near = rain_layer(uv, time_s, 72.0, 3.4, 0.08, 1.7);
        let r_far = rain_layer(uv, time_s, 128.0, 2.2, 0.06, 5.3) * 0.55;
        let drop = (r_near + r_far) * rain;
        let rain_light = vec3f(0.14, 0.20, 0.30) + fire_glow * vec3f(1.8, 1.15, 0.55);
        // Légère évaporation dans le cœur de flamme
        let evap = 1.0 - 0.65 * flame_mask;
        lin += rain_light * drop * evap * 0.45;
    }

    // 4. Courbe AgX cinéma (mélange progressif selon `grade`)
    if grade > 0.01 {
        let boosted = lin * 1.18;
        let agx = agx_curve(boosted);
        lin = mix(lin, agx, grade);
    }

    // 5. Vignettage optique subtil + micro-grain film
    if vignette > 0.01 {
        let d = uv - vec2f(0.5);
        let vig = 1.0 - dot(d, d) * (0.55 * vignette);
        lin *= clamp(vig, 0.45, 1.0);
        let grain = (hash21(pixel.xy + vec2f(fract(time_s) * 127.0, fract(time_s * 1.7) * 311.0)) - 0.5) * 0.012 * grade;
        lin = max(lin + vec3f(grain), vec3f(0.0));
    }

    return vec4f(linear_to_srgb(lin), 1.0);
}
