use flame_core::{
    grid::Tier,
    quality::{Decision, Direction, Governor, Policy, Settings},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Trace {
    source: Vec<String>,
    initial: Governor,
    operations: Vec<(String, Option<f64>, usize, Option<Policy>)>,
    decisions: Vec<(usize, String, Settings, Option<Tier>)>,
    frames: usize,
}

#[test]
fn typescript_frame_decisions() {
    let fixture = if let Some(path) = std::env::var_os("FLAME_QUALITY_FIXTURE") {
        std::fs::read(path).unwrap()
    } else {
        let run = std::process::Command::new("node")
            .args([
                "--experimental-strip-types",
                concat!(env!("CARGO_MANIFEST_DIR"), "/tests/export-quality.mjs"),
            ])
            .output()
            .unwrap();
        assert!(
            run.status.success(),
            "{}",
            String::from_utf8_lossy(&run.stderr)
        );
        run.stdout
    };
    let traces: Vec<Trace> = serde_json::from_slice(&fixture).unwrap();
    let mut total_frames = 0;
    let mut total_decisions = 0;
    for (segment, trace) in traces.into_iter().enumerate() {
        let mut governor = trace.initial;
        let mut expected = trace.decisions.into_iter().peekable();
        let mut index = 0;
        for (operation, value, count, policy) in trace.operations {
            for _ in 0..count {
                let decision = match operation.as_str() {
                    "advance" => governor.advance(value.unwrap_or(f64::NAN), policy.unwrap()),
                    "resetQualityTiming" => {
                        governor.reset_timing();
                        None
                    }
                    "rearmQualityRetries" => {
                        governor.rearm_retries();
                        None
                    }
                    "withOctaveCeiling" => {
                        let octaves = value.map_or(governor.settings.detail_octaves, |v| {
                            v.round().clamp(0., 2.) as u8
                        });
                        governor.set_octave_ceiling(octaves);
                        None
                    }
                    _ => panic!("unknown operation {operation}"),
                };
                let reference = expected.next_if(|entry| entry.0 == index).map(
                    |(_, direction, settings, suggested_tier)| Decision {
                        direction: match direction.as_str() {
                            "lower" => Direction::Lower,
                            "raise" => Direction::Raise,
                            "probe" => Direction::Probe,
                            _ => panic!("unknown direction {direction}"),
                        },
                        settings,
                        suggested_tier,
                        profile: None,
                    },
                );
                assert_eq!(
                    decision, reference,
                    "segment {segment}, operation {index}, source {:?}",
                    trace.source
                );
                total_decisions += usize::from(decision.is_some());
                index += 1;
            }
        }
        assert!(expected.next().is_none());
        assert_eq!(index, trace.frames);
        total_frames += index;
    }
    assert!(total_frames > 60_000 && total_decisions > 100);
    println!("TS/Rust: {total_frames} operations, {total_decisions} decisions");
}
