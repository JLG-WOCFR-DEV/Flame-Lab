//! Native export targets. The ordinary render path never allocates or reads these.
use super::{camera::*, *};
use crate::{
    field::{Field, Readback},
    sim::VolumetricCore,
};

/// Recompose the last presented volume and scene at native viewport resolution,
/// retaining its temporal history, uniforms, jitter, and simulation clock.
pub(crate) fn photo(v: &VolumetricCore) -> Readback {
    let r = &v.render;
    let target = post::target(&v.device, "Photo", r.size, r.format);
    let mut enc = v.device.create_command_encoder(&Default::default());
    r.encode_composite(&mut enc, r.resolved_index, Some(&target.view), None);
    v.queue.submit([enc.finish()]);
    target.copy_to_buffer(&v.device, &v.queue, 4)
}

/// Keep the first moving clip frame continuous with the last studio frame.
pub(crate) fn copy_history(from: &Render, to: &mut Render, enc: &mut wgpu::CommandEncoder) {
    if from.size != to.size || from.post.volume.texture.size() != to.post.volume.texture.size() {
        return;
    }
    for (a, b) in from.post.history.iter().zip(&to.post.history).chain([
        (&from.light, &to.light),
        (&from.raw, &to.raw),
        (&from.occupancy, &to.occupancy),
    ]) {
        enc.copy_texture_to_texture(
            a.texture.as_image_copy(),
            b.texture.as_image_copy(),
            a.texture.size(),
        );
    }
    to.history = from.history.clone();
    to.write_index = from.write_index;
    to.resolved_index = from.resolved_index;
}

fn square_camera(view: &Camera, grid: &Grid, fit: bool) -> Camera {
    let mut camera = view.clone();
    camera.aspect = 1.;
    camera.framing_offset = 0.;
    if !fit {
        return camera;
    }
    let forward = normalize(sub(view.pose.target, view.pose.position));
    let mut right = cross(forward, [0., 1., 0.]);
    if dot(right, right) < 1e-12 {
        right = cross(forward, [0., 0., -1.]);
    }
    let right = normalize(right);
    let up = cross(right, forward);
    let half = grid.world_size.map(|x| x * 0.5);
    let centre = [0., half[1], 0.];
    let slope = (view.pose.fov.to_radians() * 0.5).tan() * 0.96;
    let mut distance = 0f64;
    let mut depth = 0f64;
    for corner in 0..8 {
        let d = std::array::from_fn(|i| {
            if corner & (1 << i) == 0 {
                -half[i]
            } else {
                half[i]
            }
        });
        let z = dot(d, forward);
        distance = distance.max(dot(d, right).abs().max(dot(d, up).abs()) / slope - z);
        depth = depth.max(z);
    }
    camera.pose.target = centre;
    camera.pose.position = std::array::from_fn(|i| centre[i] - distance * forward[i]);
    camera.near = camera.near.min((distance - depth) * 0.5);
    camera.far = camera.far.max((distance + depth) * 2.);
    camera
}

const CAPTURE_SHADER: &str = r#"
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.0-1.0,0,1);
}
@group(0) @binding(0) var marches:texture_2d_array<f32>;
@fragment fn average(@builtin(position) p:vec4f)->@location(0) vec4f {
    var sum=vec4f(0);
    for(var i=0;i<8;i++){ sum=quantizeToF16(sum+textureLoad(marches,vec2i(p.xy),i,0)/8.0); }
    return sum;
}
@group(0) @binding(1) var fire:texture_2d<f32>;
@group(0) @binding(2) var halo:texture_2d<f32>;
@group(0) @binding(3) var linear_s:sampler;
@fragment fn radiance(@builtin(position) p:vec4f)->@location(0) vec4f {
    let uv=p.xy/CAPTURE_SIDE;
    let v=textureSampleLevel(fire,linear_s,uv,0);
    return vec4f(v.rgb+textureSampleLevel(halo,linear_s,uv,0).rgb,v.a);
}
"#;

