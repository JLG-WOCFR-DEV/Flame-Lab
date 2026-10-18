/** Console-only GLB helpers. Vite resolves their bare imports through this
 * source module; never import node_modules URLs directly from DevTools.
 * Kept separate so the obstacle API does not pull in loaders/exporters. */
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
