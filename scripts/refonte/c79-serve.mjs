// C79 development server. Portly owns its lifecycle and the cache is isolated.
import { createServer } from 'vite';
if (process.env.PORTLY !== '1') throw new Error('Démarrer avec Portly.');
await (await createServer({ cacheDir: 'node_modules/.vite-C79',
  server: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true },
})).listen();