/// Used exclusively on an independent export simulation. Bindings and the eight
/// jitter layers are allocated once for the whole sheet.
pub struct SheetCapture {
    camera: Camera,
    layers: wgpu::Texture,
    average: Draw,
    radiance: Draw,
    output: Field,
}
impl SheetCapture {
    pub fn new(
        v: &mut VolumetricCore,
        studio_view: &Camera,
        side: u32,
        fit: bool,
    ) -> Result<Self, String> {
        if !matches!(side, 256 | 512) {
            return Err("Case de planche invalide".into());
        }
        let camera = square_camera(studio_view, &v.grid, fit && v.recipe_id() != "couloir");
        let march_side = side * 2;
        v.resize(side, side)?;
        let r = &mut v.render;
        // Only the volume is supersampled. Depth and C137 sprites must retain
        // their final pixel size. The first bloom level is always 512 square.
        r.params.temporal_blend = 0.;
        r.post.dispose();
        r.post = post::Post::new(&v.device, [side; 2], 2., 512. / f64::from(side), &r.linear);
        r.bind_composite(&v.device);
        r.camera = studio_view.clone();
        let far = r.fallback_depth.create_view(&Default::default());
        let opaque = std::mem::replace(&mut r.scene_depth, far);
        r.rebind_depth(&v.device);
        r.scene_depth = opaque; // particle bindings retain the geometry depth
        r.resolved_index = 0;
        let format = wgpu::TextureFormat::Rgba16Float;
        let layers = v.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Huit marches C79"),
            size: wgpu::Extent3d {
                width: march_side,
                height: march_side,
                depth_or_array_layers: 8,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let shader = module(
            &v.device,
            "Planche HDR",
            CAPTURE_SHADER.replace("CAPTURE_SIDE", &format!("{side}.0")),
        );
        let average = draw(
            &v.device,
            &shader,
            "average",
            format,
            &[(
                0,
                wgpu::BindingResource::TextureView(&layers.create_view(&Default::default())),
            )],
        );
        let radiance = draw(
            &v.device,
            &shader,
            "radiance",
            wgpu::TextureFormat::Rgba32Float,
            &[
                (1, tex(r.hdr_before_halo())),
                (2, tex(r.bloom_field())),
                (3, sampler(&r.linear)),
            ],
        );
        let output = post::target(
            &v.device,
            "Capture HDR",
            [side; 2],
            wgpu::TextureFormat::Rgba32Float,
        );
        Ok(Self {
            camera,
            layers,
            average,
            radiance,
            output,
        })
    }

    pub fn read(&self, v: &mut VolumetricCore) -> Result<Readback, String> {
        let time = f64::from(v.step_count) * crate::sim::SIMULATION_DT;
        let r = &mut v.render;
        let previous = std::mem::replace(&mut r.camera, self.camera.clone());
        let mut enc = v.device.create_command_encoder(&Default::default());
        if let Some(scene) = &mut v.scene {
            scene.encode(
                &mut enc,
                &r.camera,
                r.params.light_direction,
                &v.recipe.brushes,
                &v.tool_brushes,
                time,
                None,
            )?;
            if let Some(p) = &mut v.paddle {
                crate::scene::paddle::PaddleDraw::encode(&scene.pass, p, &mut enc);
            }
        }
        v.queue.submit([enc.finish()]);
        for i in 0..8 {
            let mut enc = v.device.create_command_encoder(&Default::default());
            r.sync(&v.queue, time, i, false);
            if i == 0 {
                r.encode_lighting(&mut enc, None, 0..3);
            }
            r.encode_raymarch(&mut enc, None);
            let mut dst = self.layers.as_image_copy();
            dst.origin.z = i;
            let march = &r.post.volume.texture;
            enc.copy_texture_to_texture(march.as_image_copy(), dst, march.size());
            v.queue.submit([enc.finish()]);
        }
        let mut enc = v.device.create_command_encoder(&Default::default());
        draw_pass(
            &mut enc,
            Some(&self.average),
            &r.post.volume.view,
            "Moyenne des huit marches",
            None,
        );
        if let Some(e) = &r.embers {
            e.encode(
                &mut enc,
                &v.queue,
                0,
                &r.camera,
                r.size,
                r.params.soot_extinction,
            );
        }
        r.encode_bloom(&mut enc, 0, None);
        draw_pass(
            &mut enc,
            Some(&self.radiance),
            &self.output.view,
            "Volume et halo",
            None,
        );
        v.queue.submit([enc.finish()]);
        r.camera = previous;
        Ok(self.output.copy_to_buffer(&v.device, &v.queue, 16))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{grid::Tier, recipe};
    use serde_json::json;

    #[test]
    fn square_pose_matches_c79_for_oblique_and_vertical_views() {
        let recipe = recipe::native("bois").unwrap();
        let grid = recipe.grid(Tier::M);
        for position in [[1.78, 0.92, 2.25], [0., 4., 0.], [0., -1., 0.]] {
            let pose = CameraPose {
                position,
                target: [0., 0.66, 0.],
                fov: 40.,
            };
            let mut view = Camera::new(pose.clone(), grid.world_size[1], [333, 207]).unwrap();
            view.framing_offset = 0.15;
            let unfitted = square_camera(&view, &grid, false);
            assert_eq!(unfitted.pose, pose);
            assert_eq!((unfitted.aspect, unfitted.framing_offset), (1., 0.));
            let origin = grid.origin();
            let maximum: V3 = std::array::from_fn(|i| origin[i] + grid.world_size[i]);
            let input = json!([{
                "position":position, "forward":normalize(sub(pose.target,position)),
                "fov":pose.fov, "near":view.near,"far":view.far
            },origin,maximum]);
            let oracle = std::process::Command::new("node")
                .current_dir(concat!(env!("CARGO_MANIFEST_DIR"),"/../.."))
                .args(["--experimental-strip-types","--input-type=module","-e",
                    "import {fitBoxView} from './src/core/persistence/sheetFraming.ts'; console.log(JSON.stringify(fitBoxView(...JSON.parse(process.argv[1]))));",
                    &input.to_string()]).output().unwrap();
            assert!(
                oracle.status.success(),
                "{}",
                String::from_utf8_lossy(&oracle.stderr)
            );
            let reference: serde_json::Value = serde_json::from_slice(&oracle.stdout).unwrap();
            let fitted = square_camera(&view, &grid, true);
            let close = |actual: f64, expected: &serde_json::Value| {
                assert!((actual - expected.as_f64().unwrap()).abs() < 1e-12)
            };
            for (i, p) in fitted.pose.position.iter().enumerate() {
                close(*p, &reference["position"][i]);
            }
            close(fitted.near, &reference["near"]);
            close(fitted.far, &reference["far"]);
            assert_eq!((fitted.aspect, fitted.framing_offset), (1., 0.));
            assert_eq!(view.pose, pose);
            assert_eq!(view.framing_offset, 0.15);
        }
    }
}
