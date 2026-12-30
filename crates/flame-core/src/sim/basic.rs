use super::*;
#[path = "../render/export_scene.rs"]
mod export_scene;
use crate::{
    render::{
        FlameRenderParams, NativeLook,
        approx::{
            ApproxBrush, ApproxPass, ApproxState, BrushKind, BrushShape, DEFAULT_APPROX_SEED,
        },
        camera::{Camera, CameraPose},
        decor_light::DecorLightMode,
        profiles::{ProfileApplication, profile},
    },
    scene::{PropMesh, cpu::FireLight},
    water::{Bellows, Can, WetFuel},
};
pub use export_scene::{export_clip_frame, export_copy, export_photo};
use std::ops::Deref;

struct Basic {
    state: ApproxState,
    pass: ApproxPass,
    output: Field,
    camera: Camera,
    recipe: Recipe,
    grid: Grid,
    params: FlameRenderParams,
    look: NativeLook,
    render_overrides: serde_json::Map<String, serde_json::Value>,
    haze: Option<(String, Option<String>, bool)>,
    decor: Option<DecorLightMode>,
    ember_rate: f64,
    native_embers: bool,
    source_palettes: Vec<(String, crate::species::Palette)>,
    tools: Vec<Brush>,
    approx_tools: Vec<ApproxBrush>,
    can: Can,
    bellows: Bellows,
    wet: WetFuel,
    fire_light: Option<FireLight>,
    submit_mode: SubmitMode,
    accumulator: f64,
}

pub struct Core {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    format: wgpu::TextureFormat,
    volume: Option<Box<VolumetricCore>>,
    basic: Option<Basic>,
    custom_props: Option<Vec<PropMesh>>,
    studio_decor: Option<String>,
    show_brushes: Vec<Brush>,
    manual_brushes: Vec<Brush>,
    external_show: bool,
    playback_wind: Option<recipe::PlaybackWind>,
}

impl Deref for Core {
    type Target = VolumetricCore;
    fn deref(&self) -> &Self::Target {
        self.volume.as_deref().expect("Scène volumique requise")
    }
}

#[derive(Default)]
pub(super) struct ExternalMask {
    cells: Vec<u8>,
    from_catalogue: bool,
}

impl ExternalMask {
    pub(super) fn interactive(mask: &[u8]) -> Self {
        Self {
            cells: mask.to_vec(),
            from_catalogue: false,
        }
    }

    pub(super) fn cells(&self) -> &[u8] {
        &self.cells
    }
}

impl VolumetricCore {
    pub(crate) fn set_catalogue_obstacle_mask(&mut self, mask: &[u8]) -> Result<(), String> {
        self.set_obstacle_mask(mask)?;
        self.external_mask.from_catalogue = true;
        Ok(())
    }

    fn check_studio_grid_change(&self, rebuilds_catalogue_mask: bool) -> Result<(), String> {
        let can_rebuild_mask = rebuilds_catalogue_mask && self.external_mask.from_catalogue;
        if self.paddle.is_some()
            || self.watering.is_some()
            || (!can_rebuild_mask && self.external_mask.cells().iter().any(|&v| v != 0))
        {
            return Err(
                "Changement de grille indisponible avec palette, eau ou masque actif".into(),
            );
        }
        Ok(())
    }
}

impl Core {
    fn from_volume(volume: VolumetricCore) -> Self {
        Self {
            device: volume.device.clone(),
            queue: volume.queue.clone(),
            format: volume.output_format,
            volume: Some(Box::new(volume)),
            basic: None,
            custom_props: None,
            studio_decor: None,
            show_brushes: Vec::new(),
            manual_brushes: Vec::new(),
            external_show: false,
            playback_wind: None,
        }
    }

    pub fn new(device: wgpu::Device, queue: wgpu::Queue, format: wgpu::TextureFormat) -> Self {
        Self::from_volume(VolumetricCore::new(device, queue, format))
    }

    pub fn for_recipe(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        id: &str,
        tier: Tier,
    ) -> Result<Self, String> {
        VolumetricCore::for_recipe(device, queue, format, id, tier).map(Self::from_volume)
    }

    pub fn with_grid(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
    ) -> Result<Self, String> {
        VolumetricCore::with_grid(device, queue, format, recipe, grid).map(Self::from_volume)
    }

    pub fn with_native_grid(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        recipe: Recipe,
        grid: Grid,
    ) -> Result<Self, String> {
        VolumetricCore::with_native_grid(device, queue, format, recipe, grid).map(Self::from_volume)
    }

    pub fn with_document_plan(
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        mut plan: recipe::DocumentRecipe,
        decor: Option<&crate::scene::StudioDecor>,
    ) -> Result<Self, String> {
        if let Some(decor) = decor {
            if decor.preset != plan.recipe.id
                || plan
                    .decor
                    .as_ref()
                    .is_some_and(|placed| placed.id != decor.id)
            {
                return Err("Le décor ne correspond pas au document".into());
            }
            if plan.decor.is_none() {
                plan.decor =
                    Some(decor.prepare(&plan.grid, None, plan.prop_positions.as_deref())?);
            }
        }
        let volume =
            VolumetricCore::with_native_grid(device, queue, format, plan.recipe, plan.grid)?;
        if let Some(decor) = plan.decor {
            let mut core = Self::from_volume(volume);
            core.apply_prepared_decor(decor)?;
            Ok(core)
        } else {
            let mut core = Self::from_volume(volume.with_recipe_scene()?);
            if let Some(props) = plan.prop_positions {
                core.set_props(&props)?;
            }
            Ok(core)
        }
    }

