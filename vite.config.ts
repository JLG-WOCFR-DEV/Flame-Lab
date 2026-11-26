import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { runtimeBuildProvenancePlugin } from './scripts/build-provenance/vite-plugin.mjs';
import { flameWasmPlugin } from './scripts/rust/wasm-plugin.mjs';

export default defineConfig(({ mode }) => ({
  plugins: [runtimeBuildProvenancePlugin(), flameWasmPlugin(), react()],
  server: {
    host: true,
  },
  build: {
    target: 'es2023',
    // Keep the renderer shared, without pulling optional addons into
    // every studio visit. Other addons follow their actual import boundaries.
    rollupOptions: {
      // Relative to config.root, including when the provenance tests supply a fixture root.
      input: {
        index: 'index.html', core: 'core.html', next: 'next.html', flamme2d: 'flamme2d.html',
        ...(mode === 'sites' ? { palette: 'palette.html' } : {}),
      },
      output: {
        codeSplitting: {
          // Keep the concrete façade separate from shared CPU settings/helpers.
          // React must not pull FlameCore back into the initial static graph.
          groups: [{
            name: 'vendor-three',
            test: (id: string) => id.includes('node_modules/three/build/')
              || id.includes('node_modules/three/examples/jsm/controls/OrbitControls.js')
              || id.includes('node_modules/three/examples/jsm/tsl/display/BloomNode.js'),
            includeDependenciesRecursively: false,
          }, {
            name: 'engine-tsl',
            test: (id: string) => id.endsWith('/src/core/FlameCore.ts'),
            includeDependenciesRecursively: false,
          }],
        },
      },
    },
  },
}));
