import { basename } from 'node:path';
import { createServer } from 'vite';
if (process.env.PORTLY !== '1') throw new Error('Démarrer ce serveur avec Portly.');
// Optional lot name (capture.mjs, FLAME_LOT): one Vite cache per lot.
const lot = process.argv[2] ?? basename(process.cwd());
if (!/^[\w-]+$/.test(lot)) throw new Error('Nom de lot invalide.');
await (await createServer({ cacheDir: `node_modules/.vite-${lot}`,
  server: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true },
})).listen();
