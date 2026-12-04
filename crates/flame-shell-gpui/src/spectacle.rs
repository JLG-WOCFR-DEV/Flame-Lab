//! C124 cue sheet and C134 playback, evaluated immediately before each solver step.
use crate::{
    input::{Aim, ManualTools, Tool},
    vj::{Mapping, Observation},
    wind::Preset,
};
use flame_core::{
    document::SceneDocument,
    recipe::{self, Kind, PlaybackGust},
    session::Command,
    sim::{Core, SIMULATION_DT as DT},
};

type Vector = [f64; 3];

#[derive(Clone, Copy)]
struct Cue {
    at: f64,
    label: &'static str,
    wind: usize,
    aim: Option<ToolAim>,
}

#[derive(Clone, Copy, Debug)]
struct ToolAim {
    tool: Tool,
    point: Vector,
    camera_forward: Vector,
}

impl ToolAim {
    const fn new(tool: Tool, point: Vector, camera_forward: Vector) -> Self {
        Self {
            tool,
            point,
            camera_forward,
        }
    }
}

const OPENING: [Cue; 5] = [
    Cue {
        at: 0.,
        label: "Feu établi",
        wind: 0,
        aim: None,
    },
    Cue {
        at: 5.,
        label: "Brise",
        wind: 1,
        aim: None,
    },
    Cue {
        at: 10.,
        label: "Rafales",
        wind: 2,
        aim: None,
    },
    Cue {
        at: 16.,
        label: "Tempête",
        wind: 3,
        aim: None,
    },
    Cue {
        at: 22.,
        label: "Accalmie",
        wind: 0,
        aim: None,
    },
];
const SIDE: Vector = [-0.4, 0.02, 0.];
const DOWN: Vector = [0., -0.5, -1.];
const UP: Vector = [0., 1., 0.];
const RIGHT: Vector = [1., 0., 0.];
const BRAZIER: [Cue; 4] = [
    Cue {
        at: 25.,
        label: "Arrosage et vapeur",
        wind: 0,
        aim: Some(ToolAim::new(Tool::Water, SIDE, DOWN)),
    },
    Cue {
        at: 26.6,
        label: "Braises sous la cendre",
        wind: 0,
        aim: None,
    },
    Cue {
        at: 28.5,
        label: "Soufflet",
        wind: 0,
        aim: Some(ToolAim::new(Tool::Bellows, SIDE, UP)),
    },
    Cue {
        at: 31.,
        label: "Retour au feu établi",
        wind: 0,
        aim: None,
    },
];
const LOGS: [Cue; 2] = [
    Cue {
        at: 25.,
        label: "Soufflet",
        wind: 0,
        aim: Some(ToolAim::new(Tool::Bellows, [0., 0.22, 0.], DOWN)),
    },
    Cue {
        at: 28.,
        label: "Retour au feu établi",
        wind: 0,
        aim: None,
    },
];

#[derive(Clone)]
struct Wind {
    wind: Vector,
    gust: Option<PlaybackGust>,
}

impl Wind {
    fn at(&self, seconds: f64) -> Vector {
        self.gust
            .as_ref()
            .map_or(self.wind, |gust| gust.at(self.wind, seconds))
    }
}

#[derive(Clone)]
struct Score {
    cues: Vec<Cue>,
    end: u64,
    current: usize,
}

impl Score {
    fn new(preset: &str, paddle: bool) -> Option<Self> {
        let (duration, tail): (f64, &[Cue]) = match (preset, paddle) {
            ("couloir" | "festival", _) => return None,
            ("brasier", false) => (44., &BRAZIER),
            ("bois", _) => (34., &LOGS),
            _ => (30., &[]),
        };
        let mut cues = OPENING.to_vec();
        if preset == "fumee" {
            cues[0].label = "Panache établi";
        }
        cues.extend_from_slice(tail);
        Some(Self {
            cues,
            end: (duration / DT).round() as u64,
            current: 0,
        })
    }
}

#[derive(Clone)]
enum Mode {
    Score(Score),
    Vj { mapping: Mapping, point: Vector },
}

struct Sample {
    wind: Option<Vector>,
    tool: Option<ToolAim>,
}

#[derive(Clone)]
pub(crate) struct Playback {
    mode: Mode,
    winds: [Wind; 4],
    height: f64,
    step: u64,
    wind: Option<Vector>,
    tool: Option<Tool>,
}

impl Playback {
    pub fn score(document: &SceneDocument, paddle: bool) -> Result<Self, String> {
        let score = Score::new(document.preset(), paddle)
            .ok_or("Spectacle indisponible pour cette recette")?;
        Self::new(document, Mode::Score(score))
    }

    pub fn supports_score(document: &SceneDocument) -> bool {
        !matches!(document.preset(), "couloir" | "festival")
    }

