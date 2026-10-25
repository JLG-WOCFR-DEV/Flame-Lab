/** C44 production preview; the dev counterpart is scripts/recipes/serve.mjs. */
import { preview } from 'vite';
import { basename } from 'node:path';
if (process.env.PORTLY !== '1') throw Error('Portly requis.');
await preview({ cacheDir: `node_modules/.vite-${basename(process.cwd())}`, preview: {
  host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true,
} });
