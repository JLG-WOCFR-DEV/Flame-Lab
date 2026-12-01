/** C131: dev server for the two browser arms (core.html, TSL and wasm). Portly supplies PORT.
 * Dedicated Vite cache: node_modules may be shared by worktrees. */
import { createServer } from 'vite';
if (process.env.PORTLY !== '1') throw Error('Portly requis.');
await (await createServer({ cacheDir: 'node_modules/.vite-C131',
  server: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true } })).listen();
