//! Native specializations share one local RGB source across raymarch and both light grids.
const SPECIES: &str = include_str!("../../shaders/species_emission.wgsl");
const REGIMES: &str = include_str!("../../shaders/flame_regimes.wgsl");

fn local_source(ray: bool, species: bool, strength: f32) -> (String, String) {
    let (params, deficit, weights) = if ray {
        (
            "chroma,heat,soot,reaction,u.r0,u.r1,u.r2.xy,u.blue_color.xyz",
            "textureSampleLevel(velocity_deficit,linear_s,warped,0).a",
            "textureSampleLevel(species,linear_s,warped,0)",
        )
    } else {
        (
            "chroma,cell.y,soot,cell.w,look.emission,look.gas,look.smoke.xy,look.blue_color.xyz",
            "textureLoad(velocity_deficit,p,0).a",
            "textureLoad(species,p,0)",
        )
    };
    if strength == 0. {
        return (
            format!("species_source({params},{weights})"),
            SPECIES.into(),
        );
    }
    let base = format!("regime_source({params},{deficit})");
    let mut definitions = format!("\nconst REGIME_STRENGTH:f32={strength:?};\n{REGIMES}");
    if species {
        definitions.push_str(SPECIES);
        (format!("species_emission({base},{weights})"), definitions)
    } else {
        (base, definitions)
    }
}

pub(super) fn ray_shader(source: String, species: bool, strength: f32) -> String {
    if !species && strength == 0. {
        return source;
    }
    let (emission, definitions) = local_source(true, species, strength);
    let base = "chroma*intensity+blue";
    assert_eq!(source.matches(base).count(), 1);
    source.replace(base, &emission) + &definitions
}

pub(super) fn light_shader(source: &str, species: bool, strength: f32) -> String {
    if !species && strength == 0. {
        return source.into();
    }
    let (emission, definitions) = local_source(false, species, strength);
    let look_tail = "smoke:vec4f }";
    let block_call = "let fire=fire_block(c);";
    assert!(source.contains(look_tail) && source.contains(block_call));
    let native_tail = concat!(
        "smoke:vec4f, detail:vec4f, light_dir:vec4f, ",
        "light_color:vec4f, ambient:vec4f, blue_color:vec4f }"
    );
    source
        .replace(look_tail, native_tail)
        .replace(block_call, "let fire=species_block(c);")
        + &definitions
        + &include_str!("../../shaders/species_light.wgsl").replace("LOCAL_EMISSION", &emission)
}

#[cfg(test)]
mod tests;
