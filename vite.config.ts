import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { runtimeBuildProvenancePlugin } from './scripts/build-provenance/vite-plugin.mjs';
import { shaderTextImportsPlugin } from './scripts/shader-text-imports.mjs';

const dialkitRemoteFontImport =
  "@import url('https://fonts.googleapis.com/css2?family=Geist+Mono:wght@100..900&display=swap');";

const stripDialkitRemoteFont = {
  name: 'strip-dialkit-remote-font',
  enforce: 'pre' as const,
  transform(source: string, id: string) {
    const normalizedId = id.replaceAll('\\', '/');
    if (!normalizedId.endsWith('/node_modules/dialkit/dist/styles.css')) return null;
    return source.replace(dialkitRemoteFontImport, '');
  },
};

export default defineConfig({
  plugins: [runtimeBuildProvenancePlugin(), shaderTextImportsPlugin(), stripDialkitRemoteFont, react()],
  server: {
    host: true,
  },
  build: {
    target: 'es2023',
    // Keep the renderer shared, without pulling optional/legacy addons into
    // every studio visit. Other addons follow their actual import boundaries.
    rollupOptions: {
      // Relative to config.root, including when the provenance tests supply a fixture root.
      input: { index: 'index.html', legacy: 'legacy.html', core: 'core.html', next: 'next.html' },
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
