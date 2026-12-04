use super::*;
use crate::{documents::OpenScene, native::FORMAT};
use flame_core::{
    context,
    grid::Tier,
    recipe,
    session::{Command as SceneCommand, StudioView},
};
use std::io::BufReader;
use std::process::Command;

fn decode(path: &Path) -> ([u32; 2], Vec<u8>) {
    let reader = BufReader::new(std::fs::File::open(&path).unwrap());
    let mut r = png::Decoder::new(reader).read_info().unwrap();
    let mut data = vec![0; r.output_buffer_size().unwrap()];
    let info = r.next_frame(&mut data).unwrap();
    assert_eq!(info.color_type, png::ColorType::Rgba);
    ([info.width, info.height], data)
}

#[test]
fn c79_layout_cadence_weights_and_colors_match_tsl() {
    let result=Command::new("node").current_dir(concat!(env!("CARGO_MANIFEST_DIR"),"/../.."))
        .args(["--experimental-strip-types","--input-type=module","-e",r#"
import {planSheet,encodePixel,loopWeight} from './src/core/persistence/flipbook.ts';
const counts=[16,36,64],durations=[1,2,4],out=[];
for(const count of counts)for(const seconds of durations)for(const loop of [false,true]) {
 const p=planSheet(count,count===16?512:256,seconds,loop);
 out.push([count,seconds,loop,p.layout.width,p.stepsPerImage,p.captures]);
}
const head=[1,0.5,0.25,0.5],tail=[0.125,0.25,0.5,0.25];
const colors=[0,1,2,3].map(i=>{const w=loopWeight(i,4),p=new Uint8Array(4);encodePixel(...tail.map((v,c)=>v+(head[c]-v)*w),1,p,0);return [...p];});
console.log(JSON.stringify({out,colors}));
"#]).output().unwrap();
    assert!(result.status.success());
    let reference: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
    for row in reference["out"].as_array().unwrap() {
        let o = Options {
            count: row[0].as_u64().unwrap() as usize,
            seconds: row[1].as_u64().unwrap() as usize,
            looping: row[2].as_bool().unwrap(),
            fit: true,
        };
        assert_eq!(
            serde_json::json!([
                o.count,
                o.seconds,
                o.looping,
                o.count.isqrt() * o.side(),
                o.steps(),
                o.count + o.overlap()
            ]),
            *row
        );
    }
    let bytes = |v: [f32; 4]| {
        v.into_iter()
            .flat_map(|x| x.to_le_bytes())
            .collect::<Vec<_>>()
    };
    let head = bytes([1., 0.5, 0.25, 0.5]);
    let tail = bytes([0.125, 0.25, 0.5, 0.25]);
    let mut sheet = [0; 16];
    for j in 0..4 {
        tile(
            &mut sheet,
            2,
            1,
            j,
            &tail,
            Some((&head, (j + 1) as f64 / 5.)),
        )
        .unwrap();
        assert_eq!(
            serde_json::json!(&sheet[4 * j..4 * j + 4]),
            reference["colors"][j]
        );
    }
    assert!(tile(&mut sheet, 2, 1, 0, &bytes([f32::NAN; 4]), None).is_err());
}

#[test]
fn cancel_after_encoding_preserves_destination_and_discards_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("photo.png");
    std::fs::write(&path, b"ancienne photo").unwrap();
    let pending = || Pending {
        file: NamedTempFile::new_in(&dir).unwrap(),
        path: path.clone(),
    };
    let progress = Progress::default();
    assert!(pending().publish(&progress).is_err());
    progress.cancel();
    assert!(pending().publish(&progress).is_err());
    assert_eq!(std::fs::read(path).unwrap(), b"ancienne photo");
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

pub(crate) fn metal() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(context::request_device(&adapter)).unwrap()
}

#[test]
#[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
fn export_playhead_preserves_live_spectacle_and_pyro_vj() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal();
    let doc = crate::controls::default_document("brasier", Tier::S, None).unwrap();
    let recipe = recipe::native("brasier").unwrap();
    let grid = recipe.grid(Tier::S);
    let mut live = Core::with_native_grid(device, queue, FORMAT, recipe, grid).unwrap();
    live.apply_commands(&[SceneCommand::RecipeDocument {
        document: doc.value().clone(),
        profile: "basic".into(),
    }])
    .unwrap();
    let mut show = Playhead {
        playback: Some((
            spectacle::Playback::score(&doc, false).unwrap(),
            ManualTools::default(),
        )),
        ..Playhead::default()
    };
    for _ in 0..300 {
        show.advance(&mut live, &doc).unwrap();
    }
    let mut copy = export_copy(&live, "basic", [32, 24]).unwrap();
    let mut export = show.clone();
    export.advance(&mut copy, &doc).unwrap();
    assert_eq!(copy.simulation_step(), 301);
    assert_eq!(export.playback.as_ref().unwrap().0.cue(), Some("Brise"));
    assert_eq!(live.simulation_step(), 300);
    assert_eq!(show.playback.as_ref().unwrap().0.cue(), Some("Feu établi"));
    show.advance(&mut live, &doc).unwrap();
    assert_eq!(live.effective_studio_wind(), copy.effective_studio_wind());

    live.apply_commands(&[SceneCommand::PlaybackWind { wind: None }])
        .unwrap();
    let authored = live.effective_studio_wind();
    let mut vj = Playhead {
        playback: Some((
            spectacle::Playback::vj(&doc).unwrap(),
            ManualTools::default(),
        )),
        observation: Some(Observation {
            at: 1.,
            bass: 0.9,
            mid: 0.1,
            treble: 0.1,
        }),
        ..Playhead::default()
    };
    let mut copy = export_copy(&live, "basic", [32, 24]).unwrap();
    let mut export = vj.clone();
    export.advance(&mut copy, &doc).unwrap();
    let first_wind = copy.effective_studio_wind();
    assert_ne!(first_wind, authored);
    assert!(export.playback.as_ref().unwrap().1.jet_active());
    for _ in 0..12 {
        export.advance(&mut copy, &doc).unwrap();
    }
    assert_eq!(copy.effective_studio_wind(), authored);
    assert!(!export.playback.as_ref().unwrap().1.jet_active());
    assert_eq!(live.simulation_step(), 301);
    assert_eq!(live.effective_studio_wind(), authored);
    vj.advance(&mut live, &doc).unwrap();
    assert_eq!(live.effective_studio_wind(), first_wind);
    assert!(vj.playback.as_ref().unwrap().1.jet_active());
}