    pub(crate) fn apply_prepared_decor(
        &mut self,
        decor: crate::scene::catalogue::PreparedDecor,
    ) -> Result<(), String> {
        self.volumetric_mut()?
            .set_catalogue_obstacle_mask(&decor.mask)?;
        self.set_props(&decor.props)?;
        self.studio_decor = Some(decor.id);
        Ok(())
    }

    pub fn is_basic(&self) -> bool {
        self.basic.is_some()
    }

    pub fn set_render_profile(&mut self, id: &str) -> Result<ProfileApplication, String> {
        self.set_render_profile_with_grid(id, true)
    }

    pub(crate) fn set_render_profile_with_grid(
        &mut self,
        id: &str,
        recommended_grid: bool,
    ) -> Result<ProfileApplication, String> {
        self.set_playback_wind(None)?;
        if let Some(basic) = &self.basic {
            if id == "basic" {
                return Ok(Self::basic_application(basic.grid.tier));
            }
            let spec = profile(id)?;
            let grid = if recommended_grid {
                basic.recipe.grid(spec.recommended_tier)
            } else {
                basic.grid.clone()
            };
            let create = if basic.native_embers {
                VolumetricCore::with_native_grid
            } else {
                VolumetricCore::with_grid
            };
            let mut next = create(
                self.device.clone(),
                self.queue.clone(),
                self.format,
                basic.recipe.clone(),
                grid,
            )?
            .with_recipe_scene()?;
            let dim = basic.output.texture.size();
            next.resize(dim.width, dim.height)?;
            next.set_camera_pose(basic.camera.pose.clone())?;
            next.set_framing_offset(basic.camera.framing_offset);
            if let Some(light) = basic.fire_light {
                next.set_fire_light(light)?;
            }
            next.render_overrides = basic.render_overrides.clone();
            next.decor_override = basic.decor;
            if let Some((_, mode, reduced)) = &basic.haze {
                next.set_heat_haze_profile(id, mode.as_deref(), *reduced)?;
            }
            next.set_ember_rate(basic.ember_rate)?;
            next.set_tool_brushes(&basic.tools)?;
            next.restore_palettes(&basic.source_palettes);
            next.submit_mode = basic.submit_mode;
            let application = next.set_render_profile_with_grid(id, recommended_grid)?;
            if let Some(props) = &self.custom_props {
                next.set_props(props)?;
            }
            next.reset();
            self.volume = Some(Box::new(next));
            self.basic = None;
            return Ok(application);
        }
        let volume = self.volume.as_mut().ok_or("Core détruit")?;
        if id != "basic" {
            return volume.set_render_profile_with_grid(id, recommended_grid);
        }
        let scene = volume
            .scene
            .as_ref()
            .filter(|_| volume.render.native_look().is_some())
            .ok_or("Le profil requiert une scène native active")?;
        if self.studio_decor.is_some() {
            return Err("Profil Basique indisponible avec le masque du décor actif".into());
        }
        if !recommended_grid || volume.paddle.is_some() {
            volume.check_studio_grid_change(false)?;
        }
        let (params, look) = if recommended_grid {
            (
                volume.render.params().clone(),
                volume.render.native_look().unwrap(),
            )
        } else {
            // The studio's approximate engine starts from the scene's render
            // settings, independent of the last volumetric profile.
            let mut render = volume.recipe.render.clone();
            render
                .as_object_mut()
                .unwrap()
                .extend(volume.render_overrides.clone());
            let (params, look) = NativeLook::split(render)?;
            (params, look.ok_or("Réglages de recette natifs requis")?)
        };
        let mut state = ApproxState::new(volume.recipe_id(), DEFAULT_APPROX_SEED)?;
        state.flow =
            serde_json::from_value(volume.recipe.flow.clone()).map_err(|e| e.to_string())?;
        state.combustion =
            serde_json::from_value(volume.recipe.combustion.clone()).map_err(|e| e.to_string())?;
        state.shading = Basic::shading(&params, look);
        let mut basic = Basic {
            state,
            pass: ApproxPass::new(&self.device, self.format),
            output: crate::render::post::target(
                &self.device,
                "Sortie Basique",
                volume.render.size(),
                self.format,
            ),
            camera: volume.render.camera().clone(),
            recipe: volume.recipe.clone(),
            grid: volume.grid.clone(),
            params,
            look,
            render_overrides: volume.render_overrides.clone(),
            haze: volume.heat_haze_request(),
            decor: volume.decor_override,
            ember_rate: volume.render.ember_rate(),
            native_embers: volume.native.is_some(),
            source_palettes: volume.session_palettes(),
            tools: vec![],
            approx_tools: vec![],
            can: Can::default(),
            bellows: Bellows::default(),
            wet: WetFuel::default(),
            fire_light: scene.external_light,
            submit_mode: volume.submit_mode,
            accumulator: 0.,
        };
        // Spell brushes expire with the volumetric spell book: carry only the
        // caller's own tools, as `set_grid` does.
        basic.set_tools(
            volume
                .spell_input
                .as_deref()
                .unwrap_or(&volume.tool_brushes),
        );
        if self.external_show {
            basic.state.disable_bundled_show();
        }
        let application = Self::basic_application(basic.grid.tier);
        self.volume = None;
        self.basic = Some(basic);
        Ok(application)
    }

    fn basic_application(active_tier: Tier) -> ProfileApplication {
        ProfileApplication {
            active_tier,
            recommended_tier: Tier::S,
            fallbacks: vec![],
        }
    }

