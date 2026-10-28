/**
 * Build outputs owned by this checkout. `artifacts/` may be a link shared by
 * worktrees (C51: concurrent builds there broke a compilation); `target/` is
 * ignored and never linked. The FLAME_* variables still override each path.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const owned = (variable, fallback) => resolve(root, process.env[variable] ?? fallback);

export const rustTarget = owned('FLAME_RUST_TARGET', 'target/flame/native');
export const sceneTarget = owned('FLAME_SCENE_TARGET', 'target/flame/scene');
export const wasmTarget = owned('FLAME_WASM_TARGET', 'target/flame/wasm');
export const wasmPkg = owned('FLAME_WASM_PKG', 'target/flame/wasm-pkg');
/** Read-only, version-checked binding shared by the S1 prototype; reused when present. */
export const sharedWasmBindgen = resolve(root, 'artifacts/refonte/C38/target/tools/bin/wasm-bindgen');
