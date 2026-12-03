//! Native studio brushes with the Brasier bed and paddle effects.
use super::{SIMULATION_DT, VolumetricCore};
use crate::cpu::brushes::MAX_BRUSHES;

impl VolumetricCore {
    pub(crate) fn enable_studio_watering(&mut self) -> Result<(), String> {
        let water = self.brasier_tools(Some([0.; 3]))?.expect("arrosage activé");
        water.studio_brushes = true;
        Ok(())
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
