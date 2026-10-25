//! S1 compatibility imports. New native users can import the structured modules.
pub use crate::context::*;
pub use crate::field::Field;
pub use crate::sim::{Core, HEIGHT, WIDTH};
pub fn scene() -> serde_json::Value {
    serde_json::from_str(include_str!("../assets/scene.json")).expect("S1 reference")
}
