#!/bin/sh
# C131: the GPUI shell is its own Cargo root (excluded from the core workspace),
# with its own lock, and path-depends on crates/flame-core (wgpu =30.0.1).
# Outputs stay under the checkout's ignored target/ (never artifacts/, which
# worktrees may share). Low priority and bounded parallelism by default.
set -eu
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-target/flame/shell-gpui}
export RUSTUP_TOOLCHAIN=${RUSTUP_TOOLCHAIN:-nightly-2026-10-18}
exec nice -n 10 cargo build --release -j "${C131_JOBS:-4}" --manifest-path crates/flame-shell-gpui/Cargo.toml "$@"