    pub fn frame(
        &mut self,
        query_frame: Option<u32>,
        step: bool,
        freeze_jitter: bool,
        target: Option<&wgpu::TextureView>,
    ) {
        if let Some(basic) = &mut self.basic {
            if step {
                basic.step();
            }
            let mut encoder = self.device.create_command_encoder(&Default::default());
            basic.pass.encode(
                &self.queue,
                &mut encoder,
                target.unwrap_or(&basic.output.view),
                &basic.state,
                &basic.camera,
                [basic.output.texture.width(), basic.output.texture.height()],
            );
            self.queue.submit([encoder.finish()]);
        } else if let Some(volume) = &mut self.volume {
            volume.frame(query_frame, step, freeze_jitter, target);
        }
    }

    pub fn step(&mut self) {
        self.step_with_timestamps(None);
    }

    pub fn step_with_timestamps(
        &mut self,
        timestamps: Option<wgpu::ComputePassTimestampWrites<'_>>,
    ) {
        if let Some(basic) = &mut self.basic {
            basic.step();
        } else if let Some(volume) = &mut self.volume {
            volume.step_with_timestamps(timestamps);
        }
    }

    pub fn advance(&mut self, seconds: f64) -> Result<u32, String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.advance(seconds);
        };
        if !seconds.is_finite() || seconds < 0. {
            return Err("Horloge invalide".into());
        }
        if seconds > 0.25 {
            basic.accumulator = 0.;
            return Ok(0);
        }
        basic.accumulator += seconds.min(0.1);
        let mut steps = 0;
        while basic.accumulator >= SIMULATION_DT && steps < MAX_SUBSTEPS {
            basic.step();
            basic.accumulator -= SIMULATION_DT;
            steps += 1;
        }
        basic.accumulator %= SIMULATION_DT;
        Ok(steps)
    }

    pub fn reset(&mut self) {
        let _ = self.set_playback_wind(None);
        if let Some(basic) = &mut self.basic {
            basic.state.reset();
            basic.wet = WetFuel::default();
            basic.accumulator = 0.;
        } else if let Some(volume) = &mut self.volume {
            volume.reset();
        }
    }

    pub fn dispose(&mut self) {
        self.volume = None;
        self.basic = None;
        self.custom_props = None;
        self.studio_decor = None;
        self.clear_commands();
    }

    pub fn active_grid(&self) -> Option<&Grid> {
        self.basic
            .as_ref()
            .map(|basic| &basic.grid)
            .or_else(|| self.volumetric().map(|volume| &volume.grid))
    }

    pub fn corridor_session(&self) -> Result<crate::session::CorridorSession, String> {
        let (grid, recipe) = if let Some(basic) = &self.basic {
            (&basic.grid, &basic.recipe)
        } else {
            let volume = self.volumetric().ok_or("Cœur détruit")?;
            (&volume.grid, &volume.recipe)
        };
        crate::session::CorridorSession::with_recipe(grid.clone(), recipe)
    }

    pub(crate) fn apply_document_grid(
        &mut self,
        document: &crate::document::SceneDocument,
        profile: &str,
    ) -> Result<(), String> {
        self.active_grid().ok_or("Cœur détruit")?;
        if document.preset() != self.recipe_id() {
            return Err("La grille doit conserver la recette active".into());
        }
        if let Some(volume) = self.volumetric() {
            volume.check_studio_grid_change(self.studio_decor.is_some())?;
        } else if self.basic.as_ref().is_some_and(|basic| basic.can.held) {
            return Err("Changement de grille indisponible avec eau active".into());
        }
        let decor = self.studio_decor.as_ref().and_then(|id| {
            crate::scene::studio_decors()
                .iter()
                .find(|entry| entry.id == *id)
        });
        self.apply_document(document, decor, profile)
    }

    pub(crate) fn apply_document(
        &mut self,
        document: &crate::document::SceneDocument,
        decor: Option<&crate::scene::catalogue::StudioDecor>,
        profile: &str,
    ) -> Result<(), String> {
        let plan = recipe::DocumentRecipe::prepare(document)?;
        if profile == "basic" {
            if decor.is_some() || plan.decor.is_some() {
                return Err("Profil Basique indisponible avec le masque du décor actif".into());
            }
        } else {
            crate::render::profiles::profile(profile)?;
        }
        let overrides = plan.render_overrides(document)?;
        let size = self
            .basic
            .as_ref()
            .map(|basic| {
                let size = basic.output.texture.size();
                [size.width, size.height]
            })
            .or_else(|| self.volumetric().map(|volume| volume.render.size()))
            .ok_or("Core détruit")?;
        let decor_light = self
            .basic
            .as_ref()
            .and_then(|basic| basic.decor)
            .or_else(|| self.volumetric().and_then(|volume| volume.decor_override));
        let haze = self.heat_haze_request();
        let mut next = Self::with_document_plan(
            self.device.clone(),
            self.queue.clone(),
            self.format,
            plan,
            decor,
        )?;
        if next.recipe_id() == self.recipe_id() {
            let palettes = self
                .basic
                .as_ref()
                .map(|b| b.source_palettes.clone())
                .unwrap_or_else(|| {
                    self.volumetric()
                        .map_or_else(Vec::new, |v| v.session_palettes())
                });
            next.volumetric_mut()?.restore_palettes(&palettes);
        }
        next.resize(size[0], size[1])?;
        if let Some(mode) = decor_light {
            next.set_decor_light(mode)?;
        }
        if let Some((id, mode, reduced)) = haze {
            next.set_heat_haze_profile(&id, mode.as_deref(), reduced)?;
        }
        next.set_render_params(&overrides)?;
        let _ = next.set_render_profile_with_grid(profile, false)?;
        next.reset();
        next.restore_studio_paddle(document)?;
        *self = next;
        Ok(())
    }

    pub(crate) fn restore_studio_paddle(
        &mut self,
        document: &crate::document::SceneDocument,
    ) -> Result<(), String> {
        let doc = document.value();
        if self.is_basic()
            || self.recipe_id() != "brasier"
            || !(doc["selectedTool"] == "palette" || doc["paddleEquipped"] == true)
        {
            return Ok(());
        }
        let settings = &doc["paddleSettings"];
        let shape = if settings["shape"] == "barre" {
            crate::bar::PaddleShape::Bar
        } else {
            crate::bar::PaddleShape::Paddle
        };
        let grid = self.active_grid().ok_or("Grille absente")?;
        let center = serde_json::from_value(settings["target"].clone())
            .unwrap_or(crate::bar::default_studio_center(grid.tier)?);
        self.place_paddle(shape, center, settings["angle"].as_f64().unwrap_or(0.))
    }

    pub fn dispatches_per_step(&self) -> usize {
        self.volume.as_ref().map_or(0, |v| v.dispatches_per_step())
    }

    /// Requires a live scene. Check `active_grid` when the lifecycle is uncertain.
    pub fn recipe_id(&self) -> &str {
        match &self.basic {
            Some(basic) => &basic.recipe.id,
            None => self.deref().recipe_id(),
        }
    }

    pub fn set_obstacle_mask(&mut self, mask: &[u8]) -> Result<(), String> {
        match &mut self.basic {
            Some(_) => Ok(()),
            None => self.volume_mut()?.set_obstacle_mask(mask),
        }
    }

    pub fn set_props(&mut self, props: &[PropMesh]) -> Result<(), String> {
        if self.basic.is_none() {
            self.volume_mut()?.set_props(props)?;
            self.custom_props = Some(props.to_vec());
        }
        Ok(())
    }

    pub(crate) fn set_studio_brushes(&mut self, tools: &[Brush]) -> Result<(), String> {
        self.set_tool_brushes(tools)?;
        if let Some(volume) = &mut self.volume
            && volume.recipe_id() == "brasier"
        {
            volume.update_studio_watering(tools)?;
        }
        Ok(())
    }

    pub fn set_tool_brushes(&mut self, tools: &[Brush]) -> Result<(), String> {
        if self.show_brushes.is_empty() {
            self.upload_transient_brushes(tools)?;
        } else {
            let combined: Vec<_> = self.show_brushes.iter().chain(tools).cloned().collect();
            self.upload_transient_brushes(&combined)?;
        }
        self.manual_brushes.clear();
        self.manual_brushes.extend_from_slice(tools);
        Ok(())
    }

    fn upload_transient_brushes(&mut self, brushes: &[Brush]) -> Result<(), String> {
        if let Some(basic) = &mut self.basic {
            basic.set_tools(brushes);
            Ok(())
        } else {
            self.volume_mut()?.set_tool_brushes(brushes)
        }
    }

    pub(crate) fn set_show_brushes(&mut self, brushes: &[Brush]) -> Result<(), String> {
        let combined: Vec<_> = brushes
            .iter()
            .chain(&self.manual_brushes)
            .cloned()
            .collect();
        self.upload_transient_brushes(&combined)?;
        self.show_brushes.clear();
        self.show_brushes.extend_from_slice(brushes);
        self.external_show = true;
        if let Some(basic) = &mut self.basic {
            basic.state.disable_bundled_show();
        }
        Ok(())
    }

    fn clear_commands(&mut self) {
        self.show_brushes.clear();
        self.manual_brushes.clear();
        self.external_show = false;
        self.playback_wind = None;
    }

    pub fn simulation_step(&self) -> u64 {
        if let Some(basic) = &self.basic {
            (basic.state.time() / SIMULATION_DT).round() as u64
        } else {
            self.volume
                .as_ref()
                .map_or(0, |core| u64::from(core.step_count))
        }
    }

    pub fn reconfigure(&mut self, id: &str, tier: Tier) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            self.volume_mut()?.reconfigure(id, tier)?;
            self.custom_props = None;
            self.studio_decor = None;
            self.clear_commands();
            return Ok(());
        };
        let mut recipe = recipe::native(id)?;
        if basic.recipe.native.is_some() {
            recipe.select_native(&serde_json::Value::Null)?;
        }
        let (params, look) = NativeLook::split(recipe.render.clone())?;
        let look = look.ok_or("Réglages de recette natifs requis")?;
        let grid = recipe.grid(tier);
        let mut camera = Camera::new(
            if id == basic.recipe.id {
                basic.camera.pose.clone()
            } else {
                serde_json::from_value(recipe.camera.clone()).map_err(|e| e.to_string())?
            },
            grid.world_size[1],
            [basic.output.texture.width(), basic.output.texture.height()],
        )?;
        camera.set_framing_offset(basic.camera.framing_offset);
        basic.state.set_recipe(id)?;
        basic.recipe = recipe;
        basic.params = params;
        basic.look = look;
        basic.grid = grid;
        basic.camera = camera;
        basic.can = Can::default();
        basic.bellows = Bellows::default();
        basic.wet = WetFuel::default();
        basic.tools.clear();
        basic.approx_tools.clear();
        basic.render_overrides.clear();
        basic.accumulator = 0.;
        self.custom_props = None;
        self.studio_decor = None;
        self.clear_commands();
        Ok(())
    }

    /// Requires a live scene.
    pub fn settings(&self) -> serde_json::Value {
        match &self.basic {
            Some(basic) => {
                serde_json::json!({"combustion": basic.recipe.combustion, "flow": basic.recipe.flow, "render": basic.params})
            }
            None => self.deref().settings(),
        }
    }

    pub(crate) fn set_studio_wind(
        &mut self,
        document: &crate::document::SceneDocument,
    ) -> Result<(), String> {
        self.set_playback_wind(None)?;
        if let Some(basic) = &mut self.basic {
            basic.recipe.apply_studio_wind(document)?;
            basic.state.flow.wind = basic.recipe.wind_at(basic.state.time());
        } else {
            let volume = self.volume_mut()?;
            volume.recipe.apply_studio_wind(document)?;
            let wind = volume
                .recipe
                .wind_at(f64::from(volume.step_count) * SIMULATION_DT)
                .map(|v| v as f32);
            volume
                .queue
                .write_buffer(&volume.sim_uniform, 6 * 16, bytemuck::cast_slice(&wind));
        }
        Ok(())
    }

    pub(crate) fn set_playback_wind(&mut self, wind: Option<[f64; 3]>) -> Result<(), String> {
        if wind.is_none() && self.playback_wind.is_none() {
            return Ok(());
        }
        if wind.is_some_and(|wind| wind.iter().any(|&v| !(v as f32).is_finite())) {
            return Err("Vent temporaire non représentable".into());
        }
        if let Some(basic) = &mut self.basic {
            basic
                .recipe
                .override_studio_wind(&mut self.playback_wind, wind);
            basic.state.flow.wind =
                wind.unwrap_or_else(|| basic.recipe.wind_at(basic.state.time()));
        } else {
            let volume = self.volume.as_mut().ok_or("Core détruit")?;
            volume
                .recipe
                .override_studio_wind(&mut self.playback_wind, wind);
            let effective = wind
                .unwrap_or_else(|| {
                    volume
                        .recipe
                        .wind_at(f64::from(volume.step_count) * SIMULATION_DT)
                })
                .map(|v| v as f32);
            volume.queue.write_buffer(
                &volume.sim_uniform,
                6 * 16,
                bytemuck::cast_slice(&effective),
            );
        }
        Ok(())
    }

    /// CPU estimate of active fuel power, relative to the authored fire at rest.
    pub fn studio_fire_activity(&self) -> f64 {
        let (recipe, wet) = match &self.basic {
            Some(basic) => (&basic.recipe, Some(&basic.wet)),
            None => {
                let Some(volume) = &self.volume else {
                    return 0.;
                };
                (
                    &volume.recipe,
                    volume.watering.as_ref().map(|water| &water.wet),
                )
            }
        };
        let power = |brush: &Brush| {
            if !brush.enabled || brush.kind != crate::recipe::Kind::Fuel {
                return 0.;
            }
            let cross = std::f64::consts::PI * brush.radius.powi(2);
            let sphere = 4. / 3. * cross * brush.radius;
            let volume = match brush.shape {
                crate::recipe::Shape::Sphere => sphere,
                crate::recipe::Shape::Capsule => {
                    let length = (0..3)
                        .map(|axis| (brush.b[axis] - brush.a[axis]).powi(2))
                        .sum::<f64>()
                        .sqrt();
                    sphere + cross * length
                }
                crate::recipe::Shape::Box => 8. * brush.b.iter().product::<f64>(),
            };
            brush.fuel_rate * volume
        };
        let rest = recipe.brushes.iter().map(power).sum::<f64>();
        let extra = self
            .manual_brushes
            .iter()
            .chain(&self.show_brushes)
            .map(power)
            .sum::<f64>();
        let wet_scale = wet.map_or(1., |wet| {
            f64::from(wet.bed.iter().map(|&v| u32::from(v)).sum::<u32>()) / (255. * 256.)
        });
        if rest > 0. {
            (wet_scale + extra / rest).clamp(0., 2.)
        } else {
            f64::from(extra > 0.)
        }
    }

    pub fn set_simulation_params(&mut self, patch: &serde_json::Value) -> Result<(), String> {
        let wind = self.playback_wind.as_ref().map(|wind| wind.effective);
        self.set_playback_wind(None)?;
        let result = self.patch_simulation_params(patch);
        result.and(self.set_playback_wind(wind))
    }

    fn patch_simulation_params(&mut self, patch: &serde_json::Value) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.set_simulation_params(patch);
        };
        let next = VolumetricCore::patched_simulation(&basic.recipe, patch)?;
        let flow = serde_json::from_value(next.flow.clone()).map_err(|e| e.to_string())?;
        let combustion =
            serde_json::from_value(next.combustion.clone()).map_err(|e| e.to_string())?;
        basic.recipe = next;
        basic.state.flow = flow;
        basic.state.combustion = combustion;
        Ok(())
    }

    pub fn set_hdr_headroom(&mut self, headroom: f32) {
        if let Some(volume) = &mut self.volume {
            volume.set_hdr_headroom(headroom);
        }
    }

    pub fn set_render_params(&mut self, patch: &serde_json::Value) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.set_render_params(patch);
        };
        let patch = patch.as_object().ok_or("Objet de paramètres requis")?;
        let mut combined = serde_json::to_value(&basic.params).unwrap();
        let map = combined.as_object_mut().unwrap();
        map.extend(
            serde_json::to_value(basic.look)
                .unwrap()
                .as_object()
                .unwrap()
                .clone(),
        );
        map.extend(patch.clone());
        let (params, look) = NativeLook::split(combined)?;
        let look = look.ok_or("Réglages de recette natifs requis")?;
        basic.state.shading = Basic::shading(&params, look);
        basic.params = params;
        basic.look = look;
        basic.render_overrides.extend(patch.clone());
        Ok(())
    }

    pub fn set_ember_rate(&mut self, rate: f64) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.set_ember_rate(rate);
        };
        use crate::cpu::embers::{BOIS, CABANE, profile_capacity};
        profile_capacity(
            rate,
            if basic.recipe.id == "cabane" {
                CABANE
            } else {
                BOIS
            },
        )?;
        basic.ember_rate = rate;
        Ok(())
    }

    pub fn set_decor_light(&mut self, mode: DecorLightMode) -> Result<(), String> {
        if let Some(basic) = &mut self.basic {
            basic.decor = Some(mode);
            Ok(())
        } else {
            self.volume_mut()?.set_decor_light(mode)
        }
    }

    pub fn decor_light(&self) -> Option<&crate::render::decor_light::DecorLight> {
        self.volume.as_ref()?.decor_light()
    }

    pub fn heat_haze_request(&self) -> Option<(String, Option<String>, bool)> {
        if let Some(basic) = &self.basic {
            basic.haze.clone()
        } else {
            self.volume.as_ref()?.heat_haze_request()
        }
    }

    pub fn set_heat_haze_profile(
        &mut self,
        id: &str,
        mode: Option<&str>,
        reduced: bool,
    ) -> Result<(), String> {
        if let Some(basic) = &mut self.basic {
            if !matches!(id, "basic" | "approx") {
                profile(id)?;
            }
            if let Some(mode) = mode.filter(|mode| !matches!(*mode, "on" | "off")) {
                return Err(format!("Mode de distorsion inconnu : {mode}"));
            }
            basic.haze = Some((id.into(), mode.map(Into::into), reduced));
            Ok(())
        } else {
            self.volume_mut()?.set_heat_haze_profile(id, mode, reduced)
        }
    }

    pub fn govern(&mut self, frame_ms: f64) -> Result<Option<crate::quality::Decision>, String> {
        if self.is_basic() {
            Ok(None)
        } else {
            self.volume_mut()?.govern(frame_ms)
        }
    }

    pub fn reset_quality_timing(&mut self) {
        if let Some(volume) = &mut self.volume {
            volume.reset_quality_timing();
        }
    }

    pub fn enable_quality_governor(&mut self, id: &str) -> Result<ProfileApplication, String> {
        if id == "basic" {
            return Err("Le profil Basique requiert un choix explicite".into());
        }
        if self.is_basic() {
            let _ = self.set_render_profile(id)?;
        }
        self.volume_mut()?.enable_quality_governor(id)
    }

    fn volume_mut(&mut self) -> Result<&mut VolumetricCore, String> {
        self.volume
            .as_deref_mut()
            .ok_or_else(|| "Core détruit".into())
    }

    pub fn volumetric_mut(&mut self) -> Result<&mut VolumetricCore, String> {
        self.volume_required()
    }

    pub fn set_pressure_cycles(&mut self, cycles: u32) -> Result<(), String> {
        self.volume_required()?.set_pressure_cycles(cycles)
    }

    pub fn reconfigure_profile_grid(&mut self, tier: Tier) -> Result<(), String> {
        self.volume_required()?.reconfigure_profile_grid(tier)
    }

    pub fn bind_scene(&mut self) -> Result<(), String> {
        self.volume_required()?.bind_scene()
    }

    pub fn set_lattice_octaves(&mut self, octaves: u8) -> Result<(), String> {
        self.volume_required()?.set_lattice_octaves(octaves)
    }

    pub fn set_profile_sampling(
        &mut self,
        bloom_scale: f64,
        light_stride: u32,
    ) -> Result<(), String> {
        self.volume_required()?
            .set_profile_sampling(bloom_scale, light_stride)
    }

    pub fn set_decor_light_stride(&mut self, stride: u32) -> Result<(), String> {
        self.volume_required()?.set_decor_light_stride(stride)
    }

    pub fn export_visual_rgba(&mut self, side: u32) -> Result<crate::field::Readback, String> {
        self.volume_required()?.export_visual_rgba(side)
    }

    pub fn upload_scalars(&self, bytes: &[u8]) -> Result<(), String> {
        self.volumetric()
            .ok_or("Scène volumique requise")?
            .upload_scalars(bytes)
    }

    pub fn resolve_timestamps(&self, frames: u32) {
        if let Some(volume) = self.volumetric() {
            volume.resolve_timestamps(frames);
        }
    }

    pub fn timestamp_rows(&self, bytes: &[u8]) -> Vec<[f64; SECTIONS.len()]> {
        self.volumetric()
            .map_or_else(Vec::new, |volume| volume.timestamp_rows(bytes))
    }

    pub fn volumetric(&self) -> Option<&VolumetricCore> {
        self.volume.as_deref()
    }

    pub fn set_fire_light(&mut self, light: FireLight) -> Result<(), String> {
        if let Some(basic) = &mut self.basic {
            VolumetricCore::validate_fire_light(&light)?;
            basic.fire_light = Some(light);
            Ok(())
        } else {
            self.volume_mut()?.set_fire_light(light)
        }
    }

    pub fn place_paddle(
        &mut self,
        shape: crate::bar::PaddleShape,
        center: [f64; 3],
        angle: f64,
    ) -> Result<(), String> {
        self.volume_required()?.place_paddle(shape, center, angle)
    }

    pub fn move_paddle(&mut self, center: [f64; 3], angle: f64) -> Result<(), String> {
        self.volume_required()?.move_paddle(center, angle)
    }

    pub fn remove_paddle(&mut self) -> Result<(), String> {
        self.volume_required()?.remove_paddle()
    }

    pub fn water_at(&mut self, point: Option<[f64; 3]>) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.water_at(point);
        };
        Basic::validate_aim(point, [0., 0., -1.])?;
        basic.can.held = point.is_some();
        if let Some(point) = point {
            basic.can.point = point;
            basic.bellows.held = false;
        }
        Ok(())
    }

    pub fn blow_at(&mut self, point: Option<[f64; 3]>, forward: [f64; 3]) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.blow_at(point, forward);
        };
        Basic::validate_aim(point, forward)?;
        basic.bellows.held = point.is_some();
        if let Some(point) = point {
            let scale = forward.into_iter().map(f64::abs).fold(0., f64::max);
            let f = if scale == 0. {
                [0., 0., -1.]
            } else {
                crate::render::camera::normalize(forward.map(|v| v / scale))
            };
            basic.bellows.point = point;
            basic.bellows.direction = crate::render::camera::normalize([f[0], 0.15, f[2]]);
            basic.can.held = false;
        }
        Ok(())
    }

    pub fn bed_steam(&self) -> &[crate::water::Steam] {
        match &self.basic {
            Some(basic) => &basic.wet.steam,
            None => self.volumetric().map_or(&[], VolumetricCore::bed_steam),
        }
    }

    fn volume_required(&mut self) -> Result<&mut VolumetricCore, String> {
        if self.is_basic() {
            return Err("Scène volumique requise".into());
        }
        self.volume_mut()
    }

    /// Requires a live scene.
    pub fn render_params(&self) -> &FlameRenderParams {
        match &self.basic {
            Some(basic) => &basic.params,
            None => self.deref().render_params(),
        }
    }

    /// Requires a live scene. Native studio input uses the optional `StudioView::studio_camera`.
    pub fn get_camera_pose(&self) -> CameraPose {
        match &self.basic {
            Some(basic) => basic.camera.pose.clone(),
            None => self.deref().get_camera_pose(),
        }
    }

    pub fn set_camera_pose(&mut self, pose: CameraPose) -> Result<(), String> {
        if let Some(basic) = &mut self.basic {
            pose.validate()?;
            basic.camera.pose = pose;
            Ok(())
        } else {
            self.volume_mut()?.set_camera_pose(pose)
        }
    }

    pub fn set_framing_offset(&mut self, offset: f64) {
        if let Some(basic) = &mut self.basic {
            basic.camera.set_framing_offset(offset);
        } else if let Some(volume) = &mut self.volume {
            volume.set_framing_offset(offset);
        }
    }

    pub fn pick_world(&self, ndc: [f64; 2]) -> Option<[f64; 3]> {
        match &self.basic {
            Some(basic) => basic.camera.pick_world(ndc, &basic.grid),
            None => self.volumetric()?.pick_world(ndc),
        }
    }

    pub fn resize(&mut self, width: u32, height: u32) -> Result<(), String> {
        let Some(basic) = &mut self.basic else {
            return self.volume_mut()?.resize(width, height);
        };
        if width == 0
            || height == 0
            || width.max(height) > self.device.limits().max_texture_dimension_2d
        {
            return Err("Dimensions invalides".into());
        }
        if [width, height] != [basic.output.texture.width(), basic.output.texture.height()] {
            basic.output = crate::render::post::target(
                &self.device,
                "Sortie Basique",
                [width, height],
                self.format,
            );
            basic.camera.aspect = f64::from(width) / f64::from(height);
        }
        Ok(())
    }

    /// Requires a live scene with an output texture.
    pub fn copy_image(&self) -> wgpu::Buffer {
        match &self.basic {
            Some(basic) => crate::render::copy_output(&basic.output, &self.device, &self.queue),
            None => self.deref().copy_image(),
        }
    }
}

