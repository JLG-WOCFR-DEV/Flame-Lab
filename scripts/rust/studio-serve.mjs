/** Portly supplies PORT; this entry owns only the C43 worktree's Vite cache. */
import { createServer, preview } from 'vite';
const address = { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true };
if (process.argv.includes('--preview')) await preview({ preview: address });
else await (await createServer({ cacheDir: 'node_modules/.vite-C43', server: address })).listen();
