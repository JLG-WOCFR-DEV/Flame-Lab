/** Reproducible local binding, pinned to Cargo.lock; no system installation. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
// C55: FLAME_WASM_PKG / FLAME_WASM_TARGET isolate a worktree; defaults are the shared C43 paths.
const target = resolve(process.env.FLAME_WASM_TARGET ?? 'artifacts/refonte/C43/target');
const output = resolve(process.env.FLAME_WASM_PKG ?? 'artifacts/refonte/C43/wasm-pkg');
const sharedTool = resolve('artifacts/refonte/C38/target/tools/bin/wasm-bindgen');
const localTool = resolve(target, 'tools/bin/wasm-bindgen');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } });
let binding = existsSync(sharedTool) ? sharedTool : localTool;
if (!existsSync(binding)) run('cargo', ['+stable', 'install', 'wasm-bindgen-cli', '--version', '0.2.129', '--root', resolve(target, 'tools'), '--locked', '-j', '3']);
const version = execFileSync(binding, ['--version'], { encoding: 'utf8' }).trim();
if (version !== 'wasm-bindgen 0.2.129') throw Error(`Binding non épinglé : ${version}`);
mkdirSync(output, { recursive: true });
run('cargo', ['+stable', 'build', '-p', 'flame-wasm', '--target', 'wasm32-unknown-unknown', '--release', '--locked']);
run(binding, [resolve(target, 'wasm32-unknown-unknown/release/flame_wasm.wasm'), '--target', 'web', '--out-dir', output]);
