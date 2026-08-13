import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
  },
  build: {
    target: 'es2023',
    // three/webgpu + tsl + addons dominate the payload; isolating them keeps
    // the vendor chunk byte-stable across app releases (better HTTP caching)
    // and stops app edits from re-downloading the renderer.
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three/')) return 'vendor-three';
          return undefined;
        },
      },
    },
  },
});
