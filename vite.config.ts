import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { runtimeBuildProvenancePlugin } from './scripts/build-provenance/vite-plugin.mjs';

export default defineConfig({
  plugins: [runtimeBuildProvenancePlugin(), react()],
  server: {
    host: true,
  },
  build: {
    target: 'es2023',
    // Keep the renderer shared, without pulling optional addons into
    // every studio visit. Other addons follow their actual import boundaries.
    rollupOptions: {
      // Relative to config.root, including when the provenance tests supply a fixture root.
      input: { index: 'index.html', core: 'core.html', next: 'next.html' },
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three/build/')
            || id.includes('node_modules/three/examples/jsm/controls/OrbitControls.js')
            || id.includes('node_modules/three/examples/jsm/tsl/display/BloomNode.js')) return 'vendor-three';
          return undefined;
        },
      },
    },
  },
});
