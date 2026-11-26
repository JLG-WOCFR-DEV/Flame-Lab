//! macOS fallback: a sibling NSView BELOW GPUI's transparent view. Both use the
//! exact same retained MTLDevice; wgpu owns its own queue. No image crosses CPU.
//! This is deliberately not described as the unavailable gpui_wgpu callback.
use flame_shell_egui::{
    metrics::Campaign,
    scene::{Params, Scene},
};
use gpui::Window;
use objc2::{MainThreadMarker, MainThreadOnly, rc::Retained};
use objc2_app_kit::{NSView, NSWindowOrderingMode};
use objc2_foundation::NSObjectProtocol;
use objc2_metal::MTLDevice;
use objc2_quartz_core::CAMetalLayer;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};

pub struct NativeViewport {
    surface: wgpu::Surface<'static>,
    view: Retained<NSView>,
    layer: Retained<CAMetalLayer>,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub scene: Scene,
    pub campaign: Campaign,
    config: wgpu::SurfaceConfiguration,
    pub adapter_name: String,
    pub same_metal_device: bool,
    pub skipped: u64,
}
impl NativeViewport {
    pub fn new(window: &Window) -> Self {
        let RawWindowHandle::AppKit(handle) = HasWindowHandle::window_handle(window)
            .expect("window handle")
            .as_raw()
        else {
            panic!("C39 native fallback requires macOS");
        };
        // SAFETY: GPUI supplies its live NSView, on the AppKit main thread. We
        // only borrow it during construction; the retained sibling owns our layer.
        let gpui_view = unsafe { &*handle.ns_view.as_ptr().cast::<NSView>() };
        // SAFETY: the live GPUI hierarchy is accessed only on the AppKit thread.
        let parent = unsafe { gpui_view.superview() }.expect("GPUI parent view");
        let gpui_layer = gpui_view.layer().expect("GPUI Metal layer");
        // This pin's GPUIView makeBackingLayer returns its MetalRenderer layer.
        // Check the class before sending the Metal-specific device selector.
        assert!(gpui_layer.isKindOfClass(CAMetalLayer::class()));
        let gpui_layer: &CAMetalLayer =
            unsafe { &*(&*gpui_layer as *const _ as *const CAMetalLayer) };
        let metal_device = gpui_layer.device().expect("GPUI MTLDevice");
        let mtm = MainThreadMarker::new().expect("AppKit main thread");
        let view = NSView::initWithFrame(NSView::alloc(mtm), gpui_view.frame());
        let layer = CAMetalLayer::new();
        layer.setDevice(Some(&metal_device));
        layer.setOpaque(true);
        view.setWantsLayer(true);
        view.setLayer(Some(&layer));
        parent.addSubview_positioned_relativeTo(
            &view,
            NSWindowOrderingMode::Below,
            Some(gpui_view),
        );
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        // SAFETY: retained layer outlives surface and all submissions, including
        // cancellation/close. It is exclusively rendered by this wgpu surface.
        let surface = unsafe {
            instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(
                Retained::as_ptr(&layer) as *mut _,
            ))
        }
        .expect("Metal surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        }))
        .expect("Metal adapter");
        let features = adapter.features() & wgpu::Features::TIMESTAMP_QUERY;
        let desc = wgpu::DeviceDescriptor {
            label: Some("C39 GPUI borrowed MTLDevice"),
            required_features: features,
            ..Default::default()
        };
        // SAFETY: verify adapter identity before wrapping GPUI's device. No new
        // MTLDevice is allocated. Queue created on exactly this MTLDevice; native
        // Metal timestamps use nanoseconds. Features/limits come from the adapter.
        let raw_adapter = unsafe { adapter.as_hal::<wgpu::hal::api::Metal>() }.unwrap();
        assert_eq!(
            raw_adapter.raw_device().registryID(),
            metal_device.registryID()
        );
        assert!(
            std::ptr::eq(raw_adapter.raw_device(), &*metal_device),
            "GPUI and adapter must expose the same MTLDevice object"
        );
        drop(raw_adapter);
        let hal_device = unsafe {
            wgpu::hal::metal::Device::device_from_raw(
                metal_device.clone(),
                features,
                &desc.required_limits,
            )
        };
        let hal_queue = unsafe {
            wgpu::hal::metal::Queue::queue_from_raw(
                metal_device.newCommandQueue().expect("Metal queue"),
                1.0,
            )
        };
        let (device, queue) = unsafe {
            adapter.create_device_from_hal::<wgpu::hal::api::Metal>(
                wgpu::hal::OpenDevice {
                    device: hal_device,
                    queue: hal_queue,
                },
                &desc,
            )
        }
        .expect("wrap GPUI Metal device");
        let same_metal_device = unsafe { device.as_hal::<wgpu::hal::api::Metal>() }
            .map(|hal| Retained::as_ptr(hal.raw_device()) == Retained::as_ptr(&metal_device))
            .unwrap_or(false);
        assert!(same_metal_device);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: wgpu::TextureFormat::Bgra8Unorm,
            width: 1280,
            height: 800,
            present_mode: wgpu::PresentMode::Fifo,
            desired_maximum_frame_latency: 1,
            alpha_mode: wgpu::CompositeAlphaMode::Opaque,
            view_formats: vec![],
            color_space: wgpu::SurfaceColorSpace::Auto,
        };
        surface.configure(&device, &config);
        let mut campaign = Campaign::new();
        let scene = Scene::new(&device, config.format, campaign.output.is_some());
        campaign.start = web_time::Instant::now();
        Self {
            surface,
            view,
            layer,
            device,
            queue,
            scene,
            campaign,
            config,
            adapter_name: adapter.get_info().name,
            same_metal_device,
            skipped: 0,
        }
    }
    pub fn render(&mut self, window: &Window, params: Params) {
        let size = window.viewport_size();
        let width = f32::from(size.width).max(1.);
        let height = f32::from(size.height).max(1.);
        let scale = window.scale_factor();
        let w = (width * scale) as u32;
        let h = (height * scale) as u32;
        self.view
            .setFrameSize(objc2_foundation::NSSize::new(width as f64, height as f64));
        self.layer.setContentsScale(scale as f64);
        if w != self.config.width || h != self.config.height {
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.device, &self.config);
        }
        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame)
            | wgpu::CurrentSurfaceTexture::Suboptimal(frame) => frame,
            wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.device, &self.config);
                self.skipped += 1;
                return;
            }
            status => {
                eprintln!("C39 surface skipped: {status:?}");
                self.skipped += 1;
                return;
            }
        };
        self.campaign.frame(params.steps);
        let view = frame.texture.create_view(&Default::default());
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.scene
            .encode(&self.queue, &mut encoder, params, self.campaign.measuring());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("C39 native GPU composition"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            self.scene.paint(&mut pass);
        }
        self.queue.submit([encoder.finish()]);
        self.queue.present(frame);
    }
    pub fn finish(&mut self, final_state: serde_json::Value) {
        let gpu = self.scene.finish_timestamps(&self.device, &self.queue);
        self.campaign.write(
            "gpui-native-underlay",
            gpu,
            serde_json::json!({
            "final_state":final_state,"adapter":self.adapter_name,"same_metal_device_pointer":self.same_metal_device,
            "same_queue":false,"composition":"GPUI Metal overlay + sibling wgpu CAMetalLayer",
            "surface_skips":self.skipped,"surface_pixels":[self.config.width,self.config.height]}),
        );
    }
}
impl Drop for NativeViewport {
    fn drop(&mut self) {
        // Removing the sibling is idempotent in AppKit. wgpu retains submitted
        // resources until completion; no per-frame waits are introduced.
        self.view.removeFromSuperview();
    }
}
use objc2::ClassType;
