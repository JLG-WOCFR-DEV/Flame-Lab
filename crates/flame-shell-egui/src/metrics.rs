//! CPU timings are handler→frame-start proxies, never input-to-photon claims.
use serde_json::{Value, json};
use std::path::PathBuf;
use web_time::Instant;

pub const RECIPES: [&str; 6] = ["Bougie", "Bois", "Torche", "Brasier", "Lance", "Fumée"];
pub struct Campaign {
    pub start: Instant,
    pub warmup: f64,
    started: bool,
    pub output: Option<PathBuf>,
    pub frames: Vec<f64>,
    pub latency: Vec<f64>,
    last: Option<Instant>,
    pending: Option<Instant>,
    pub events: u64,
    pub completed: bool,
    pub steps: f32,
    pub steps_seen: std::collections::BTreeSet<u32>,
}
impl Default for Campaign {
    fn default() -> Self {
        Self::new()
    }
}
impl Campaign {
    pub fn new() -> Self {
        let output = std::env::var_os("C39_REPORT").map(PathBuf::from);
        let steps = std::env::var("C39_STEPS")
            .ok()
            .and_then(|s| s.parse::<f32>().ok())
            .filter(|v| v.is_finite())
            .unwrap_or(256.)
            .clamp(32., 2048.);
        Self {
            start: Instant::now(),
            started: std::env::var("C39_WAIT_FOR_INPUT").ok().as_deref() != Some("1"),
            warmup: std::env::var("C39_WARMUP")
                .ok()
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|v| v.is_finite())
                .unwrap_or(5.)
                .clamp(5., 60.),
            output,
            frames: Vec::with_capacity(4096),
            latency: vec![],
            last: None,
            pending: None,
            events: 0,
            completed: false,
            steps,
            steps_seen: Default::default(),
        }
    }
    pub fn elapsed(&self) -> f64 {
        if self.started {
            self.start.elapsed().as_secs_f64()
        } else {
            0.
        }
    }
    pub fn measuring(&self) -> bool {
        self.output.is_some() && self.elapsed() >= self.warmup && self.elapsed() < self.warmup + 30.
    }
    pub fn due(&self) -> bool {
        self.output.is_some() && self.elapsed() >= self.warmup + 30. && !self.completed
    }
    pub fn input(&mut self) {
        if !self.started {
            self.started = true;
            self.start = Instant::now();
            self.last = None;
        }
        self.events += 1;
        if self.measuring() && self.pending.is_none() {
            self.pending = Some(Instant::now());
        }
    }
    pub fn frame(&mut self, steps: f32) {
        if self.measuring() {
            self.steps_seen.insert(steps as u32);
        }
        let now = Instant::now();
        if self.measuring() {
            if let Some(last) = self.last {
                self.frames.push((now - last).as_secs_f64() * 1000.);
            }
            if let Some(input) = self.pending.take() {
                self.latency.push((now - input).as_secs_f64() * 1000.);
            }
        } else {
            self.pending = None;
        }
        self.last = Some(now);
    }
    pub fn write(&mut self, shell: &str, gpu: Result<Vec<f64>, String>, info: Value) {
        if self.completed {
            return;
        }
        self.completed = true;
        let (gpu, error) = match gpu {
            Ok(v) => (v, None),
            Err(e) => (vec![], Some(e)),
        };
        let report = json!({ "schema": 1, "shell": shell, "warmup_seconds": self.warmup,
            "measurement_seconds": 30, "elapsed_seconds": self.elapsed(),
            "viewport_pixels": [1024,640], "volume": [64,128,64], "ray_steps": self.steps, "ray_steps_observed": self.steps_seen,
            "frame_interval_ms": stats(&self.frames), "gpu_viewport_ms": stats(&gpu),
            "gpu_readback_error": error, "handler_to_frame_start_ms": stats(&self.latency),
            "input_to_photon_ms": null, "input_events": self.events,
            "readback_policy": "timestamps sampled every 8 frames in the 30 s window, one readback AFTER measurement",
            "raw_frame_intervals_ms": self.frames, "raw_gpu_ms": gpu,
            "raw_handler_to_frame_start_ms": self.latency, "host": info });
        if let Some(path) = &self.output {
            std::fs::write(path, serde_json::to_vec_pretty(&report).unwrap())
                .expect("write C39 report");
        }
        println!(
            "C39_REPORT {}",
            json!({"shell":shell,"frame":report["frame_interval_ms"],"gpu":report["gpu_viewport_ms"],"events":self.events})
        );
    }
}
pub fn stats(values: &[f64]) -> Value {
    if values.is_empty() {
        return json!({"samples": 0, "median": null, "p95": null});
    }
    let mut v = values.to_vec();
    v.sort_by(f64::total_cmp);
    let median = if v.len() % 2 == 0 {
        (v[v.len() / 2 - 1] + v[v.len() / 2]) / 2.
    } else {
        v[v.len() / 2]
    };
    json!({"samples":v.len(),"median":median,"p95":v[(v.len() as f64*0.95).ceil() as usize-1],"max":v[v.len()-1]})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn percentile_is_nearest_rank_and_empty_stays_unknown() {
        assert_eq!(stats(&[])["median"], Value::Null);
        assert_eq!(stats(&[4., 1., 3., 2.])["median"], 2.5);
        assert_eq!(
            stats(&(1..=100).map(f64::from).collect::<Vec<_>>())["p95"],
            95.
        );
    }
}