#[test]
#[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
fn c146_exports_restore_scene_and_decode() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal();
    let doc = OpenScene::initial(Tier::M).document;
    let r = recipe::native("bois").unwrap();
    let grid = r.grid(Tier::M);
    let mut core = Core::with_native_grid(device, queue, FORMAT, r, grid).unwrap();
    core.apply_commands(&[SceneCommand::RecipeDocument {
        document: doc.value().clone(),
        profile: "balanced".into(),
    }])
    .unwrap();
    let size = [333, 207]; // a row has 204 padding bytes
    core.resize(size[0], size[1]).unwrap();
    let progress = Progress::default();
    for _ in 0..524 {
        core.step();
    }
    core.frame(None, false, false, None);
    let snapshot = |core: &Core| {
        (
            core.simulation_step(),
            core.render_count,
            core.get_camera_pose(),
            core.settings(),
            core.render.size(),
        )
    };
    let before = snapshot(&core);
    let visual = |core: &Core| {
        let copy = export_photo(core).unwrap().1;
        rgba(Progress::default().read(&core.device, copy).unwrap())
    };
    let original = visual(&core);
    let displayed = core
        .render
        .output
        .copy_to_buffer(&core.device, &core.queue, 4);
    assert!(
        rgba(Progress::default().read(&core.device, displayed).unwrap()) == original,
        "la photo diffère du viewport"
    );
    let request = |kind| Request {
        kind,
        options: Options::default(),
        size,
        profile: "balanced",
        document: doc.clone(),
        playhead: Playhead::default(),
        paused: false,
    };
    let dir = tempfile::tempdir().unwrap();
    let output = std::env::var_os("FLAME_C146_EXAMPLES").map(PathBuf::from);
    if let Some(path) = &output {
        std::fs::create_dir_all(path).unwrap();
    }
    let example = |from: &Path, name: &str| {
        if let Some(out) = &output {
            std::fs::copy(from, out.join(name)).unwrap();
        }
    };
    let photo = request(Kind::Photo)
        .run(&core, dir.path(), &progress)
        .unwrap()
        .publish(&progress)
        .unwrap();
    let (dim, pixels) = decode(&photo);
    assert_eq!(dim, size);
    assert!(pixels == original, "le PNG diffère de la photo lue");
    assert!(pixels.chunks_exact(4).all(|p| p[3] == 255));
    assert!(
        pixels
            .chunks_exact(4)
            .any(|p| p[0] > p[2].saturating_add(32))
    );
    assert_eq!(progress.reads.load(Ordering::Acquire), 1);
    example(&photo, "photo.png");
    // Cancel after submission of the first real staging buffer, before publish.
    let stopped = Progress::default();
    let (end, watch) = std::sync::mpsc::channel::<()>();
    let result = std::thread::scope(|s| {
        let token = &stopped;
        s.spawn(move || {
            while token.reads.load(Ordering::Acquire) == 0 {
                if !matches!(
                    watch.recv_timeout(Duration::from_millis(1)),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                ) {
                    return;
                }
            }
            token.cancel();
        });
        let r = request(Kind::Sheet).run(&core, dir.path(), &stopped);
        end.send(()).ok();
        r
    });
    assert!(matches!(result,Err(ref message) if message.contains("annulé")));
    assert_eq!(stopped.reads.load(Ordering::Acquire), 1);
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    assert_eq!(snapshot(&core), before);
    assert!(visual(&core) == original, "la scène affichée a changé");

    let sheet = request(Kind::Sheet)
        .run(&core, dir.path(), &progress)
        .unwrap()
        .publish(&progress)
        .unwrap();
    let (dim, pixels) = decode(&sheet);
    assert_eq!(dim, [2048; 2]);
    for tile in 0..16 {
        let start = (tile / 4 * 512 * 2048 + tile % 4 * 512) * 4;
        let rows = (0..512).map(|y| &pixels[start + y * 2048 * 4..start + y * 2048 * 4 + 512 * 4]);
        let mut partial = 0;
        for row in rows {
            for p in row.chunks_exact(4) {
                if p[3] == 0 {
                    assert_eq!(p, [0; 4]);
                } else if p[3] < 255 {
                    partial += 1;
                }
            }
        }
        assert!(partial > 64, "case {tile} vide");
        assert_eq!(&pixels[start..start + 4], &[0; 4]);
    }
    assert_eq!(progress.reads.load(Ordering::Acquire), 21);
    example(&sheet, "planche-bois-4x4.png");
    let mut clip = request(Kind::Clip);
    clip.options.seconds = 1;
    let path = clip
        .run(&core, dir.path(), &progress)
        .unwrap()
        .publish(&progress)
        .unwrap();
    let ext = path.extension().unwrap().to_str().unwrap();
    example(&path, &format!("clip.{ext}"));
    if ext == "webm" {
        let decoded = Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(&path)
            .args([
                "-vf",
                "select=eq(n\\,0)+eq(n\\,29)",
                "-fps_mode",
                "passthrough",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "pipe:1",
            ])
            .output()
            .unwrap();
        assert!(
            decoded.status.success(),
            "{}",
            String::from_utf8_lossy(&decoded.stderr)
        );
        let n = (size[0] * size[1] * 4) as usize;
        assert_eq!(decoded.stdout.len(), 2 * n);
        assert_ne!(&decoded.stdout[..n], &decoded.stdout[n..]);
    } else {
        let mut reader = png::Decoder::new(BufReader::new(std::fs::File::open(&path).unwrap()))
            .read_info()
            .unwrap();
        assert_eq!(reader.info().animation_control.unwrap().num_frames, 30);
        let mut buf = vec![0; reader.output_buffer_size().unwrap()];
        reader.next_frame(&mut buf).unwrap();
        let first = buf.clone();
        for _ in 1..30 {
            reader.next_frame(&mut buf).unwrap();
        }
        assert_ne!(buf, first);
    }
    assert_eq!(progress.reads.load(Ordering::Acquire), 51);
    assert_eq!(snapshot(&core), before);
    assert!(visual(&core) == original, "la scène affichée a changé");
    // After checking the original scene, advance both branches and compare the
    // persistent solver fields. These diagnostic reads are outside both frames.
    let mut twin = export_copy(&core, "balanced", size).unwrap();
    for _ in 0..2 {
        core.step();
        twin.step();
    }
    let diagnostic = Progress::default();
    for (a, b) in [
        (&core.scalars, &twin.scalars),
        (&core.velocity, &twin.velocity),
    ] {
        let read = |f: &flame_core::field::Field| {
            diagnostic
                .read(&core.device, f.copy_to_buffer(&core.device, &core.queue, 8))
                .unwrap()
        };
        assert!(read(a) == read(b), "les deux pas de la copie divergent");
    }
    eprintln!(
        "524 pas conservés ; photo 333×207, planche 16+4, clip {ext} 30 images ; 51 lectures demandées ; annulation à la première lecture"
    );
}

