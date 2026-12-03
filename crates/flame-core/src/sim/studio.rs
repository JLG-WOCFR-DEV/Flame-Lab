//! Native studio brushes with the Brasier bed and paddle effects.
use super::{SIMULATION_DT, VolumetricCore};
use crate::{cpu::brushes::MAX_BRUSHES, recipe::Brush, water::Watering};

impl VolumetricCore {
    pub(crate) fn update_studio_watering(&mut self, tools: &[Brush]) -> Result<(), String> {
        let water = tools
            .iter()
            .any(|brush| brush.enabled && brush.id == "outil-eau");
        let bellows = tools
            .iter()
            .any(|brush| brush.enabled && brush.id == "outil-souffle");
        if !water && self.watering.is_none() {
            return Ok(());
        }
        if let Some(watering) = self.brasier_tools(water.then_some([0.; 3]))? {
            let active = water || bellows;
            if active && !watering.studio_brushes {
                watering.can = Default::default();
                watering.bellows = Default::default();
            }
            watering.studio_brushes = active;
        }
        Ok(())
    }

    pub(super) fn native_watering(
        &mut self,
        point: Option<[f64; 3]>,
    ) -> Result<Option<&mut Watering>, String> {
        let watering = self.brasier_tools(point)?;
        if point.is_some() && watering.as_ref().is_some_and(|water| water.studio_brushes) {
            return Err("Arrosage ou souffle déjà piloté par le studio".into());
        }
        Ok(watering)
    }

    pub(super) fn step_studio_water(&mut self) {
        let Some(water) = &mut self.watering else {
            return;
        };
        let source = &self.recipe.brushes[0];
        let height = self.recipe.world_height;
        let brushes = &water.external_tools;
        let active = &brushes[..brushes.len().min(MAX_BRUSHES - self.recipe.brushes.len())];
        let jet = active.iter().find(|brush| brush.id == "outil-eau");
        let bellows = active.iter().find(|brush| brush.id == "outil-souffle");
        let mut impacts = Vec::new();
        let intercepted = self
            .paddle
            .as_mut()
            .is_some_and(|paddle| paddle.runoff(jet, source, height, &mut impacts));
        if !intercepted {
            impacts.extend(jet.into_iter().chain(bellows).cloned());
        }
        if water.wet.water(
            source,
            &impacts,
            height,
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
        if intercepted {
            let tools: Vec<_> = active
                .iter()
                .filter(|brush| brush.id != "outil-eau")
                .cloned()
                .collect();
            self.upload_tool_brushes(&tools).expect("brosses validées");
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use crate::{
        context,
        grid::Tier,
        recipe,
        session::Command,
        sim::{Core, SIMULATION_DT},
    };

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn native_water_and_bellows_resume_after_studio_release() {
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let recipe = recipe::native("brasier").unwrap();
        let grid = recipe.grid(Tier::S);
        let point = recipe.brushes[0].a;
        let mut can = crate::water::Can::default();
        can.held = true;
        can.point = point;
        let jet = can
            .jet(&recipe.brushes[0], recipe.world_height, SIMULATION_DT)
            .unwrap();
        let mut core =
            Core::with_native_grid(device, queue, wgpu::TextureFormat::Bgra8Unorm, recipe, grid)
                .unwrap();
        core.apply_commands(&[Command::StudioBrushes { brushes: vec![jet] }])
            .unwrap();
        let water = |point| Command::Water { point };
        let bellows = |point| Command::Bellows {
            point,
            forward: [0., 0., -1.],
        };
        assert!(
            core.apply_commands(&[water(Some(point))]).is_err(),
            "commande native ignorée par le mode studio"
        );
        assert!(core.apply_commands(&[bellows(Some(point))]).is_err());
        core.step();
        core.apply_commands(&[Command::StudioBrushes { brushes: vec![] }])
            .unwrap();
        let volume = core.volumetric().unwrap();
        assert!(!volume.watering.as_ref().unwrap().studio_brushes);
        let wet = volume.watering.as_ref().unwrap().wet.bed;
        core.apply_commands(&[water(Some(point))]).unwrap();
        for _ in 0..4 {
            core.step();
        }
        let volume = core.volumetric().unwrap();
        assert!(
            volume
                .tool_brushes
                .iter()
                .any(|brush| brush.id == "outil-eau")
        );
        assert_ne!(volume.watering.as_ref().unwrap().wet.bed, wet);
        core.apply_commands(&[water(None), bellows(Some(point))])
            .unwrap();
        core.step();
        assert!(
            core.volumetric()
                .unwrap()
                .tool_brushes
                .iter()
                .any(|brush| brush.id == "outil-souffle")
        );
    }
}
