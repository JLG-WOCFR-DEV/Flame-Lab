#!/bin/sh
# wasm-bindgen CLI must match Cargo.lock (0.2.129); supply a local binary.
# No global tool installation and no server is started by this script.
set -eu
cd "$(dirname "$0")/../.."
: "${C39_WASM_BINDGEN:?Set C39_WASM_BINDGEN to the local wasm-bindgen 0.2.129 executable}"
export CARGO_RESOLVER_LOCKFILE_PATH=crates/flame-shell-gpui/Cargo.lock
export CARGO_TARGET_DIR=artifacts/refonte/C39/target-web
# gpui_web pins parking_lot/nightly. Existing stable wasm target, no rustup install.
RUSTC_BOOTSTRAP=1 cargo build --release --locked -p flame-shell-gpui --lib --target wasm32-unknown-unknown "$@"
mkdir -p artifacts/refonte/C39/web
cp crates/flame-shell-gpui/web/index.html artifacts/refonte/C39/web/index.html
"$C39_WASM_BINDGEN" --target web --out-dir artifacts/refonte/C39/web/pkg \
    artifacts/refonte/C39/target-web/wasm32-unknown-unknown/release/flame_shell_gpui.wasm
