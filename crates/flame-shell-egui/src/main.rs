#![recursion_limit = "256"]
use eframe::egui;
use flame_shell_egui::{
    metrics::{Campaign, RECIPES},
    scene::{Params, Scene},
};
use std::sync::{Arc, Mutex};

struct Viewport {
    params: Params,
    campaign: Arc<Mutex<Campaign>>,
}
impl egui_wgpu::CallbackTrait for Viewport {
    fn prepare(
        &self,
        _device: &wgpu::Device,
        queue: &wgpu::Queue,
        _screen: &egui_wgpu::ScreenDescriptor,
        encoder: &mut wgpu::CommandEncoder,
        resources: &mut egui_wgpu::CallbackResources,
    ) -> Vec<wgpu::CommandBuffer> {
        let mut campaign = self.campaign.lock().unwrap();
        campaign.frame(self.params.steps);
        resources.get_mut::<Scene>().unwrap().encode(
            queue,
            encoder,
            self.params,
            campaign.measuring(),
        );
        vec![]
    }
    fn paint(
        &self,
        _info: egui::PaintCallbackInfo,
        pass: &mut wgpu::RenderPass<'static>,
        resources: &egui_wgpu::CallbackResources,
    ) {
        resources.get::<Scene>().unwrap().paint(pass);
    }
}
struct Shell {
    params: Params,
    drawer: bool,
    campaign: Arc<Mutex<Campaign>>,
    render: egui_wgpu::RenderState,
}
impl Shell {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let mut campaign = Campaign::new();
        let render = cc
            .wgpu_render_state
            .as_ref()
            .expect("wgpu required")
            .clone();
        render
            .renderer
            .write()
            .callback_resources
            .insert(Scene::new(
                &render.device,
                render.target_format,
                campaign.output.is_some(),
            ));
        campaign.start = web_time::Instant::now();
        cc.egui_ctx.set_theme(egui::ThemePreference::Dark);
        Self {
            params: Params {
                steps: campaign.steps,
                ..Default::default()
            },
            drawer: true,
            campaign: Arc::new(Mutex::new(campaign)),
            render,
        }
    }
}
impl eframe::App for Shell {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        if self.campaign.lock().unwrap().due() {
            let gpu = self
                .render
                .renderer
                .read()
                .callback_resources
                .get::<Scene>()
                .unwrap()
                .finish_timestamps(&self.render.device, &self.render.queue);
            self.campaign.lock().unwrap().write("eframe-egui", gpu,
                serde_json::json!({"adapter": format!("{:?}",self.render.adapter.get_info()),
                    "same_wgpu_device_queue":true,"composition":"egui_wgpu callback", "window_points":[1280,800],
                    "final_state":{"recipe":self.params.recipe,"drawer":self.drawer,"yaw":self.params.yaw,
                    "pitch":self.params.pitch,"distance":self.params.distance,"steps":self.params.steps,"exposure":self.params.exposure}}));
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            return;
        }
        self.params.time = self.campaign.lock().unwrap().elapsed() as f32;
        if ctx.input(|input| input.key_pressed(egui::Key::Escape)) {
            self.drawer = false;
            self.campaign.lock().unwrap().input();
        }
        let keys = [
            egui::Key::Num1,
            egui::Key::Num2,
            egui::Key::Num3,
            egui::Key::Num4,
            egui::Key::Num5,
            egui::Key::Num6,
            egui::Key::Num7,
        ];
        for (i, key) in keys.into_iter().enumerate() {
            if ctx.input(|input| input.key_pressed(key)) {
                if i < 6 {
                    self.params.recipe = i as f32;
                } else {
                    self.drawer = !self.drawer;
                }
                self.campaign.lock().unwrap().input();
            }
        }
        let rect = ui.max_rect();
        let response = ui.allocate_rect(rect, egui::Sense::drag());
        if response.dragged() {
            let delta = ctx.input(|input| input.pointer.delta());
            self.params.yaw += delta.x * 0.008;
            self.params.pitch = (self.params.pitch + delta.y * 0.006).clamp(-1.1, 1.1);
            self.campaign.lock().unwrap().input();
        }
        if response.hovered() {
            let wheel = ctx.input(|input| input.smooth_scroll_delta.y);
            if wheel != 0. {
                self.params.distance = (self.params.distance - wheel * 0.006).clamp(2., 7.);
                self.campaign.lock().unwrap().input();
            }
        }
        egui::Area::new("title".into())
            .fixed_pos(egui::pos2(28., 24.))
            .show(&ctx, |ui| {
                ui.heading("Flame Lab · S2");
                ui.label("eframe / egui — effet visuel");
                if ui.button("Réglages · 7").clicked() {
                    self.drawer = !self.drawer;
                    self.campaign.lock().unwrap().input();
                }
            });
        egui::Area::new("recipes".into())
            .fixed_pos(egui::pos2(28., rect.height() - 84.))
            .show(&ctx, |ui| {
                egui::Frame::popup(ui.style())
                    .inner_margin(12.)
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            for (i, label) in RECIPES.iter().enumerate() {
                                if ui
                                    .selectable_label(
                                        self.params.recipe as usize == i,
                                        format!("{}  {}", i + 1, label),
                                    )
                                    .clicked()
                                {
                                    self.params.recipe = i as f32;
                                    self.campaign.lock().unwrap().input();
                                }
                            }
                        });
                    });
                ui.label(
                    "Glisser : orbite   ·   Molette : zoom   ·   Tab : focus   ·   1–6 : recettes",
                );
            });
        if self.drawer {
            egui::Area::new("settings".into())
                .fixed_pos(egui::pos2(rect.width() - 288., 24.))
                .show(&ctx, |ui| {
                    egui::Frame::popup(ui.style())
                        .inner_margin(18.)
                        .show(ui, |ui| {
                            ui.set_width(230.);
                            ui.heading("Réglages");
                            ui.label("Scène factice · bruit 3D animé");
                            ui.add_space(16.);
                            for response in [
                                ui.add(
                                    egui::Slider::new(&mut self.params.steps, 32.0..=2048.0)
                                        .text("Pas")
                                        .integer(),
                                ),
                                ui.add(
                                    egui::Slider::new(&mut self.params.exposure, 0.2..=3.0)
                                        .text("Éclat"),
                                ),
                                ui.add(
                                    egui::Slider::new(&mut self.params.distance, 2.0..=7.0)
                                        .text("Distance"),
                                ),
                            ] {
                                if response.changed() {
                                    self.campaign.lock().unwrap().input();
                                }
                            }
                            ui.add_space(12.);
                            ui.label("64 × 128 × 64");
                            ui.label("Viewport 1024 × 640 px");
                        });
                });
        }
        ui.painter().add(egui_wgpu::Callback::new_paint_callback(
            rect,
            Viewport {
                params: self.params,
                campaign: self.campaign.clone(),
            },
        ));
        ctx.request_repaint();
    }
}
fn main() -> eframe::Result {
    let mut setup = egui_wgpu::WgpuSetupCreateNew::without_display_handle();
    setup.instance_descriptor.backends = wgpu::Backends::METAL;
    setup.device_descriptor = Arc::new(|adapter| wgpu::DeviceDescriptor {
        label: Some("C39 single egui device"),
        required_features: adapter.features() & wgpu::Features::TIMESTAMP_QUERY,
        ..Default::default()
    });
    eframe::run_native(
        "C39 · eframe",
        eframe::NativeOptions {
            viewport: egui::ViewportBuilder::default()
                .with_inner_size([1280., 800.])
                .with_position([80., 80.]),
            renderer: eframe::Renderer::Wgpu,
            wgpu_options: egui_wgpu::WgpuConfiguration {
                wgpu_setup: setup.into(),
                surface: egui_wgpu::SurfaceConfig {
                    present_mode: wgpu::PresentMode::Fifo,
                    desired_maximum_frame_latency: Some(1),
                    ..egui_wgpu::SurfaceConfig::LOW_LATENCY
                },
                ..Default::default()
            },
            ..Default::default()
        },
        Box::new(|cc| Ok(Box::new(Shell::new(cc)))),
    )
}
