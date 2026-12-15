//! Isolated GPU pass costs; do not sum these with overlapping full-frame intervals.
use flame_core::sim::VolumetricCore as Core;
use flame_core::{context::*, render::PostEffect};
use serde_json::json;
use std::{error::Error, fs, path::Path};

pub fn run(
    core: &mut Core,
    frames: u32,
    warmup: u32,
    out: &Path,
    native_march: bool,
) -> Result<(), Box<dyn Error>> {
    core.reset();
    let steps = if native_march { 120 } else { 480 };
    for _ in 0..steps {
        core.frame(None, true, false, None);
        super::wait(&core.device)?;
    }
    for _ in 0..32 {
        core.frame(None, false, false, None);
        super::wait(&core.device)?;
    }
    let mut summaries = vec![];
    for (name, effect) in PostEffect::ALL {
        if native_march && !matches!(effect, PostEffect::Occupancy | PostEffect::Raymarch) {
            continue;
        }
        // A disabled occupancy pass has no GPU work or valid Metal timestamp.
        if native_march && matches!(effect, PostEffect::Occupancy) && !core.render.params().skip() {
            continue;
        }
        for f in 0..warmup + frames {
            let mut encoder = core.device.create_command_encoder(&Default::default());
            let measured = f.checked_sub(warmup);
            core.render.encode_post_profile(
                &mut encoder,
                &core.queue,
                effect,
                measured.map(|i| (&core.timestamps, i)),
            );
            core.queue.submit([encoder.finish()]);
            super::wait(&core.device)?;
        }
        let sections = effect.sections();
        let count = (sections.end - sections.start) as usize;
        let mut encoder = core.device.create_command_encoder(&Default::default());
        for f in 0..frames {
            let offset = (f % FRAMES_PER_QUERY_SET) * QUERIES_PER_FRAME;
            encoder.resolve_query_set(
                &core.timestamps.queries[(f / FRAMES_PER_QUERY_SET) as usize],
                offset + sections.start * 2..offset + sections.end * 2,
                &core.timestamps.query_resolve,
                u64::from(f * TIMESTAMP_STRIDE) * 8,
            );
        }
        let size = u64::from(frames * TIMESTAMP_STRIDE) * 8;
        encoder.copy_buffer_to_buffer(
            &core.timestamps.query_resolve,
            0,
            &core.timestamps.query_read,
            0,
            size,
        );
        core.queue.submit([encoder.finish()]);
        let bytes = super::read(&core.device, &core.timestamps.query_read, size)?;
        fs::write(out.join(format!("{name}-timestamps.bin")), &bytes)?;
        let ticks: Vec<u64> = bytes
            .as_chunks::<8>()
            .0
            .iter()
            .map(|b| u64::from_le_bytes(*b))
            .collect();
        let mut rows = vec![];
        let mut previous_end = 0;
        for frame in ticks.as_chunks::<{ TIMESTAMP_STRIDE as usize }>().0 {
            let mut ranges: Vec<_> = frame[..count * 2]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|t| (t[0], t[1]))
                .collect();
            ranges.sort_unstable();
            assert!(ranges[0].0 >= previous_end, "inter-frame timestamp overlap");
            let mut end = 0;
            let mut union = 0;
            for (a, b) in ranges {
                assert!(a > 0 && b >= a, "invalid GPU interval");
                if b > end {
                    union += b - a.max(end);
                    end = b;
                }
            }
            previous_end = end;
            rows.push(union as f64 * f64::from(core.queue.get_timestamp_period()) / 1e6);
        }
        let mut sorted = rows.clone();
        sorted.sort_by(f64::total_cmp);
        let len = sorted.len();
        let median = (sorted[(len - 1) / 2] + sorted[len / 2]) / 2.;
        summaries.push(json!({"effect":name,"medianMs":median,"p95Ms":sorted[(len * 95).div_ceil(100)-1],"rowsMs":rows,"sections":SECTIONS[sections.start as usize..sections.end as usize].to_vec(),"ticks":ticks.iter().map(u64::to_string).collect::<Vec<_>>() }));
        println!("Isolated {name}: {median:.6} ms median, {frames} samples");
    }
    fs::write(
        out.join("post-costs.json"),
        serde_json::to_string_pretty(
            &json!({"method":"isolated GPU timestamp union; warmed existing targets; wait after every submission; read once after each campaign","time":f64::from(steps)/60.,"nativeMarch":native_march,"recipe":core.recipe_id(),"grid":core.grid,"warmup":warmup,"frames":frames,"timestampStride":TIMESTAMP_STRIDE,"timestampPeriodNs":core.queue.get_timestamp_period(),"resolution":core.render.size(),"params":core.render.params(),"effects":summaries}),
        )?,
    )?;
    Ok(())
}