impl Basic {
    fn shading(
        params: &FlameRenderParams,
        look: NativeLook,
    ) -> crate::render::approx::ApproxShading {
        crate::render::approx::ApproxShading {
            soot_extinction: params.soot_extinction,
            smoke_albedo: params.smoke_albedo,
            fire_glow: look.fire_glow,
            heat_floor: params.heat_floor,
            exposure: params.exposure,
            blue_strength: params.blue_strength,
            kelvin_base: params.kelvin_base,
            kelvin_per_heat: params.kelvin_per_heat,
        }
    }

    fn set_tools(&mut self, tools: &[Brush]) {
        let room =
            crate::cpu::brushes::MAX_BRUSHES.saturating_sub(self.state.recipe_brushes().len());
        self.tools = tools.iter().take(room).cloned().collect();
        self.approx_tools = self.tools.iter().map(Self::approx_brush).collect();
    }

    fn approx_brush(brush: &Brush) -> ApproxBrush {
        ApproxBrush {
            fuel_bed: false,
            enabled: brush.enabled,
            kind: match brush.kind {
                recipe::Kind::Fuel => BrushKind::Fuel,
                recipe::Kind::Heat => BrushKind::Heat,
                recipe::Kind::Force => BrushKind::Force,
                recipe::Kind::Quench => BrushKind::Quench,
            },
            shape: match brush.shape {
                recipe::Shape::Sphere => BrushShape::Sphere,
                recipe::Shape::Capsule => BrushShape::Capsule,
                recipe::Shape::Box => BrushShape::Box,
            },
            a: brush.a,
            b: brush.b,
            radius: brush.radius,
            softness: brush.softness,
            direction: brush.direction,
            speed: brush.speed,
            heat: Some(brush.heat),
            flicker: Some(brush.flicker),
        }
    }

