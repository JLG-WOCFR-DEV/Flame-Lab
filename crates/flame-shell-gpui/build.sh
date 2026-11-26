#!/bin/sh
# Each S2 shell is its own Cargo root (excluded from the core workspace) with its own lock.
set -eu
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR=artifacts/refonte/C39/target
export RUSTUP_TOOLCHAIN=${RUSTUP_TOOLCHAIN:-nightly-2026-10-18}
for shell in gpui egui; do
    cargo build --release --locked --manifest-path "crates/flame-shell-$shell/Cargo.toml" "$@"
done
