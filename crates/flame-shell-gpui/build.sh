#!/bin/sh
# Keep generated outputs and the workspace lock within the C39 allowlist.
set -eu
cd "$(dirname "$0")/../.."
export CARGO_RESOLVER_LOCKFILE_PATH=crates/flame-shell-gpui/Cargo.lock
export CARGO_TARGET_DIR=artifacts/refonte/C39/target
export RUSTUP_TOOLCHAIN=${RUSTUP_TOOLCHAIN:-nightly-2026-10-18}
exec cargo build --release --locked "$@"
