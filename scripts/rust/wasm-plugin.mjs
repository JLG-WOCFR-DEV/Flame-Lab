import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
/** Only traversed by the engine=wasm dynamic import. Vite hashes the wasm asset. */
export function flameWasmPlugin() {
  const id = 'virtual:flame-wasm';
  return {
    name: 'flame-wasm',
    resolveId(source) { if (source === id) return '\0' + id; },
    load(source) {
      if (source !== '\0' + id) return;
      // C55: FLAME_WASM_PKG isolates a worktree's package; default is the shared C43 one.
      const pkg = process.env.FLAME_WASM_PKG ?? 'artifacts/refonte/C43/wasm-pkg';
      const binding = resolve(pkg, 'flame_wasm.js');
      const wasm = resolve(pkg, 'flame_wasm_bg.wasm');
      if (!existsSync(binding) || !existsSync(wasm)) throw Error('Exécuter npm run rust:wasm:build avant de charger le moteur wasm.');
      return `import init, {create_engine} from ${JSON.stringify(binding)};
        import url from ${JSON.stringify(wasm + '?url')};
        let pending;
        export async function loadWasm() {
          await (pending ??= init({module_or_path:url}).catch(error => { pending=undefined; throw error; }));
          return {create_engine};
        }`;
    },
  };
}
