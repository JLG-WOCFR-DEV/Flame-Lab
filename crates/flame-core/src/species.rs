//! Native session colours. The RGB tracers mix continuously; white has a short lifetime.
use crate::{
    field::Field,
    pipeline::*,
    recipe::{Brush, Kind},
    sim::VolumetricCore,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Palette {
    Neutral,
    Copper,
    Strontium,
    Potassium,
    Sodium,
    Magnesium,
    Lycopodium,
}

impl Palette {
    fn transient(self) -> bool {
        matches!(self, Self::Magnesium | Self::Lycopodium)
    }
    fn effect(self) -> f32 {
        match self {
            Self::Magnesium => 1.,
            Self::Lycopodium => 2.,
            _ => 0.,
        }
    }

    fn weights(self) -> [f32; 4] {
        match self {
            Self::Neutral => [0.; 4],
            Self::Copper => [0.015, 0.92, 0.065, 0.],
            Self::Strontium => [0.96, 0.025, 0.015, 0.],
            Self::Potassium => [0.38, 0.025, 0.595, 0.],
            Self::Sodium => [0.57, 0.425, 0.005, 0.],
            Self::Magnesium => [0., 0., 0., 1.],
            Self::Lycopodium => [0.82, 0.17, 0.01, 0.],
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Default, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
struct SourceColors {
    weights: [[f32; 4]; 8],
    start: [[u32; 4]; 2],
    effect: [[f32; 4]; 2],
}

// The WGSL uniform ends with the step in its own 16-byte slot.
const STEP_OFFSET: u64 = size_of::<SourceColors>() as u64;

pub(crate) struct Species {
    pub field: Field,
    pub passes: [Compute; 3],
    pub clear: Compute,
    uniform: wgpu::Buffer,
    uploaded: SourceColors,
    selections: BTreeMap<String, (Palette, u32)>,
}

fn fuel_matches<'a>(brushes: impl Iterator<Item = &'a Brush>, id: &str) -> usize {
    brushes
        .filter(|brush| brush.kind == Kind::Fuel && brush.id == id)
        .take(2)
        .count()
}

fn species_module(core: &VolumetricCore, paddle: bool) -> wgpu::ShaderModule {
    let mut source = shader_sources(&core.grid).into_iter().next().unwrap();
    let oxygen = "if u.s2.y>0.0 { result.w=forward.w; }";
    assert_eq!(source.matches(oxygen).count(), 1);
    source = source.replace(oxygen, "");
    source.push_str(include_str!("../shaders/species.wgsl"));
    if paddle {
        source = crate::sim::specialize_paddle_transport(source);
    }
    module(&core.device, "visual species", source)
}
fn species_pass(
    core: &VolumetricCore,
    shader: &wgpu::ShaderModule,
    name: &str,
    entries: &[(u32, wgpu::BindingResource)],
) -> Compute {
    let pipeline = core
        .device
        .create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some(name),
            layout: None,
            module: shader,
            entry_point: Some(name),
            compilation_options: Default::default(),
            cache: None,
        });
    compute(
        &core.device,
        &pipeline,
        entries,
        core.grid.cell_count as u32,
    )
}
fn transport_passes(
    core: &VolumetricCore,
    field: &Field,
    shader: &wgpu::ShaderModule,
    mask: &Field,
    pose: Option<&wgpu::Buffer>,
) -> [Compute; 2] {
    let mut entries = vec![
        (0, buf(&core.sim_uniform)),
        (1, sampler(core.render.linear_sampler())),
        (3, tex(&core.velocity)),
        (4, tex(field)),
        (7, tex(mask)),
        (9, tex(&core.owned[1])),
    ];
    if let Some(pose) = pose {
        entries.push((13, buf(pose)));
    }
    let forward = species_pass(core, shader, "advect", &entries);
    entries.retain(|(binding, _)| *binding != 9);
    entries.extend([(5, tex(&core.owned[1])), (9, tex(&core.owned[2]))]);
    let correct = species_pass(core, shader, "maccormack", &entries);
    [forward, correct]
}
impl Species {
    pub fn paddle_transport(
        &self,
        core: &VolumetricCore,
        mask: &Field,
        pose: &wgpu::Buffer,
    ) -> [Compute; 2] {
        let shader = species_module(core, true);
        transport_passes(core, &self.field, &shader, mask, Some(pose))
    }
    pub fn new(core: &VolumetricCore) -> Self {
        let device = &core.device;
        let grid = &core.grid;
        let sim = &core.sim_uniform;
        let field = Field::new(
            device,
            "visual species",
            grid.dims,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureDimension::D3,
            true,
        );
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("source colours"),
            size: STEP_OFFSET + 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let shader = species_module(core, false);
        let pass = |name, entries: &[(u32, wgpu::BindingResource)]| {
            species_pass(core, &shader, name, entries)
        };
        let [forward, correct] = transport_passes(core, &field, &shader, &core.mask, None);
        let inject = pass(
            "inject_species",
            &[
                (0, buf(sim)),
                (4, tex(&core.owned[2])),
                (7, tex(&core.mask)),
                (9, tex(&field)),
                (15, buf(&uniform)),
            ],
        );
        let clear = pass("clear_v", &[(9, tex(&field))]);
        Self {
            field,
            uniform,
            uploaded: Default::default(),
            passes: [forward, correct, inject],
            clear,
            selections: Default::default(),
        }
    }

    pub fn sync<'a>(
        &mut self,
        queue: &wgpu::Queue,
        brushes: impl Iterator<Item = &'a Brush> + Clone,
    ) {
        let mut data = SourceColors::default();
        for (i, b) in brushes.clone().take(8).enumerate() {
            if b.kind == Kind::Fuel
                && let Some((palette, start)) = self.selections.get(&b.id)
                && fuel_matches(brushes.clone(), &b.id) == 1
            {
                data.weights[i] = palette.weights();
                data.start[i / 4][i % 4] = *start;
                data.effect[i / 4][i % 4] = palette.effect();
            }
        }
        if self.uploaded != data {
            self.uploaded = data;
            queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&data));
        }
    }
    pub fn write_step(&self, queue: &wgpu::Queue, step: u32) {
        queue.write_buffer(&self.uniform, STEP_OFFSET, bytemuck::bytes_of(&step));
    }
    pub fn reset_events(&mut self) {
        self.selections
            .retain(|_, (palette, _)| !palette.transient());
    }
}
impl Drop for Species {
    fn drop(&mut self) {
        self.field.texture.destroy();
        self.uniform.destroy();
    }
}
impl VolumetricCore {
    pub fn source_palettes(&self) -> impl Iterator<Item = (&str, Palette)> {
        let field = self.species();
        let sources = self.recipe.brushes.iter().chain(&self.tool_brushes);
        sources
            .clone()
            .filter(move |b| {
                field.is_some() && b.kind == Kind::Fuel && fuel_matches(sources.clone(), &b.id) == 1
            })
            .map(move |b| {
                let color = field.and_then(|s| s.selections.get(&b.id)).map_or(
                    Palette::Neutral,
                    |(p, start)| {
                        if p.transient() && self.step_count.wrapping_sub(*start) >= 30 {
                            Palette::Neutral
                        } else {
                            *p
                        }
                    },
                );
                (b.id.as_str(), color)
            })
    }
    pub(crate) fn session_palettes(&self) -> Vec<(String, Palette)> {
        self.species()
            .into_iter()
            .flat_map(|field| &field.selections)
            .filter(|(_, (palette, _))| !palette.transient())
            .map(|(id, (palette, _))| (id.clone(), *palette))
            .collect()
    }
    pub(crate) fn restore_palettes(&mut self, values: &[(String, Palette)]) {
        if let Some(field) = self.native.as_mut().and_then(|n| n.species.as_mut()) {
            // Studio tools may be absent until the next brush upload.
            field.selections.extend(
                values
                    .iter()
                    .map(|(id, palette)| (id.clone(), (*palette, 0))),
            );
            field.sync(
                &self.queue,
                self.recipe.brushes.iter().chain(&self.tool_brushes),
            );
        }
    }
    pub fn set_source_palette(&mut self, id: &str, palette: Palette) -> Result<(), String> {
        let field = self
            .native
            .as_mut()
            .and_then(|n| n.species.as_mut())
            .ok_or("Champ d’espèces inactif")?;
        let sources = self.recipe.brushes.iter().chain(&self.tool_brushes);
        match fuel_matches(sources.clone(), id) {
            0 => return Err("Foyer inconnu".into()),
            1 => {}
            _ => return Err(format!("Identifiant de foyer ambigu : {id}")),
        }
        field.selections.retain(|id, (palette, _)| {
            !palette.transient() || sources.clone().any(|brush| &brush.id == id)
        });
        if palette == Palette::Neutral {
            field.selections.remove(id);
        } else {
            field
                .selections
                .insert(id.into(), (palette, self.step_count));
        }
        field.sync(&self.queue, sources);
        Ok(())
    }
}

const EMISSION: &str = include_str!("../shaders/species_emission.wgsl");
pub(crate) fn ray_shader(mut source: String) -> String {
    let base = "chroma*intensity+blue";
    assert_eq!(source.matches(base).count(), 1);
    source = source.replace(
        base,
        "species_source(chroma,heat,soot,reaction,u.r0,u.r1,u.r2.xy,u.blue_color.xyz,textureSampleLevel(species,linear_s,warped,0))",
    );
    source.push_str(EMISSION);
    source
}
pub(crate) fn light_shader(source: &str) -> String {
    let look_tail = "smoke:vec4f }";
    let block_call = "let fire=fire_block(c);";
    assert!(source.contains(look_tail) && source.contains(block_call));
    let native_tail = concat!(
        "smoke:vec4f, detail:vec4f, light_dir:vec4f, ",
        "light_color:vec4f, ambient:vec4f, blue_color:vec4f }"
    );
    let mut shader = source
        .replace(look_tail, native_tail)
        .replace(block_call, "let fire=species_block(c);");
    shader.push_str(EMISSION);
    shader.push_str(include_str!("../shaders/species_light.wgsl"));
    shader
}

#[cfg(test)]
mod tests;