    pub fn vj(document: &SceneDocument) -> Result<Self, String> {
        let recipe = recipe::native(document.preset())?;
        let source = recipe
            .brushes
            .iter()
            .filter(|brush| brush.enabled && brush.kind == Kind::Fuel)
            .reduce(|best, brush| {
                if brush.fuel_rate > best.fuel_rate {
                    brush
                } else {
                    best
                }
            });
        let point = source.map_or([0., recipe.world_height * 0.195, 0.], |brush| {
            [
                brush.a[0],
                brush.a[1] + recipe.world_height * 0.035,
                brush.a[2],
            ]
        });
        Self::new(
            document,
            Mode::Vj {
                mapping: Mapping::default(),
                point,
            },
        )
    }

    fn new(document: &SceneDocument, mode: Mode) -> Result<Self, String> {
        let recipe = recipe::native(document.preset())?;
        let gain = match recipe.id.as_str() {
            "torche" => 0.22,
            "fumee" => 0.62,
            "arene" => 0.65,
            _ => 1.,
        };
        let winds = Preset::ALL.map(|preset| {
            let (
                strength,
                intensity,
                [
                    frequency,
                    spread,
                    variation,
                    duration_variation,
                    gap_variation,
                ],
            ) = preset.values(document);
            let gain = gain
                * if matches!(preset, Preset::Storm) {
                    0.45
                } else {
                    1.
                };
            Wind {
                wind: [strength * gain, 0., 0.],
                gust: (intensity > 0.).then(|| {
                    PlaybackGust::new(
                        [intensity * gain, 0., 0.],
                        [
                            frequency,
                            spread,
                            variation,
                            duration_variation,
                            gap_variation,
                        ],
                    )
                }),
            }
        });
        Ok(Self {
            mode,
            winds,
            height: recipe.world_height,
            step: 0,
            wind: None,
            tool: None,
        })
    }

    pub fn is_vj(&self) -> bool {
        matches!(self.mode, Mode::Vj { .. })
    }

