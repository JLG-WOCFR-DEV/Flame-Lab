/** Reproducible local binding, pinned to Cargo.lock; no system installation. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { sharedWasmBindgen as sharedTool, wasmPkg as output, wasmTarget as target } from './paths.mjs';
const localTool = resolve(target, 'tools/bin/wasm-bindgen');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } });
const pinned = 'wasm-bindgen 0.2.130';
const versionOf = (tool) => execFileSync(tool, ['--version'], { encoding: 'utf8' }).trim();
// The shared binary is reused only when it matches the pin; otherwise build a local one.
let binding = existsSync(sharedTool) && versionOf(sharedTool) === pinned ? sharedTool : localTool;
if (!existsSync(binding)) run('cargo', ['+stable', 'install', 'wasm-bindgen-cli', '--version', '0.2.130', '--root', resolve(target, 'tools'), '--locked', '-j', '3']);
const version = versionOf(binding);
if (version !== pinned) throw Error(`Binding non épinglé : ${version}`);
mkdirSync(output, { recursive: true });
run('cargo', ['+stable', 'build', '-p', 'flame-wasm', '--target', 'wasm32-unknown-unknown', '--release', '--locked']);
run(binding, [resolve(target, 'wasm32-unknown-unknown/release/flame_wasm.wasm'), '--target', 'web', '--out-dir', output]);