#[test]
#[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
fn presented_frames_issue_no_gpu_readback_requests() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal();
    let recipe = recipe::native("bois").unwrap();
    let grid = recipe.grid(Tier::S);
    let mut core = Core::with_native_grid(device, queue, FORMAT, recipe, grid).unwrap();
    let document = crate::controls::default_document("bois", Tier::S, None).unwrap();
    core.apply_commands(&[SceneCommand::RecipeDocument {
        document: document.value().clone(),
        profile: "balanced".into(),
    }])
    .unwrap();
    let target = core
        .device
        .create_texture(&wgpu::TextureDescriptor {
            label: Some("Présentation hors fenêtre"),
            size: wgpu::Extent3d {
                width: 80,
                height: 60,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default());
    for profile in ["balanced", "basic"] {
        if profile == "basic" {
            let _ = core.set_render_profile(profile).unwrap();
        }
        core.resize(80, 60).unwrap();
        let before = context::gpu_readback_requests();
        let mut presentation_requests = 0;
        for _ in 0..8 {
            core.step();
            let after_step = context::gpu_readback_requests();
            core.frame(None, false, false, Some(&target));
            presentation_requests += context::gpu_readback_requests() - after_step;
        }
        assert_eq!(
            presentation_requests, 0,
            "lectures GPU pendant 8 présentations du profil {profile}"
        );
        assert_eq!(
            context::gpu_readback_requests() - before,
            0,
            "lectures GPU pendant 8 pas et présentations du profil {profile}"
        );

        let (_, copy) = export_photo(&core).unwrap();
        Progress::default().read(&core.device, copy).unwrap();
        assert_eq!(
            context::gpu_readback_requests() - before,
            2,
            "copie et map de la photo"
        );
        eprintln!("{profile} : 0 demande sur 8 frames, puis 2 demandes pour la photo");
    }
}

#[test]
fn presentation_has_no_image_readback() {
    let between = |source: &'static str, from: &str, to: &str| {
        source.split_once(from).unwrap().1.split_once(to).unwrap().0
    };
    for body in [
        between(
            include_str!("../native.rs"),
            "pub fn render(",
            "fn end_trace_frame(",
        ),
        between(
            include_str!("../../../flame-core/src/sim.rs"),
            "pub fn frame(",
            "pub fn resolve_timestamps(",
        ),
        between(
            include_str!("../../../flame-core/src/sim/basic.rs"),
            "pub fn frame(",
            "pub fn step(",
        ),
        between(
            include_str!("../../../flame-core/src/render.rs"),
            "pub fn encode(",
            "pub fn encode_post_profile(",
        ),
    ] {
        for call in [
            "copy_image(",
            "copy_to_buffer(",
            "copy_texture_to_buffer(",
            "map_async(",
            "map_gpu_readback(",
            "export_photo(",
            "export_clip_frame(",
            ".poll(",
        ] {
            assert!(
                !body.contains(call),
                "lecture dans la présentation : {call}"
            );
        }
    }
}

