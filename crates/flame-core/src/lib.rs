#[cfg(not(target_arch = "wasm32"))]
pub mod bar;
#[cfg(not(target_arch = "wasm32"))]
mod bricks;
#[cfg(not(target_arch = "wasm32"))]
mod cabin;
pub mod context;
pub mod cpu;
#[cfg(not(target_arch = "wasm32"))]
pub mod document;
pub mod field;
pub mod gpu;
pub mod grid;
pub mod pipeline;
#[cfg(not(target_arch = "wasm32"))]
pub mod quality;
pub mod recipe;
pub mod render;
#[path = "cpu/render.rs"]
pub mod render_cpu;
pub mod scene;
pub mod sim;

#[cfg(not(target_arch = "wasm32"))]
mod coals;
#[cfg(not(target_arch = "wasm32"))]
pub mod water;
#[cfg(not(target_arch = "wasm32"))]
mod water_steam;

#[cfg(not(target_arch = "wasm32"))]
pub mod session;
#[cfg(not(target_arch = "wasm32"))]
pub mod species;