    fn validate_aim(point: Option<[f64; 3]>, forward: [f64; 3]) -> Result<(), String> {
        if point.is_some_and(|p| p.iter().any(|v| !((*v * 128.) as f32).is_finite()))
            || forward.iter().any(|v| !v.is_finite())
        {
            return Err("Visée et hauteur de domaine finies et représentables requises.".into());
        }
        Ok(())
    }

    fn step(&mut self) {
        if self.recipe.has_gust() {
            self.state.flow.wind = self.recipe.wind_at(self.state.time());
        }
        let count = self.approx_tools.len();
        if let Some(source) = self.recipe.brushes.first() {
            let height = self.recipe.world_height;
            let jets = [
                self.can.jet(source, height, SIMULATION_DT),
                self.bellows.jet(source, height, SIMULATION_DT),
            ];
            let room = crate::cpu::brushes::MAX_BRUSHES
                .saturating_sub(self.state.recipe_brushes().len() + count);
            for brush in jets.iter().flatten().take(room) {
                let mut tool = Self::approx_brush(brush);
                // The Canvas bellows brush leaves the default emitter speed at zero.
                tool.speed = 0.;
                self.approx_tools.push(tool);
            }
            if source.id == "nappe" {
                let time = self.state.time();
                let mut impacts = self.tools.clone();
                impacts.extend(jets.into_iter().flatten().take(room));
                if self
                    .wet
                    .water(source, &impacts, height, SIMULATION_DT, time)
                {
                    self.state.wet_bed = Some(self.wet.bed);
                }
            }
        }
        self.state
            .step_with_tools(SIMULATION_DT, &self.approx_tools);
        self.approx_tools.truncate(count);
        if self.state.wet_bed.is_some() {
            let time = self.state.time();
            self.state.coal_heat = std::array::from_fn(|i| self.wet.heat_at(i, time));
        }
    }
}