#[test]
fn macos_without_ffmpeg_encodes_all_apng_frames() {
    let dir = tempfile::tempdir().unwrap();
    let mut file = NamedTempFile::new_in(&dir).unwrap();
    let size = [17, 11];
    let frame = |i: u8| [i, 128, 255 - i, 255].repeat((size[0] * size[1]) as usize);
    let p = Progress::default();
    let mut m = Movie::apng(&mut file, size, 30).unwrap();
    for i in 0..30 {
        m.frame(&frame(i), &p).unwrap();
    }
    assert_eq!(m.finish(&p).unwrap(), "apng");
    let mut reader = png::Decoder::new(BufReader::new(std::fs::File::open(file.path()).unwrap()))
        .read_info()
        .unwrap();
    assert_eq!(reader.info().animation_control.unwrap().num_frames, 30);
    let mut bytes = vec![0; reader.output_buffer_size().unwrap()];
    for i in 0..30 {
        reader.next_frame(&mut bytes).unwrap();
        assert_eq!(bytes, frame(i));
        let f = reader.info().frame_control.unwrap();
        assert_eq!((f.delay_num, f.delay_den), (1, 30));
    }
}

#[test]
#[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
fn c146_torche_large_sheets_and_paused_basic_clip() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal();
    let recipe = recipe::native("torche").unwrap();
    let grid = recipe.grid(Tier::M);
    let doc = crate::controls::default_document("torche", Tier::M, None).unwrap();
    let mut core = Core::with_native_grid(device, queue, FORMAT, recipe, grid).unwrap();
    core.apply_commands(&[SceneCommand::RecipeDocument {
        document: doc.value().clone(),
        profile: "balanced".into(),
    }])
    .unwrap();
    let size = [162, 108];
    core.resize(size[0], size[1]).unwrap();
    let request = |kind, count, seconds| Request {
        kind,
        options: Options {
            count,
            seconds,
            ..Options::default()
        },
        size,
        profile: "balanced",
        document: doc.clone(),
        playhead: Playhead::default(),
        paused: true,
    };
    let dir = tempfile::tempdir().unwrap();
    for (count, seconds, step) in [(36, 1, 792), (64, 2, 946)] {
        while core.simulation_step() < step {
            core.step();
        }
        core.frame(None, false, false, None);
        let photo = export_photo(&core).unwrap().1;
        let progress = Progress::default();
        let before = progress.read(&core.device, photo).unwrap();
        let path = request(Kind::Sheet, count, seconds)
            .run(&core, dir.path(), &progress)
            .unwrap()
            .publish(&progress)
            .unwrap();
        let (dim, pixels) = decode(&path);
        let cols = count.isqrt();
        assert_eq!(dim, [(cols * 256) as u32; 2]);
        for i in 0..count {
            let at = (i / cols * 256 * cols * 256 + i % cols * 256) * 4;
            assert_eq!(pixels[at + 3], 0);
            assert!(
                (0..256).any(|y| {
                    let first = at + y * cols * 256 * 4;
                    pixels[first..first + 256 * 4]
                        .chunks_exact(4)
                        .any(|p| p[3] > 8 && p[3] < 255)
                }),
                "case {i} vide"
            );
        }
        assert_eq!(
            progress.reads.load(Ordering::Acquire),
            1 + count + count / 4
        );
        assert_eq!(core.simulation_step(), step);
        assert_eq!(
            progress
                .read(&core.device, export_photo(&core).unwrap().1)
                .unwrap(),
            before
        );
        if let Some(out) = std::env::var_os("FLAME_C146_EXAMPLES") {
            let dir = PathBuf::from(out);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::copy(path, dir.join(format!("planche-torche-{cols}x{cols}.png"))).unwrap();
        }
        eprintln!(
            "Torche M au pas {step}, {count} cases, {} lectures de planche",
            count + count / 4
        );
    }
    let _ = core.set_render_profile("basic").unwrap();
    core.resize(size[0], size[1]).unwrap();
    for _ in 0..60 {
        core.step();
    }
    core.frame(None, false, true, None);
    let step = core.simulation_step();
    let p = Progress::default();
    let first = p
        .read(&core.device, export_photo(&core).unwrap().1)
        .unwrap();
    let path = request(Kind::Photo, 16, 1)
        .run(&core, dir.path(), &p)
        .unwrap()
        .publish(&p)
        .unwrap();
    assert_eq!(decode(&path), (size, rgba(first)));
    let mut clip = request(Kind::Clip, 16, 1);
    clip.profile = "basic";
    let p = Progress::default();
    let path = clip
        .run(&core, dir.path(), &p)
        .unwrap()
        .publish(&p)
        .unwrap();
    assert!(std::fs::metadata(path).unwrap().len() > 0);
    assert_eq!(p.reads.load(Ordering::Acquire), 1);
    assert_eq!(p.done.load(Ordering::Acquire), 30);
    assert_eq!(core.simulation_step(), step);
    assert!(
        request(Kind::Sheet, 16, 1)
            .run(&core, dir.path(), &p)
            .is_err()
    );
    eprintln!("Basique en pause, photo exacte, 30 images du clip pour une seule lecture");
}
