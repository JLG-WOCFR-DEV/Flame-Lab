//! General visual solver; C41 delegates rendering without changing the solver schedule.
//! Timestamp and image readbacks are explicit bench operations, outside frame().
use crate::cpu::hierarchy;
use crate::{
    context::*,
    field::{Field, Pressure},
    grid::{Grid, Tier},
    pipeline::*,
    recipe::{self, Brush, Recipe},
};
use wgpu::util::DeviceExt;

pub const SIMULATION_DT: f64 = 1.0 / 60.0;
pub const MAX_SUBSTEPS: u32 = 2;
pub const WIDTH: u32 = 1280;
pub const HEIGHT: u32 = 900;
/// C56 bench-only submission boundaries; every mode encodes the same commands in the same order.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SubmitMode {
    /// Unchanged: frame() always writes `sim_uniform`; scene and volume share one submission.
    #[default]
    Base,
    /// A frame without a step skips the `sim_uniform` write (only the simulation reads it,
    /// and the next step rewrites the same bytes before its dispatch).
    Uniform,
    /// `Uniform`, and the scene (with the simulation when frame() steps) submits before the volume passes.
    Split,
}
impl SubmitMode {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value {
            "base" => Ok(Self::Base),
            "uniform" => Ok(Self::Uniform),
            "split" => Ok(Self::Split),
            other => Err(format!("Mode de soumission inconnu : {other}")),
        }
    }
}
#[cfg(target_arch = "wasm32")]
pub use VolumetricCore as Core;
#[cfg(not(target_arch = "wasm32"))]
mod basic;
#[cfg(not(target_arch = "wasm32"))]
pub use basic::{Core, export_clip_frame, export_copy, export_photo};

