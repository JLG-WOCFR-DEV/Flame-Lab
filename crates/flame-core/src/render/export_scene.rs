//! An export advances its own simulation. No field or image crosses the CPU here.
use super::*;

pub fn export_copy(source: &Core, profile: &str, size: [u32; 2]) -> Result<Core, String> {
    if size.contains(&0)
        || *size.iter().max().unwrap() > source.device.limits().max_texture_dimension_2d
    {
        return Err("Résolution invalide".into());
    }
    if let Some(b) = &source.basic {
        let basic = Basic {
            state: b.state.clone(),
            camera: b.camera.clone(),
            pass: ApproxPass::new(&source.device, source.format),
            output: crate::render::post::target(
                &source.device,
                "Clip Basique",
                size,
                source.format,
            ),
            recipe: b.recipe.clone(),
            grid: b.grid.clone(),
            params: b.params.clone(),
            look: b.look,
            render_overrides: b.render_overrides.clone(),
            haze: b.haze.clone(),
            decor: b.decor,
            ember_rate: b.ember_rate,
            native_embers: b.native_embers,
            tools: b.tools.clone(),
            approx_tools: b.approx_tools.clone(),
            can: b.can.clone(),
            bellows: b.bellows.clone(),
            wet: b.wet.clone(),
            fire_light: b.fire_light,
            submit_mode: b.submit_mode,
            accumulator: b.accumulator,
            source_palettes: b.source_palettes.clone(),
        };
        return Ok(Core {
            device: source.device.clone(),
            queue: source.queue.clone(),
            format: source.format,
            volume: None,
            basic: Some(basic),
            custom_props: None,
            studio_decor: None,
            show_brushes: source.show_brushes.clone(),
            manual_brushes: source.manual_brushes.clone(),
            external_show: source.external_show,
            playback_wind: source.playback_wind.clone(),
        });
    }
    let from = source.volumetric().ok_or("Scène détruite")?;
    let mut copy = Core::with_native_grid(
        source.device.clone(),
        source.queue.clone(),
        source.format,
        from.recipe.clone(),
        from.grid.clone(),
    )?;
    let v = copy.volume_mut()?;
    v.scene = Some(crate::scene::CoreScene::new(
        &v.device,
        &v.queue,
        from.recipe_id(),
        size,
    )?);
    v.bind_scene()?;
    let _ = copy.set_render_profile_with_grid(profile, false)?;
    copy.resize(size[0], size[1])?;
    copy.show_brushes = source.show_brushes.clone();
    copy.manual_brushes = source.manual_brushes.clone();
    copy.external_show = source.external_show;
    copy.playback_wind = source.playback_wind.clone();
    let to = copy.volume_required()?;
    to.set_camera_pose(from.get_camera_pose())?;
    to.set_framing_offset(from.render.camera().framing_offset);
    let mut params = serde_json::to_value(from.render.params()).unwrap();
    if let Some(look) = from.render.native_look() {
        params.as_object_mut().unwrap().extend(
            serde_json::to_value(look)
                .unwrap()
                .as_object()
                .unwrap()
                .clone(),
        );
    }
    to.set_render_params(&params)?;
    if let Some((profile, mode, reduced)) = from.heat_haze_request() {
        to.set_heat_haze_profile(&profile, mode.as_deref(), reduced)?;
    }
    if let Some(props) = &source.custom_props {
        to.set_props(props)?;
    }
    if let Some(light) = from.scene.as_ref().and_then(|s| s.external_light) {
        to.set_fire_light(light)?;
    }
    if let Some(mode) = from.decor_override {
        to.set_decor_light(mode)?;
    }
    if !from.external_mask.cells().is_empty() {
        to.set_obstacle_mask(from.external_mask.cells())?;
    }
    to.step_count = from.step_count;
    to.render_count = from.render_count;
    to.set_pressure_cycles(from.pressure_cycles)?;
    to.set_ember_rate(from.render.ember_rate())?;
    to.set_tool_brushes(&from.tool_brushes)?;
    to.spells = from.spells.clone();
    to.spell_input = from.spell_input.clone();
    let mut enc = from.device.create_command_encoder(&Default::default());
    if let Some(p) = &from.paddle {
        let (center, angle) = p.pose.studio_pose();
        let shape = if p.pose.has_handle {
            crate::bar::PaddleShape::Paddle
        } else {
            crate::bar::PaddleShape::Bar
        };
        to.place_paddle(shape, center, angle)?;
        p.copy_state(to.paddle.as_mut().unwrap(), &mut enc);
    }
    if let Some(w) = &from.watering {
        let mut water = crate::water::Watering::new(to);
        water.can = w.can.clone();
        water.bellows = w.bellows.clone();
        water.wet = w.wet.clone();
        water.studio_brushes = w.studio_brushes;
        water.external_tools = w.external_tools.clone();
        to.queue.write_texture(
            water.bed.as_image_copy(),
            &water.wet.bed,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(16),
                rows_per_image: None,
            },
            water.bed.size(),
        );
        to.watering = Some(water);
    }
    if let (Some(a), Some(b)) = (&from.cabin, &to.cabin) {
        a.copy_state(b, &mut enc);
    }
    if let (Some(a), Some(b)) = (from.render.ember_state(), to.render.ember_state()) {
        enc.copy_buffer_to_buffer(a, 0, b, 0, a.size());
    }
    let mut field = |a: &Field, b: &Field| {
        enc.copy_texture_to_texture(
            a.texture.as_image_copy(),
            b.texture.as_image_copy(),
            a.texture.size(),
        );
    };
    field(&from.velocity, &to.velocity);
    field(&from.scalars, &to.scalars);
    field(&from.mask, &to.mask);
    for (a, b) in from.pressure.iter().zip(&to.pressure) {
        field(&a.a, &b.a);
        field(&a.solid, &b.solid);
    }
    crate::render::capture::copy_history(&from.render, &mut to.render, &mut enc);
    from.queue.submit([enc.finish()]);
    Ok(copy)
}

/// Returns the physical viewport size and its composed BGRA/RGBA copy (in the
/// core's output format). A Basic capture uses its current CPU particle state.
pub fn export_photo(source: &Core) -> Result<([u32; 2], crate::field::Readback), String> {
    if let Some(b) = &source.basic {
        let size = [b.output.texture.width(), b.output.texture.height()];
        let target =
            crate::render::post::target(&source.device, "Photo Basique", size, source.format);
        let mut pass = ApproxPass::new(&source.device, source.format);
        let mut enc = source.device.create_command_encoder(&Default::default());
        pass.encode(
            &source.queue,
            &mut enc,
            &target.view,
            &b.state,
            &b.camera,
            size,
        );
        source.queue.submit([enc.finish()]);
        Ok((
            size,
            target.copy_to_buffer(&source.device, &source.queue, 4),
        ))
    } else {
        let v = source
            .volumetric()
            .filter(|v| v.render_count != 0)
            .ok_or("En attente de la première image")?;
        Ok((v.render.size(), crate::render::capture::photo(v)))
    }
}

/// Render the private clip simulation at its current step, then copy its output.
pub fn export_clip_frame(core: &mut Core) -> Result<crate::field::Readback, String> {
    core.frame(None, false, false, None);
    let output = match &core.basic {
        Some(b) => &b.output,
        None => &core.volumetric().ok_or("Scène détruite")?.render.output,
    };
    Ok(output.copy_to_buffer(&core.device, &core.queue, 4))
}