impl crate::session::StudioView for Core {
    fn studio_camera(&self) -> Option<&Camera> {
        self.basic
            .as_ref()
            .map(|basic| &basic.camera)
            .or_else(|| self.volumetric().map(|volume| volume.render.camera()))
    }

    fn studio_bed(&self) -> Option<&Brush> {
        self.basic
            .as_ref()
            .map(|basic| &basic.recipe)
            .or_else(|| self.volumetric().map(|volume| &volume.recipe))?
            .brushes
            .first()
            .filter(|brush| brush.id == "nappe")
    }

    fn studio_brush_room(&self) -> usize {
        let authored = self
            .basic
            .as_ref()
            .map(|basic| basic.state.recipe_brushes().len())
            .or_else(|| self.volumetric().map(|volume| volume.recipe.brushes.len()))
            .unwrap_or(0);
        crate::cpu::brushes::MAX_BRUSHES.saturating_sub(authored + self.show_brushes.len())
    }

    fn studio_paddle_hit(&self, ray: [f64; 3], include_handle: bool) -> Option<[f64; 3]> {
        self.volumetric()?.paddle.as_ref()?.pose.ray_hit(
            self.studio_camera()?.pose.position,
            ray,
            include_handle,
        )
    }

    fn studio_paddle_pose(&self) -> Option<([f64; 3], f64)> {
        Some(self.volumetric()?.paddle.as_ref()?.pose.studio_pose())
    }