    pub fn cue(&self) -> Option<&'static str> {
        match &self.mode {
            Mode::Score(score) => Some(score.cues[score.current].label),
            Mode::Vj { .. } => None,
        }
    }

    fn sample(&mut self, simulation_step: u64, observation: Option<Observation>) -> Option<Sample> {
        let step = self.step;
        self.step += 1;
        let (wind, tool) = match &mut self.mode {
            Mode::Score(score) => {
                if step >= score.end {
                    return None;
                }
                let cue_step = |cue: &Cue| (cue.at / DT).round() as u64;
                if score
                    .cues
                    .get(score.current + 1)
                    .is_some_and(|next| step >= cue_step(next))
                {
                    score.current += 1;
                }
                let cue = score.cues[score.current];
                (
                    Some(self.winds[cue.wind].at((step - cue_step(&cue)) as f64 * DT)),
                    cue.aim,
                )
            }
            Mode::Vj { mapping, point } => {
                let (level, tool) = mapping.sample(observation);
                let wind = (level != 0).then(|| self.winds[level].at(simulation_step as f64 * DT));
                let aim = tool.map(|tool| {
                    ToolAim::new(tool, *point, if tool == Tool::Bellows { RIGHT } else { UP })
                });
                (wind, aim)
            }
        };
        Some(Sample { wind, tool })
    }

    pub fn step(
        &mut self,
        core: &mut Core,
        tools: &mut ManualTools,
        observation: Option<Observation>,
    ) -> Result<bool, String> {
        let Some(sample) = self.sample(core.simulation_step(), observation) else {
            return Ok(false);
        };
        if self.wind != sample.wind {
            core.apply_commands(&[Command::PlaybackWind { wind: sample.wind }])?;
            self.wind = sample.wind;
        }
        let tool = sample.tool.map(|aim| aim.tool);
        if self.tool != tool {
            tools.release(false);
            if let Some(aim) = sample.tool {
                tools.press(
                    aim.tool,
                    Aim::scripted(aim.point, aim.camera_forward, self.height),
                );
            }
            self.tool = tool;
        }
        Ok(true)
    }

    pub fn release(self, core: &mut Core, tools: &mut ManualTools) -> Result<(), String> {
        let wind = core.apply_commands(&[Command::PlaybackWind { wind: None }]);
        let brushes = tools.reset(core);
        wind.and(brushes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{controls::default_document, vj::tests::fixture};
    use flame_core::grid::Tier;
    use serde::Deserialize;

    #[test]
    fn score_c124_brasier_cues_and_duration() {
        let doc = default_document("brasier", Tier::S, None).unwrap();
        let mut player = Playback::score(&doc, false).unwrap();
        let mut cues = vec![];
        for step in 0..2640 {
            let frame = player.sample(step, None).unwrap();
            let cue = player.cue().unwrap();
            if cues.last().is_none_or(|&(_, label, _)| label != cue) {
                cues.push((step, cue, frame.tool.map(|aim| aim.tool)));
            }
        }
        assert_eq!(
            cues,
            vec![
                (0, "Feu établi", None),
                (300, "Brise", None),
                (600, "Rafales", None),
                (960, "Tempête", None),
                (1320, "Accalmie", None),
                (1500, "Arrosage et vapeur", Some(Tool::Water)),
                (1596, "Braises sous la cendre", None),
                (1710, "Soufflet", Some(Tool::Bellows)),
                (1860, "Retour au feu établi", None),
            ]
        );
        assert!(player.sample(2640, None).is_none());
        let paddle = Playback::score(&doc, true).unwrap();
        assert!(
            matches!(paddle.mode, Mode::Score(score) if score.end == 1800 && score.cues.len() == 5)
        );
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn playback_releases_commands_while_simulation_is_stopped() {
        use flame_core::{context, document, recipe::DocumentRecipe, session::StudioView};
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let mut raw = default_document("brasier", Tier::S, None)
            .unwrap()
            .value()
            .clone();
        raw["flow"]["wind"] = serde_json::json!([-0.25, 0.1, 0.3]);
        raw["gust"] = serde_json::json!({"frequency": 30, "peak": [0.2, 0.4, -0.5]});
        let document = document::parse(&raw.to_string()).unwrap();
        let authored = document.value().clone();
        for profile in ["fluid", "basic"] {
            let plan = DocumentRecipe::prepare(&document).unwrap();
            let authored_recipe = plan.recipe.clone();
            let format = wgpu::TextureFormat::Bgra8Unorm;
            let mut core = Core::with_native_grid(
                device.clone(),
                queue.clone(),
                format,
                plan.recipe,
                plan.grid,
            )
            .unwrap();
            core.resize(128, 96).unwrap();
            core.apply_commands(&[Command::RecipeDocument {
                document: authored.clone(),
                profile: profile.into(),
            }])
            .unwrap();
            let mut tools = ManualTools::default();
            let initial = core.settings();
            let mut show = Playback::score(&document, false).unwrap();
            for step in 0..1500 {
                show.sample(step, None).unwrap();
            }
            assert!(show.step(&mut core, &mut tools, None).unwrap());
            tools.step(&mut core, &document, None).unwrap();
            assert_eq!(core.effective_studio_wind(), Some([0.; 3]));
            core.step();
            let paused_at = core.simulation_step();
            show.release(&mut core, &mut tools).unwrap();
            assert_eq!(core.simulation_step(), paused_at);
            assert_eq!(
                core.effective_studio_wind(),
                Some(authored_recipe.wind_at(paused_at as f64 * DT))
            );
            assert_eq!(core.settings(), initial);

            let mut vj = Playback::vj(&document).unwrap();
            let fire_at_rest = core.studio_fire_activity();
            let observation = Observation {
                at: 1.,
                bass: 0.95,
                mid: 0.2,
                treble: 0.1,
            };
            assert!(vj.step(&mut core, &mut tools, Some(observation)).unwrap());
            tools.step(&mut core, &document, None).unwrap();
            assert!(tools.jet_active());
            assert!(core.studio_fire_activity() > fire_at_rest);
            let wind = core.effective_studio_wind();
            core.apply_commands(&[Command::Simulation {
                patch: serde_json::json!({"combustion":{"sootYield":0.41}}),
            }])
            .unwrap();
            assert_eq!(
                core.effective_studio_wind(),
                wind,
                "le réglage conserve le vent du VJ"
            );
            vj.step(&mut core, &mut tools, Some(observation)).unwrap();
            assert_ne!(
                core.effective_studio_wind(),
                Some(authored_recipe.wind_at(paused_at as f64 * DT))
            );
            vj.release(&mut core, &mut tools).unwrap();
            assert!(!tools.jet_active());
            assert_eq!(core.studio_fire_activity(), fire_at_rest);
            assert_eq!(core.simulation_step(), paused_at);
            assert_eq!(
                core.effective_studio_wind(),
                Some(authored_recipe.wind_at(paused_at as f64 * DT))
            );
            assert_eq!(document.value(), &authored);
        }
    }

    #[test]
    #[ignore = "Metal hors fenêtre sous verrou TCP 47391"]
    fn wind_reaches_the_studio_on_the_current_step() {
        use flame_core::{context, recipe::DocumentRecipe, session::StudioView};
        let _lock = context::campaign_lock().unwrap();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
        let document = default_document("brasier", Tier::S, None).unwrap();
        let plan = DocumentRecipe::prepare(&document).unwrap();
        let mut core = Core::with_native_grid(
            device,
            queue,
            wgpu::TextureFormat::Bgra8Unorm,
            plan.recipe,
            plan.grid,
        )
        .unwrap();
        let mut playback = Playback::vj(&document).unwrap();
        let mut reference = Playback::vj(&document).unwrap();
        let mut tools = ManualTools::default();
        let observation = Some(Observation {
            at: 1.,
            bass: 0.95,
            mid: 0.2,
            treble: 0.1,
        });
        let step = core.simulation_step();
        let expected = reference.sample(step, observation).unwrap().wind;
        assert!(expected.is_some());
        assert_ne!(core.effective_studio_wind(), expected);
        playback.step(&mut core, &mut tools, observation).unwrap();
        tools.step(&mut core, &document, None).unwrap();
        assert_eq!(core.simulation_step(), step);
        assert_eq!(
            core.effective_studio_wind(),
            expected,
            "vent effectif au pas {step}"
        );
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ReferenceAim {
        tool: String,
        point: Vector,
        camera_forward: Vector,
    }

    #[derive(Deserialize)]
    struct ReferenceFrame {
        frame: u64,
        cue: Option<String>,
        wind: Option<Vector>,
        tool: Option<ReferenceAim>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Scenario {
        recipe: String,
        mode: String,
        paddle: bool,
        initial_step: u64,
        samples: Vec<ReferenceFrame>,
    }

    fn assert_vector(actual: Vector, expected: Vector) {
        for (a, b) in actual.into_iter().zip(expected) {
            assert!((a - b).abs() < 1e-10, "{a} ≠ {b}");
        }
    }

    #[test]
    #[ignore = "trace TS C124/C134 : définir FLAME_C145C_TRACE"]
    fn c145c_typescript_dated_playback() {
        let path = std::env::var("FLAME_C145C_TRACE").expect("FLAME_C145C_TRACE");
        let trace: Vec<Scenario> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let (steps, frames, _) = fixture();
        for speed in [0.02, 1., 4.] {
            let mut counts = [0; 2];
            let mut commands = [0; 2];
            for scenario in &trace {
                let document = default_document(&scenario.recipe, Tier::S, None).unwrap();
                let vj = scenario.mode == "vj";
                let class = usize::from(vj);
                let mut playback = if vj {
                    assert_eq!(scenario.samples.len(), steps);
                    Playback::vj(&document)
                } else {
                    assert_eq!(scenario.mode, "spectacle");
                    Playback::score(&document, scenario.paddle)
                }
                .unwrap();
                let mut clock = crate::clock::Clock::default();
                clock.set_speed(speed, Tier::S);
                let mut step = 0;
                // Each presentation may repeat the state or issue a batch. Sample the
                // score and the dated test observation immediately before each tick.
                let frame_limit = (scenario.samples.len() as f64 / speed).ceil() as usize + 1;
                for _ in 0..frame_limit {
                    for _ in 0..clock.advance(DT) {
                        let Some(expected) = scenario.samples.get(step) else {
                            break;
                        };
                        let observation = frames
                            .iter()
                            .rev()
                            .find(|frame| frame.at <= step as f64 * DT)
                            .copied();
                        assert_eq!(
                            expected.frame, step as u64,
                            "date {} {}",
                            scenario.recipe, scenario.mode
                        );
                        let actual = playback
                            .sample(scenario.initial_step + step as u64, observation)
                            .unwrap();
                        assert_eq!(playback.cue(), expected.cue.as_deref());
                        assert_eq!(actual.wind.is_some(), expected.wind.is_some());
                        if let (Some(a), Some(b)) = (actual.wind, expected.wind) {
                            assert_vector(a, b);
                        }
                        assert_eq!(
                            actual.tool.map(|aim| aim.tool.id()),
                            expected.tool.as_ref().map(|aim| aim.tool.as_str()),
                            "outil {} {} au pas {step}, à {speed}×",
                            scenario.recipe,
                            scenario.mode
                        );
                        if let (Some(a), Some(b)) = (actual.tool, &expected.tool) {
                            assert_vector(a.point, b.point);
                            assert_vector(a.camera_forward, b.camera_forward);
                        }
                        step += 1;
                    }
                }
                assert_eq!(step, scenario.samples.len());
                if !vj {
                    assert!(
                        playback
                            .sample(scenario.initial_step + scenario.samples.len() as u64, None)
                            .is_none()
                    );
                }
                counts[class] += 1;
                commands[class] += scenario.samples.len();
            }
            assert_eq!(counts, [9, 10]);
            println!(
                "{speed}× C124 : {} pas sur {} partitions ; C134 : {} pas sur {} recettes",
                commands[0], counts[0], commands[1], counts[1]
            );
        }
    }
}