pub struct VolumetricCore {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub scalars: Field,
    pub velocity: Field,
    pub(crate) mask: Field,
    pub grid: Grid,
    pub(crate) recipe: Recipe,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) cabin: Option<crate::cabin::CabinGpu>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) native: Option<NativeVolume>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) render_overrides: serde_json::Map<String, serde_json::Value>,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) decor_override: Option<crate::render::decor_light::DecorLightMode>,
    output_format: wgpu::TextureFormat,
    accumulator: f64,
    pub render: crate::render::Render,
    pub scene: Option<crate::scene::CoreScene>,
    pub(crate) owned: Vec<Field>,
    pub(crate) pressure: Vec<Pressure>,
    pub(crate) sim_uniform: wgpu::Buffer,
    native_uniform: Option<wgpu::Buffer>,
    simulation: Vec<Compute>,
    alternate_reaction: Option<Compute>,
    clear: Vec<Compute>,
    pub timestamps: Timestamps,
    pub step_count: u32,
    pub render_count: u32,
    pub(crate) disposed: bool,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) paddle: Option<crate::bar::Paddle>,
    #[cfg(not(target_arch = "wasm32"))]
    external_mask: basic::ExternalMask,
    #[cfg(not(target_arch = "wasm32"))]
    coals: Option<crate::coals::CoalBed>,
    #[cfg(not(target_arch = "wasm32"))]
    watering: Option<crate::water::Watering>,
    pub(crate) tool_brushes: Vec<Brush>,
    #[cfg(not(target_arch = "wasm32"))]
    spells: crate::session::SpellBook,
    #[cfg(not(target_arch = "wasm32"))]
    spell_input: Option<Vec<Brush>>,
    pub(crate) pressure_cycles: u32,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) quality: Option<crate::render::profiles::AdaptiveProfile>,
    pub submit_mode: SubmitMode,
}
impl VolumetricCore {
    pub fn new(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
    ) -> Self {
        Self::for_recipe(device, queue, output_format, "bois", Tier::M).expect("default recipe")
    }
    pub fn for_recipe(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
        id: &str,
        tier: Tier,
    ) -> Result<Self, String> {
        let recipe = recipe::get(id)?;
        let grid = recipe.grid(tier);
        let core = Self::with_grid(device, queue, output_format, recipe, grid)?;
        core.with_recipe_scene()
    }
    fn with_recipe_scene(mut self) -> Result<Self, String> {
        self.scene = Some(crate::scene::CoreScene::new(
            &self.device,
            &self.queue,
            &self.recipe.id,
            self.render.size(),
        )?);
        self.bind_scene()?;
        Ok(self)
    }
    /// Explicit dimensions for the parity bench; validated before GPU allocation.
    pub fn with_grid(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output_format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
    ) -> Result<Self, String> {
        recipe.validate()?;
        crate::render::Render::validate_recipe(&recipe)?;
        let checked = Grid::with_dims(grid.tier, recipe.world_height, grid.dims)?;
        if checked.cell_count != grid.cell_count
            || checked.world_size != grid.world_size
            || checked.cell_size != grid.cell_size
        {
            return Err("Grille incohérente".into());
        }
        let d = grid.dims;
        if d.iter()
            .any(|n| *n > device.limits().max_texture_dimension_3d)
        {
            return Err("Limite texture 3D".into());
        }
        let fields = crate::field::SimFields::new(&device, &queue, &recipe, &grid);
        let u = recipe::uniforms(&recipe, &grid);
        let ub = |name| {
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(name),
                contents: bytemuck::cast_slice(&u),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            })
        };
        let sim_uniform = ub("simulation parameters");
        let linear = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("linear clamp"),
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let repeat = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("linear repeat"),
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let native_uniform = recipe.native.as_ref().map(|options| {
            // A recipe with analytic obstacles may use the general stencil even if its
            // raster is empty. A replacement mask below checks the actual union.
            let mut values = vec![f32::from(recipe.solids.is_empty()), 0., 0., 0.];
            values.extend(options.profiles.iter().flatten());
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("native pressure and fuel profiles"),
                contents: bytemuck::cast_slice(&values),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            })
        });
        let pipelines = registry(&device, &grid, native_uniform.is_some());
        let (mut simulation, clear, mut alternate_reaction) = simulation_passes(
            &device,
            &pipelines,
            &grid,
            &sim_uniform,
            &fields,
            [&linear, &repeat],
            native_uniform.as_ref(),
        );
        if let Some(alternate) = &mut alternate_reaction
            && recipe.uses_native_reaction()
        {
            std::mem::swap(&mut simulation[REACTION_PASS], alternate);
        }
        let render = crate::render::Render::new(
            &device,
            &queue,
            &recipe,
            &grid,
            output_format,
            crate::render::RenderInputs {
                fields: &fields,
                linear: &linear,
                repeat: &repeat,
            },
        )?;
        let crate::field::SimFields {
            velocity,
            vel_b,
            scalars,
            scal_b,
            scal_c,
            curl,
            mask,
            noise,
            pressure,
        } = fields;
        let timestamps = Timestamps::new(&device);
        Ok(Self {
            grid,
            recipe,
            output_format,
            #[cfg(not(target_arch = "wasm32"))]
            cabin: None,
            #[cfg(not(target_arch = "wasm32"))]
            native: None,
            #[cfg(not(target_arch = "wasm32"))]
            render_overrides: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            decor_override: None,
            accumulator: 0.0,
            velocity,
            mask,
            device,
            queue,
            scalars,
            render,
            scene: None,
            #[cfg(not(target_arch = "wasm32"))]
            coals: None,
            #[cfg(not(target_arch = "wasm32"))]
            watering: None,
            tool_brushes: Vec::new(),
            pressure_cycles: 1,
            #[cfg(not(target_arch = "wasm32"))]
            quality: None,
            owned: vec![vel_b, scal_b, scal_c, curl, noise],
            pressure,
            sim_uniform,
            native_uniform,
            simulation,
            alternate_reaction,
            clear,
            timestamps,
            step_count: 0,
            #[cfg(not(target_arch = "wasm32"))]
            spells: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            spell_input: None,
            render_count: 0,
            disposed: false,
            #[cfg(not(target_arch = "wasm32"))]
            paddle: None,
            #[cfg(not(target_arch = "wasm32"))]
            external_mask: Default::default(),
            submit_mode: SubmitMode::Base,
        })
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn native_grid_options(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
        species: bool,
    ) -> Result<Self, String> {
        let mut core = Self::with_grid(device, queue, format, recipe, grid)?;
        core.render.enable_temporal_reprojection(&core.device);
        if core.recipe.id == "cabane" {
            let cabin = crate::cabin::CabinGpu::new(
                &core.device,
                (&core.grid, &core.recipe.solids),
                &core.sim_uniform,
                &core.mask,
                &core.scalars,
                &core.pressure,
            )?;
            core.simulation[REACTION_PASS] = cabin.reaction(
                &core.device,
                &core.grid,
                &core.sim_uniform,
                core.native_uniform.as_ref(),
                [
                    &core.owned[2],
                    &core.pressure[0].solid,
                    &core.owned[4],
                    &core.scalars,
                ],
            );
            core.alternate_reaction = None;
            core.cabin = Some(cabin);
        }
        if core.recipe.id == "brasier"
            && let Some(bed) = core.recipe.brushes.first().filter(|b| b.id == "nappe")
        {
            core.coals = Some(crate::coals::CoalBed::new(&core.device, bed));
        }
        core.native = Some(NativeVolume::new(&mut core, species)?);
        if core.recipe.id == "bois" {
            core.set_ember_rate(crate::cpu::embers::BOIS_RATE)?;
        } else if core.recipe.id == "cabane" {
            core.set_ember_rate(420.)?;
        }
        Ok(core)
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub fn set_ember_rate(&mut self, rate: f64) -> Result<(), String> {
        self.render.set_ember_rate(
            &self.device,
            &self.velocity,
            &self.recipe.brushes,
            rate,
            self.cabin.as_ref(),
        )
    }
    pub fn recipe_id(&self) -> &str {
        &self.recipe.id
    }
    pub fn dispatches_per_step(&self) -> usize {
        let solver = 7 + (self.simulation.len() - 7) * self.pressure_cycles as usize;
        #[cfg(not(target_arch = "wasm32"))]
        let solver = solver
            + usize::from(self.render.ember_capacity() > 0)
            + self.native_transport_dispatches()
            + self.cabin.as_ref().map_or(0, |_| {
                1 + if self.step_count > 0 && self.step_count.is_multiple_of(60) {
                    2 + self.pressure.len()
                } else {
                    0
                }
            });
        solver
    }
    #[cfg(not(target_arch = "wasm32"))]
    /// Hold the watering can at a world-space point. Passing None releases it.
    pub fn water_at(&mut self, point: Option<[f64; 3]>) -> Result<(), String> {
        let Some(water) = self.native_watering(point)? else {
            return Ok(());
        };
        let can = &mut water.can;
        can.held = point.is_some();
        if let Some(p) = point {
            can.point = p;
        }
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn brasier_tools(
        &mut self,
        point: Option<[f64; 3]>,
    ) -> Result<Option<&mut crate::water::Watering>, String> {
        let active = point.is_some();
        if point.is_some_and(|p| !p.iter().all(|v| (*v as f32).is_finite())) {
            return Err("Point non fini".into());
        }
        if self.disposed
            || self.recipe.id != "brasier"
            || !self
                .recipe
                .brushes
                .first()
                .is_some_and(|b| b.id == "nappe" && b.shape == recipe::Shape::Box)
        {
            return Err("Brasier natif actif requis".into());
        }
        if self.watering.is_none() {
            if !active {
                return Ok(None);
            }
            let gpu = crate::water::Watering::new(self);
            self.watering = Some(gpu);
        }
        Ok(self.watering.as_mut())
    }
    #[cfg(not(target_arch = "wasm32"))]
    /// Hold the bellows at a world-space point along the camera forward vector.
    pub fn blow_at(&mut self, point: Option<[f64; 3]>, forward: [f64; 3]) -> Result<(), String> {
        if !forward.iter().all(|v| (*v as f32).is_finite()) {
            return Err("Direction non finie".into());
        }
        let Some(water) = self.native_watering(point)? else {
            return Ok(());
        };
        water.bellows.held = point.is_some();
        if let Some(p) = point {
            let len = forward[0].hypot(forward[1]).hypot(forward[2]);
            let (x, z) = if len == 0. {
                (0., -1.)
            } else {
                (forward[0] / len, forward[2] / len)
            };
            let norm = x.hypot(0.15).hypot(z);
            water.bellows.point = p;
            water.bellows.direction = [x / norm, 0.15 / norm, z / norm];
        }
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub fn bed_steam(&self) -> &[crate::water::Steam] {
        self.watering
            .as_ref()
            .map_or(&[], |water| water.wet.steam.as_slice())
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn step_water(&mut self) {
        let Some(water) = self.watering.as_mut().filter(|w| !w.studio_brushes) else {
            return self.step_studio_water();
        };
        let source = &self.recipe.brushes[0];
        let h = self.recipe.world_height;
        let room = crate::cpu::brushes::MAX_BRUSHES - self.recipe.brushes.len();
        let wind = water
            .bellows
            .jet(source, h, SIMULATION_DT)
            .filter(|_| water.external_tools.len() < room);
        let jet = water
            .can
            .jet(source, h, SIMULATION_DT)
            .filter(|_| water.external_tools.len() + usize::from(wind.is_some()) < room);
        let mut impacts = Vec::new();
        let intercepted = self
            .paddle
            .as_mut()
            .is_some_and(|p| p.runoff(jet.as_ref(), source, h, &mut impacts));
        if !intercepted && let Some(j) = &jet {
            impacts.insert(0, j.clone());
        }
        if !intercepted && let Some(w) = &wind {
            impacts.insert(0, w.clone());
        }
        if water.wet.water(
            source,
            &impacts,
            h,
            SIMULATION_DT,
            f64::from(self.step_count) * SIMULATION_DT,
        ) {
            self.queue.write_texture(
                water.bed.as_image_copy(),
                &water.wet.bed,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(16),
                    rows_per_image: None,
                },
                water.bed.size(),
            );
        }
        if wind.is_some()
            || jet.is_some()
            || self
                .tool_brushes
                .iter()
                .any(|b| b.id == "outil-eau" || b.id == "outil-souffle")
        {
            let mut tools = water.external_tools.clone();
            tools.extend(wind);
            if !intercepted {
                tools.extend(jet.iter().cloned());
            }
            self.upload_tool_brushes(&tools)
                .expect("validated watering brush");
            if intercepted {
                self.tool_brushes.extend(jet);
            }
        }
    }
    pub fn set_tool_brushes(&mut self, tools: &[Brush]) -> Result<(), String> {
        self.upload_tool_brushes(tools)?;
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(input) = &mut self.spell_input {
            input.clear();
            input.extend_from_slice(tools);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(water) = &mut self.watering {
            water.external_tools.clone_from(&self.tool_brushes);
        }
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn cast_spell(
        &mut self,
        id: crate::session::SpellId,
        aim: crate::session::SpellAim,
    ) -> Result<(), String> {
        if self.disposed || self.recipe.id != "arene" {
            return Err("Commande de sort réservée à l’Arène native.".into());
        }
        let min = self.grid.origin();
        self.spells.cast(
            id,
            aim,
            self.step_count.into(),
            crate::cpu::brushes::MAX_BRUSHES - self.recipe.brushes.len(),
            crate::session::SpellSpace {
                min,
                max: std::array::from_fn(|i| min[i] + self.grid.world_size[i]),
                solids: &self.recipe.solids,
            },
            SIMULATION_DT,
        )?;
        self.spell_input
            .get_or_insert_with(|| self.tool_brushes.clone());
        Ok(())
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn step_spells(&mut self) {
        if let Some(input) = &self.spell_input {
            let mut active = Vec::new();
            self.spells.sample(self.step_count.into(), &mut active);
            let finished = active.is_empty();
            active.extend(input.iter().cloned());
            self.upload_tool_brushes(&active)
                .expect("brosses de sort validées");
            if finished {
                self.spell_input = None;
            }
        }
    }

    fn upload_tool_brushes(&mut self, tools: &[Brush]) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        let room = crate::cpu::brushes::MAX_BRUSHES - self.recipe.brushes.len();
        let mut combined = self.recipe.brushes.clone();
        combined.extend(tools.iter().take(room).cloned());
        let packed = crate::cpu::brushes::pack(&combined, SIMULATION_DT)?;
        self.queue
            .write_buffer(&self.sim_uniform, 22 * 16, bytemuck::cast_slice(&packed));
        #[cfg(not(target_arch = "wasm32"))]
        self.sync_source_colors(&combined);
        self.tool_brushes = tools.iter().take(room).cloned().collect();
        Ok(())
    }
    /// Structural upload, max-unioned with analytic recipe solids. Empty clears external obstacles.
    pub fn set_obstacle_mask(&mut self, mask: &[u8]) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        if !mask.is_empty() && mask.len() != self.grid.cell_count {
            return Err("Taille du masque obstacle invalide".into());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.external_mask = basic::ExternalMask::interactive(mask);
        }
        self.upload_obstacles(mask)
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn refresh_paddle_mask(&mut self) -> Result<(), String> {
        self.upload_obstacles(self.external_mask.cells())
    }
    fn upload_obstacles(&self, mask: &[u8]) -> Result<(), String> {
        let mut merged = crate::cpu::brushes::rasterize(&self.grid, &self.recipe.solids);
        for (a, b) in merged.iter_mut().zip(mask) {
            *a = (*a).max(*b);
        }
        #[cfg(not(target_arch = "wasm32"))]
        let static_solid = self.paddle.as_ref().map(|_| {
            merged
                .iter()
                .map(|v| f32::from(*v > 127))
                .collect::<Vec<_>>()
        });
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(paddle) = &self.paddle {
            paddle.static_mask.upload(&self.queue, &merged, 1);
            paddle.pose.mask(&self.grid, &mut merged);
        }
        if let Some(buffer) = &self.native_uniform {
            let empty = f32::from(merged.iter().all(|v| *v == 0));
            self.queue
                .write_buffer(buffer, 0, bytemuck::bytes_of(&empty));
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(cabin) = &self.cabin {
            cabin.external(&self.queue, mask);
            let mut encoder = self.device.create_command_encoder(&Default::default());
            cabin.mask(&mut encoder, &self.mask);
            self.queue.submit([encoder.finish()]);
            return Ok(());
        }
        self.mask.upload(&self.queue, &merged, 1);
        let solid = merged
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect::<Vec<_>>();
        #[cfg(not(target_arch = "wasm32"))]
        let base = static_solid.as_deref().unwrap_or(&solid);
        #[cfg(target_arch = "wasm32")]
        let base = &solid;
        let levels = hierarchy(self.grid.dims.map(|v| v as usize), base);
        #[cfg(not(target_arch = "wasm32"))]
        let levels = if let Some(paddle) = &self.paddle {
            let mut levels = levels;
            levels[0].solid.copy_from_slice(&solid);
            for (index, level) in levels.iter_mut().enumerate().skip(1) {
                paddle.pose.cover_coarse(&self.grid, index, level);
                paddle.pressure_weights[index - 1].upload(
                    &self.queue,
                    bytemuck::cast_slice(level.paddle_weights.as_ref().unwrap()),
                    4,
                );
            }
            levels
        } else {
            levels
        };
        for (gpu, cpu) in self.pressure.iter().zip(levels) {
            gpu.solid
                .upload(&self.queue, bytemuck::cast_slice(&cpu.solid), 4);
        }
        Ok(())
    }
    /// Build before swapping; keep the same device/queue. Recipe/tier changes discard tool and obstacle state.
    pub fn reconfigure(&mut self, id: &str, tier: Tier) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        #[cfg(not(target_arch = "wasm32"))]
        let recipe = {
            let mut selected = if self.native.is_some() || self.render.native_look().is_some() {
                recipe::native(id)?
            } else {
                recipe::get(id)?
            };
            if self.recipe.native.is_some() {
                selected.select_native(&serde_json::Value::Null)?;
            }
            selected
        };
        #[cfg(target_arch = "wasm32")]
        let recipe = recipe::get(id)?;
        let mut replacement = Self::allocate_recipe(
            self.device.clone(),
            self.queue.clone(),
            self.output_format,
            recipe,
            tier,
            #[cfg(not(target_arch = "wasm32"))]
            self.native.is_some(),
        )?;
        // A recipe default belongs to that recipe. Explicit overrides and
        // existing C138 field selection on other recipes follow the host.
        #[cfg(not(target_arch = "wasm32"))]
        {
            use crate::render::decor_light::DecorLightMode;
            if let Some(mode) = self.decor_override {
                replacement.apply_decor_light(mode)?;
            } else if self.decor_light().is_some()
                && !matches!(self.recipe.id.as_str(), "couloir" | "festival" | "arene")
            {
                replacement.apply_decor_light(DecorLightMode::Field)?;
            }
            self.restore_render_options(&mut replacement);
        }
        // C139: replay the haze request; strength follows the new recipe.
        #[cfg(not(target_arch = "wasm32"))]
        if let Some((profile, mode, reduced)) = self.heat_haze_request() {
            replacement.set_heat_haze_profile(&profile, mode.as_deref(), reduced)?;
        }
        let [width, height] = self.render.size();
        replacement.resize(width, height)?;
        replacement
            .render
            .set_framing_offset(self.render.camera().framing_offset);
        if id == self.recipe.id {
            replacement
                .render
                .set_camera_pose(self.render.camera().pose.clone())?;
        }
        replacement.reset();
        replacement.submit_mode = self.submit_mode;
        std::mem::swap(self, &mut replacement);
        Ok(())
    }
    fn allocate_recipe(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        recipe: Recipe,
        tier: Tier,
        #[cfg(not(target_arch = "wasm32"))] native_embers: bool,
    ) -> Result<Self, String> {
        let grid = recipe.grid(tier);
        #[cfg(target_arch = "wasm32")]
        let replacement =
            Self::with_grid(device, queue, format, recipe, grid)?.with_recipe_scene()?;
        #[cfg(not(target_arch = "wasm32"))]
        let replacement = if native_embers {
            Self::with_native_grid(device, queue, format, recipe, grid)?
        } else {
            Self::with_grid(device, queue, format, recipe, grid)?
        }
        .with_recipe_scene()?;
        Ok(replacement)
    }
    /// Change the recipe grid without replacing the authored scene. Grid-bound
    /// interactive effects cannot be resampled, so refuse before allocation.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn reconfigure_profile_grid(&mut self, tier: Tier) -> Result<(), String> {
        if self.disposed || self.scene.is_none() {
            return Err("Scène active requise".into());
        }
        if self.grid.tier == tier {
            return Ok(());
        }
        if self.paddle.is_some()
            || self.watering.is_some()
            || self.external_mask.cells().iter().any(|&v| v != 0)
        {
            return Err(
                "Changement de grille indisponible avec palette, eau ou masque actif".into(),
            );
        }
        let recipe = self.recipe.clone();
        let grid = recipe.grid(tier);
        let create = if self.native.is_some() {
            Self::with_native_grid
        } else {
            Self::with_grid
        };
        let mut next = create(
            self.device.clone(),
            self.queue.clone(),
            self.output_format,
            recipe,
            grid,
        )?;
        let [w, h] = self.render.size();
        next.resize(w, h)?;
        next.set_camera_pose(self.get_camera_pose())?;
        next.set_framing_offset(self.render.camera().framing_offset);
        next.set_tool_brushes(self.spell_input.as_deref().unwrap_or(&self.tool_brushes))?;
        next.set_ember_rate(self.render.ember_rate())?;
        next.submit_mode = self.submit_mode;
        next.render_overrides = self.render_overrides.clone();
        self.restore_render_options(&mut next);
        next.reset();

        // Scene colour, depth, meshes and explicit light stay owned by the
        // live scene. Its decor field binds the old grid and must be rebuilt.
        next.scene = self.scene.take();
        if let Err(error) = next.bind_scene() {
            self.scene = next.scene.take();
            self.bind_scene()?;
            return Err(error);
        }
        next.scene.as_mut().unwrap().pass.decor = None;
        std::mem::swap(self, &mut next);
        Ok(())
    }

    /// Fixed-step clock from FlameCore.ts.
    pub fn advance(&mut self, seconds: f64) -> Result<u32, String> {
        if self.disposed || !seconds.is_finite() || seconds < 0.0 {
            return Err("Horloge invalide".into());
        }
        if seconds > 0.25 {
            self.accumulator = 0.0;
            return Ok(0);
        }
        self.accumulator += seconds.min(0.1);
        let mut steps = 0;
        #[cfg(not(target_arch = "wasm32"))]
        let max_substeps = self
            .quality
            .as_ref()
            .map_or(MAX_SUBSTEPS, |q| q.governor.settings.max_substeps);
        #[cfg(target_arch = "wasm32")]
        let max_substeps = MAX_SUBSTEPS;
        while self.accumulator >= SIMULATION_DT && steps < max_substeps {
            self.step();
            self.accumulator -= SIMULATION_DT;
            steps += 1;
        }
        if self.accumulator >= SIMULATION_DT {
            self.accumulator %= SIMULATION_DT;
        }
        Ok(steps)
    }
    /// Simulation only; explicit parity probes need no S1 render.
    pub fn step(&mut self) {
        self.step_with_timestamps(None);
    }
    /// Optional pass writes only: identical step and submission, no diagnostic read.
    pub fn step_with_timestamps(
        &mut self,
        timestamps: Option<wgpu::ComputePassTimestampWrites<'_>>,
    ) {
        assert!(!self.disposed);
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.step_water();
            self.step_spells();
        }
        self.write_simulation_clock();
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.dispatch_simulation(&mut encoder, timestamps);
        #[cfg(not(target_arch = "wasm32"))]
        self.render
            .step_embers(&self.queue, &mut encoder, self.step_count);
        self.queue.submit([encoder.finish()]);
        self.step_count += 1;
    }
    fn write_simulation_clock(&self) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(paddle) = &self.paddle {
            let mut water = [0.0f32; 12];
            if let Some(first) = self
                .tool_brushes
                .iter()
                .find(|b| b.enabled && b.id == "outil-eau")
            {
                let last = self
                    .tool_brushes
                    .iter()
                    .rev()
                    .find(|b| b.enabled && b.id.starts_with("outil-eau-"))
                    .unwrap_or(first);
                water[..3].copy_from_slice(&first.a.map(|v| v as f32));
                water[3] = (first.radius + first.softness) as f32;
                water[4..7].copy_from_slice(&last.b.map(|v| v as f32));
                water[7] = (last.radius + last.softness) as f32;
                water[8] = (first.strength / 7.0).clamp(0.0, 1.0) as f32;
            }
            self.queue
                .write_buffer(&paddle.uniform, 64, bytemuck::cast_slice(&water));
        }
        let dt = SIMULATION_DT as f32;
        self.queue.write_buffer(
            &self.sim_uniform,
            0,
            bytemuck::cast_slice(&[
                self.step_count as f32 * dt,
                dt,
                self.grid.cell_size as f32,
                0.0,
            ]),
        );
        if self.recipe.has_gust() {
            let wind = self
                .recipe
                .wind_at(f64::from(self.step_count) * SIMULATION_DT)
                .map(|v| v as f32);
            self.queue
                .write_buffer(&self.sim_uniform, 6 * 16, bytemuck::cast_slice(&wind));
        }
    }
    fn dispatch(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        passes: &[Compute],
        section: &str,
        query: Option<u32>,
    ) {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some(section),
            timestamp_writes: query.map(|q| self.timestamps.compute_writes(q)),
        });
        for p in passes {
            pass.set_pipeline(&p.pipeline);
            pass.set_bind_group(0, &p.group, &[]);
            pass.dispatch_workgroups(p.count.min(65535), p.count.div_ceil(65535), 1);
        }
    }
    fn dispatch_simulation(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        timestamps: Option<wgpu::ComputePassTimestampWrites<'_>>,
    ) {
        #[cfg(not(target_arch = "wasm32"))]
        self.prepare_native_transport(encoder);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("simulation"),
            timestamp_writes: timestamps,
        });
        let mut encode = |p: &Compute| {
            pass.set_pipeline(&p.pipeline);
            pass.set_bind_group(0, &p.group, &[]);
            pass.dispatch_workgroups(p.count.min(65535), p.count.div_ceil(65535), 1);
        };
        #[cfg(not(target_arch = "wasm32"))]
        self.encode_species(&mut encode);
        encode(&self.simulation[0]);
        let transport = &self.simulation[1..REACTION_PASS];
        #[cfg(not(target_arch = "wasm32"))]
        let transport = self.paddle.as_ref().map_or(transport, |p| &p.wall[3..]);
        for pass in transport {
            encode(pass);
        }
        let reaction = &self.simulation[REACTION_PASS];
        #[cfg(not(target_arch = "wasm32"))]
        let reaction = self
            .watering
            .as_ref()
            .map_or(reaction, |water| &water.reaction);
        encode(reaction);
        #[cfg(not(target_arch = "wasm32"))]
        let wall = self.paddle.as_ref().map(|p| &p.wall);
        #[cfg(target_arch = "wasm32")]
        let wall: Option<&[Compute; 5]> = None;
        for p in wall.map_or(&self.simulation[4..6], |w| &w[..2]) {
            encode(p);
        }
        for _ in 0..self.pressure_cycles {
            for p in self.pressure_cycle() {
                encode(p);
            }
        }
        encode(wall.map_or(self.simulation.last().unwrap(), |w| &w[2]));
        drop(pass);
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(paddle) = &self.paddle {
            self.dispatch(
                encoder,
                std::slice::from_ref(&paddle.compute),
                "palette",
                None,
            );
            encoder.clear_buffer(&paddle.uniform, 48, Some(16));
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn paddle_pressure(&self) -> (Vec<Compute>, Vec<Field>) {
        let weights: Vec<_> = self
            .pressure
            .iter()
            .skip(1)
            .map(|l| {
                Field::new(
                    &self.device,
                    "paddle weighted neighbours",
                    l.dims,
                    wgpu::TextureFormat::R32Float,
                    wgpu::TextureDimension::D3,
                    false,
                )
            })
            .collect();
        let module = module(
            &self.device,
            "paddle coarse pressure",
            PADDLE_PRESSURE.into(),
        );
        let pipeline = |name| {
            self.device
                .create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: Some(name),
                    layout: None,
                    module: &module,
                    entry_point: Some(name),
                    compilation_options: Default::default(),
                    cache: None,
                })
        };
        let smooth = pipeline("jacobi");
        let residual = pipeline("residual");
        let cycle = pressure_schedule(self.pressure.len(), self.grid.coarse_sweeps())
            .into_iter()
            .zip(&self.simulation[6..])
            .map(|((index, pass), base)| {
                let l = &self.pressure[index];
                if index == 0 {
                    return base.clone();
                }
                let (shader, src, dst, weighted) = match pass {
                    PressurePass::Smooth(in_a) => (
                        &smooth,
                        if in_a { &l.a } else { &l.b },
                        if in_a { &l.b } else { &l.a },
                        &weights[index - 1],
                    ),
                    PressurePass::Residual => (&residual, &l.a, &l.b, &l.solid),
                    _ => return base.clone(),
                };
                compute(
                    &self.device,
                    shader,
                    &[
                        (0, buf(&l.uniform)),
                        (1, tex(src)),
                        (2, tex(&l.rhs)),
                        (3, tex(&l.solid)),
                        (5, tex(dst)),
                        (8, tex(weighted)),
                    ],
                    l.dims.iter().product(),
                )
            })
            .collect();
        (cycle, weights)
    }
    fn pressure_cycle(&self) -> &[Compute] {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(paddle) = &self.paddle {
            return &paddle.pressure_cycle;
        }
        &self.simulation[6..self.simulation.len() - 1]
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn paddle_wall(
        &self,
        pose: &wgpu::Buffer,
        static_mask: &Field,
        linear: &wgpu::Sampler,
    ) -> [Compute; 5] {
        // A paddle backtrace tests the continuous blade as well as the static
        // obstacle mask. The two species transport passes use this same
        // specialization. The scalar and species corrections still read their
        // own original and forward fields.
        let source = specialize_paddle_transport(shader_sources(&self.grid)[0].clone());
        let module = module(&self.device, "paroi mobile", source);
        let repeat = self.device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let pass = |name, resources: Vec<(u32, wgpu::BindingResource)>| {
            let mut entries = vec![(0, buf(&self.sim_uniform)), (13, buf(pose))];
            entries.extend(resources);
            let kernel = self
                .device
                .create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: Some(name),
                    layout: None,
                    module: &module,
                    entry_point: Some(name),
                    compilation_options: Default::default(),
                    cache: None,
                });
            compute(&self.device, &kernel, &entries, self.grid.cell_count as u32)
        };
        let [vel_b, scal_b, scal_c, curl, noise] = self.owned.as_slice() else {
            unreachable!()
        };
        [
            pass(
                "velocity_paddle",
                vec![
                    (6, tex(&self.pressure[0].solid)),
                    (14, tex(static_mask)),
                    (1, sampler(linear)),
                    (2, sampler(&repeat)),
                    (3, tex(&self.velocity)),
                    (4, tex(&self.scalars)),
                    (5, tex(curl)),
                    (7, tex(static_mask)),
                    (8, tex(noise)),
                    (9, tex(vel_b)),
                    (11, tex(scal_b)),
                ],
            ),
            pass(
                "divergence_paddle",
                vec![
                    (6, tex(&self.pressure[0].solid)),
                    (14, tex(static_mask)),
                    (3, tex(vel_b)),
                    (4, tex(&self.scalars)),
                    (10, tex(&self.pressure[0].rhs)),
                ],
            ),
            pass(
                "project_paddle",
                vec![
                    (6, tex(&self.pressure[0].solid)),
                    (14, tex(static_mask)),
                    (3, tex(vel_b)),
                    (4, tex(&self.pressure[0].a)),
                    (9, tex(&self.velocity)),
                ],
            ),
            pass(
                "advect_native",
                vec![
                    (1, sampler(linear)),
                    (3, tex(&self.velocity)),
                    (4, tex(&self.scalars)),
                    (5, tex(curl)),
                    (6, tex(&self.pressure[0].solid)),
                    (7, tex(static_mask)),
                    (9, tex(scal_b)),
                ],
            ),
            pass(
                "maccormack",
                vec![
                    (1, sampler(linear)),
                    (3, tex(&self.velocity)),
                    (4, tex(&self.scalars)),
                    (5, tex(scal_b)),
                    (7, tex(static_mask)),
                    (9, tex(scal_c)),
                ],
            ),
        ]
    }
    pub fn set_pressure_cycles(&mut self, cycles: u32) -> Result<(), String> {
        if self.disposed || !(1..=2).contains(&cycles) {
            return Err("Cycles invalides".into());
        }
        self.pressure_cycles = cycles;
        Ok(())
    }
    /// CPU settings only; no field is downloaded by this accessor.
    pub fn settings(&self) -> serde_json::Value {
        serde_json::json!({"combustion":self.recipe.combustion,"flow":self.recipe.flow,"render":self.render.params()})
    }
    /// Raccordement des réglages du studio aux uniformes existants; aucun kernel changé.
    pub fn set_simulation_params(&mut self, patch: &serde_json::Value) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        let next = Self::patched_simulation(&self.recipe, patch)?;
        let u = recipe::uniforms(&next, &self.grid);
        self.queue
            .write_buffer(&self.sim_uniform, 16, bytemuck::cast_slice(&u[4..28]));
        self.queue.write_buffer(
            &self.sim_uniform,
            (recipe::STABILIZER_VEC4 * 16) as u64,
            bytemuck::cast_slice(&recipe::stabilizer_uniforms(&next)),
        );
        if let Some(alternate) = &mut self.alternate_reaction
            && next.uses_native_reaction() != self.recipe.uses_native_reaction()
        {
            std::mem::swap(&mut self.simulation[REACTION_PASS], alternate);
        }
        self.recipe = next;
        Ok(())
    }
    fn patched_simulation(recipe: &Recipe, patch: &serde_json::Value) -> Result<Recipe, String> {
        let mut next = recipe.clone();
        let object = patch.as_object().ok_or("Surcharges invalides")?;
        for (section, values) in object {
            let target = match section.as_str() {
                "combustion" => &mut next.combustion,
                "flow" => &mut next.flow,
                _ => return Err("Section inconnue".into()),
            };
            for (key, value) in values.as_object().ok_or("Surcharge objet requise")? {
                if target.get(key).is_none() {
                    return Err(format!("Paramètre inconnu: {key}"));
                }
                target[key] = value.clone();
            }
        }
        next.validate()?;
        Ok(next)
    }
    pub fn bind_scene(&mut self) -> Result<(), String> {
        #[cfg(not(target_arch = "wasm32"))]
        if self.recipe.id == "couloir" && self.scene.is_some() && self.decor_override.is_none() {
            self.apply_decor_light(crate::render::decor_light::DecorLightMode::Field)?;
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let (Some(scene), Some(cabin)) = (&mut self.scene, &self.cabin) {
            cabin.bind_scene(
                &mut scene.pass,
                &self.device,
                &self.grid,
                &self.sim_uniform,
                &self.owned[4],
            );
        }
        self.bind_scene_targets()?;
        #[cfg(not(target_arch = "wasm32"))]
        if self.native.is_some()
            && matches!(self.recipe.id.as_str(), "festival" | "arene")
            && self.decor_override.is_none()
            && self.scene.is_some()
            && self.decor_light().is_none()
        {
            use crate::render::{decor_light::DecorLightMode, profiles::profile};
            self.apply_decor_light(DecorLightMode::Field)?;
            self.set_decor_light_stride(profile("balanced")?.decor_light_stride)?;
        }
        Ok(())
    }
    pub(crate) fn bind_scene_targets(&mut self) -> Result<(), String> {
        if let Some(scene) = &self.scene {
            self.render
                .set_scene_color(&self.device, Some(scene.pass.color_view()))?;
            self.render
                .set_scene_depth(&self.device, Some(scene.pass.depth_view()))?;
        }
        Ok(())
    }
    /// Complete neutral scene, including the floor/recipe props supplied by the host.
    pub fn set_props(&mut self, props: &[crate::scene::PropMesh]) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        crate::scene::validate_props(props)?;
        if self.scene.is_none() {
            self.scene = Some(crate::scene::CoreScene::new(
                &self.device,
                &self.queue,
                &self.recipe.id,
                self.render.size(),
            )?);
            self.bind_scene()?;
        }
        self.scene.as_mut().unwrap().pass.set_props(props)
    }
    /// Web keeps this estimate in TS; native frames use C42's tested CPU mirror.
    pub fn set_fire_light(&mut self, light: crate::scene::cpu::FireLight) -> Result<(), String> {
        Self::validate_fire_light(&light)?;
        if let Some(scene) = &mut self.scene {
            scene.external_light = Some(light);
        }
        Ok(())
    }
    fn validate_fire_light(light: &crate::scene::cpu::FireLight) -> Result<(), String> {
        if light
            .position
            .iter()
            .chain([&light.intensity])
            .any(|v| !(*v as f32).is_finite())
            || light.intensity < 0.
        {
            return Err("Lumière invalide".into());
        }
        Ok(())
    }
    pub fn reset(&mut self) {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.spells = Default::default();
            if let Some(input) = self.spell_input.take() {
                self.upload_tool_brushes(&input).expect("brosses validées");
            }
        }
        assert!(!self.disposed);
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(quality) = &mut self.quality {
            quality.governor.rearm_retries();
        }
        #[cfg(not(target_arch = "wasm32"))]
        // A strided decor field may still hold the irradiance of the
        // previous run (Arène spells, Festival, Couloir): refresh it now.
        if let Some(field) = self
            .scene
            .as_mut()
            .and_then(|scene| scene.pass.decor.as_mut())
        {
            field.invalidate();
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(native) = &self.native {
            native.reset_bricks(&mut encoder);
            self.reset_native_fields(&mut encoder);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(paddle) = &mut self.paddle {
            paddle.motion_start = None;
            paddle.clear_runoff();
            encoder.clear_buffer(&paddle.heat, 0, None);
            encoder.clear_buffer(&paddle.uniform, 48, Some(16));
        }
        self.dispatch(&mut encoder, &self.clear, "reset", None);
        self.queue.submit([encoder.finish()]);
        #[cfg(not(target_arch = "wasm32"))]
        self.render.reset_embers(&self.queue);
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(water) = self.watering.take() {
            self.set_tool_brushes(&water.external_tools)
                .expect("recipe brushes");
        }
        self.accumulator = 0.0;
        self.step_count = 0;
        self.render_count = 0;
        self.render.reset();
    }
    /// Exactly one 1/60 s step and one render; no map, poll or fence in this method.
    pub fn frame(
        &mut self,
        query_frame: Option<u32>,
        step: bool,
        freeze_jitter: bool,
        target: Option<&wgpu::TextureView>,
    ) {
        assert!(!self.disposed);
        assert!(query_frame.is_none_or(|f| f < MAX_FRAMES));
        let base = query_frame.map(|f| f * QUERIES_PER_FRAME);
        #[cfg(not(target_arch = "wasm32"))]
        if step {
            self.step_water();
            self.step_spells();
        }
        if step || self.submit_mode == SubmitMode::Base {
            self.write_simulation_clock();
        }

        let mut encoder = self.device.create_command_encoder(&Default::default());
        if step {
            self.dispatch_simulation(
                &mut encoder,
                base.map(|q| self.timestamps.compute_writes(q)),
            );
            #[cfg(not(target_arch = "wasm32"))]
            self.render
                .step_embers(&self.queue, &mut encoder, self.step_count);
            self.step_count += 1;
        }
        if let Some(scene) = &mut self.scene {
            scene
                .encode(
                    &mut encoder,
                    self.render.camera(),
                    self.render.params().light_direction,
                    &self.recipe.brushes,
                    &self.tool_brushes,
                    f64::from(self.step_count) * SIMULATION_DT,
                    query_frame,
                )
                .expect("validated scene inputs");
            #[cfg(not(target_arch = "wasm32"))]
            if let Some(paddle) = &mut self.paddle {
                crate::scene::paddle::PaddleDraw::encode(&scene.pass, paddle, &mut encoder);
            }
            #[cfg(not(target_arch = "wasm32"))]
            if let Some(coals) = &mut self.coals {
                coals.encode(
                    &self.queue,
                    &mut encoder,
                    &scene.pass,
                    &self.render,
                    self.watering.as_ref().map(|w| &w.wet),
                    f64::from(self.step_count) * SIMULATION_DT,
                );
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(scene) = &self.scene
            && self.watering.is_some()
        {
            // The TSL scene pass includes water before the volume attenuates the scene colour.
            let color = scene.pass.color_view().clone();
            let depth = scene.pass.depth_view().clone();
            self.draw_water(
                &mut encoder,
                &color,
                wgpu::TextureFormat::Rgba16Float,
                &depth,
            );
        }
        if self.submit_mode == SubmitMode::Split {
            let head = std::mem::replace(
                &mut encoder,
                self.device.create_command_encoder(&Default::default()),
            );
            self.queue.submit([head.finish()]);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(bricks) = self.active_bricks() {
            bricks.encode(&mut encoder);
        }
        self.render.encode(
            &mut encoder,
            &self.queue,
            crate::render::RenderFrame {
                time: f64::from(self.step_count) * SIMULATION_DT,
                index: self.render_count,
                reduced_motion: freeze_jitter,
            },
            query_frame.map(|f| (&self.timestamps, f)),
            target,
        );
        #[cfg(not(target_arch = "wasm32"))]
        if self.scene.is_none() && self.watering.is_some() {
            let color = target.unwrap_or(&self.render.output.view).clone();
            let depth = self.render.scene_depth.clone();
            self.draw_water(
                &mut encoder,
                &color,
                self.render.output.texture.format(),
                &depth,
            );
        }
        self.queue.submit([encoder.finish()]);
        self.render_count += 1;
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn draw_water(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        color: &wgpu::TextureView,
        format: wgpu::TextureFormat,
        depth: &wgpu::TextureView,
    ) {
        if let Some(water) = &mut self.watering {
            water.steam_pass.bind_target(&self.device, format, depth);
            water.steam_pass.encode(
                &self.queue,
                encoder,
                color,
                &self.render,
                crate::water_steam::WaterFrame {
                    time: f64::from(self.step_count) * SIMULATION_DT,
                    height: self.recipe.world_height,
                    puffs: &water.wet.steam,
                    drops: self.paddle.as_ref().map_or(&[], |p| p.drops()),
                },
            );
        }
    }
    pub fn resolve_timestamps(&self, frames: u32) {
        self.timestamps.resolve(&self.device, &self.queue, frames);
    }
    pub fn timestamp_rows(&self, bytes: &[u8]) -> Vec<[f64; SECTIONS.len()]> {
        self.timestamps.rows(&self.queue, bytes)
    }
    /// Explicit image export; row alignment and ownership belong to the renderer.
    pub fn copy_image(&self) -> wgpu::Buffer {
        self.render.copy_image(&self.device, &self.queue)
    }
    /// Restore a held RGBA16F scalar field, explicitly from a comparison capture.
    pub fn upload_scalars(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() != self.grid.cell_count * 8 {
            return Err("RGBA16F field length mismatch".into());
        }
        self.scalars.upload(&self.queue, bytes, 8);
        Ok(())
    }
    pub fn dispose(&mut self) {
        if self.disposed {
            return;
        }
        self.disposed = true;
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.native.take();
            self.coals.take();
            self.watering.take();
            self.cabin.take();
            self.paddle.take();
            self.external_mask = Default::default();
        }
        for f in self
            .owned
            .iter()
            .chain([&self.velocity, &self.mask, &self.scalars])
        {
            f.texture.destroy();
        }
        for l in &self.pressure {
            for f in [&l.a, &l.b, &l.rhs, &l.solid] {
                f.texture.destroy();
            }
            l.uniform.destroy();
        }
        self.sim_uniform.destroy();
        if let Some(buffer) = &self.native_uniform {
            buffer.destroy();
        }
        if let Some(scene) = &mut self.scene {
            scene.pass.dispose();
        }
        self.render.dispose();
        self.timestamps.dispose();
        // The device can be shared by a replacement instance during reconfiguration.
        // Its last wgpu handle releases it; do not invalidate a successor here.
    }
}
impl Drop for VolumetricCore {
    fn drop(&mut self) {
        self.dispose();
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "sim/water_metal.rs"]
mod water_metal;

/// Presence selects native volume effects across recipe/tier/profile changes.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) struct NativeVolume {
    pub(crate) species: Option<crate::species::Species>,
    bricks: Option<crate::bricks::Bricks>,
}

#[cfg(not(target_arch = "wasm32"))]
impl NativeVolume {
    fn new(core: &mut VolumetricCore, enabled: bool) -> Result<Self, String> {
        let bricks = (std::env::var("FLAME_NATIVE_BRICKS").as_deref() == Ok("on")).then(|| {
            crate::bricks::Bricks::new(
                &core.device,
                &core.grid,
                &core.scalars,
                &core.mask,
                &core.sim_uniform,
            )
        });
        let species = enabled.then(|| crate::species::Species::new(core));
        let strength = recipe::flame_regime(core.recipe_id());
        if species.is_some() || strength > 0. {
            core.render.install_emission(
                &core.device,
                species.as_ref().map(|s| &s.field.view),
                &core.velocity.view,
                strength,
            )?;
        }
        Ok(Self { bricks, species })
    }

    fn reset_bricks(&self, encoder: &mut wgpu::CommandEncoder) {
        if let Some(bricks) = &self.bricks {
            bricks.reset(encoder);
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl VolumetricCore {
    pub(crate) fn active_bricks(&self) -> Option<&crate::bricks::Bricks> {
        self.native.as_ref()?.bricks.as_ref()
    }

    pub fn with_native_grid(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
    ) -> Result<Self, String> {
        let enabled = std::env::var("FLAME_NATIVE_SPECIES").as_deref() == Ok("on");
        Self::native_grid_options(device, queue, format, recipe, grid, enabled)
    }
    pub(crate) fn species(&self) -> Option<&crate::species::Species> {
        self.native.as_ref()?.species.as_ref()
    }
    fn native_transport_dispatches(&self) -> usize {
        usize::from(self.paddle.is_some()) + self.species().map_or(0, |s| s.passes.len())
    }
    fn prepare_native_transport(&self, encoder: &mut wgpu::CommandEncoder) {
        if let Some(species) = self.species() {
            species.write_step(&self.queue, self.step_count);
        }
        if let Some(cabin) = &self.cabin {
            cabin.step(encoder, &self.mask, self.step_count);
        }
    }
    fn sync_source_colors(&mut self, brushes: &[Brush]) {
        if let Some(s) = self.native.as_mut().and_then(|n| n.species.as_mut()) {
            s.sync(&self.queue, brushes.iter());
        }
    }
    fn encode_species(&self, mut encode: impl FnMut(&Compute)) {
        if let Some(s) = self.species() {
            let transport = self
                .paddle
                .as_ref()
                .and_then(|p| p.species_transport.as_ref())
                .map_or(&s.passes[..2], |p| p.as_slice());
            for pass in transport {
                encode(pass);
            }
            encode(&s.passes[2]);
        }
    }
    fn reset_native_fields(&mut self, encoder: &mut wgpu::CommandEncoder) {
        if let Some(s) = self.native.as_mut().and_then(|n| n.species.as_mut()) {
            s.reset_events();
            s.sync(
                &self.queue,
                self.recipe.brushes.iter().chain(&self.tool_brushes),
            );
        }
        if let Some(s) = self.species() {
            self.dispatch(
                encoder,
                std::slice::from_ref(&s.clear),
                "reset species",
                None,
            );
        }
        if let Some(cabin) = &self.cabin {
            cabin.reset(&self.queue);
            cabin.mask(encoder, &self.mask);
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod studio;

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn specialize_paddle_transport(source: String) -> String {
    let mut source = source.replace(
        "textureSampleLevel(mask,linear_s,back,0).r>0.5",
        "textureSampleLevel(mask,linear_s,back,0).r>0.5 || blade_distance(world(back))<0.0",
    );
    source.push_str(include_str!("../shaders/paddle_wall.wgsl"));
    source
}