    fn bound_studio_paddle(&self, center: [f64; 3], angle: f64) -> Option<([f64; 3], f64)> {
        Some(
            self.volumetric()?
                .paddle
                .as_ref()?
                .pose
                .target(center, angle)
                .ok()?
                .studio_pose(),
        )
    }

    fn studio_paddle_at(&self, center: [f64; 3], angle: f64) -> bool {
        self.volumetric()
            .and_then(|volume| volume.paddle.as_ref())
            .is_some_and(|paddle| paddle.pose.at_target(center, angle))
    }

    fn effective_studio_wind(&self) -> Option<[f64; 3]> {
        if let Some(wind) = &self.playback_wind {
            return Some(wind.effective);
        }
        self.basic
            .as_ref()
            .map(|basic| basic.recipe.wind_at(basic.state.time()))
            .or_else(|| {
                self.volumetric().map(|volume| {
                    volume
                        .recipe
                        .wind_at(f64::from(volume.step_count) * SIMULATION_DT)
                })
            })
    }
}

#[cfg(test)]
mod spell_profile_tests {
    use super::*;
    use crate::{
        context,
        scene::CoreScene,
        session::{Command, SpellAim, SpellId},
    };

    #[test]
    #[ignore = "Metal sous verrou TCP 47391"]
    fn basic_does_not_keep_spell_brushes() {
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let arena = crate::recipe::native("arene").unwrap();
        let grid = arena.grid(Tier::M);
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            arena,
            grid,
        )
        .unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(&device, &queue, "arene", [320, 240]).unwrap());
        core.bind_scene().unwrap();
        core.resize(320, 240).unwrap();
        let json = |tools: &[Brush]| serde_json::to_value(tools).unwrap();
        let own = json(&core.volume.as_ref().unwrap().tool_brushes);
        core.apply_commands(&[Command::CastSpell {
            id: SpellId::Mur,
            aim: SpellAim {
                origin: [0.2, 1.1, 1.7],
                point: [0.1, 0.45, 0.],
            },
        }])
        .unwrap();
        core.step();
        assert_ne!(
            json(&core.volume.as_ref().unwrap().tool_brushes),
            own,
            "le mur doit être actif avant le passage en Basique"
        );
        let _ = core.set_render_profile("basic").unwrap();
        assert_eq!(
            json(&core.basic.as_ref().unwrap().tools),
            own,
            "Basique ne doit garder que les outils hors sort"
        );
        core.dispose();
    }
}
