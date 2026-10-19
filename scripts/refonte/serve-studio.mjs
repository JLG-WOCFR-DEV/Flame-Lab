// Production build/preview with a worktree-specific Vite cache. Preview via Portly only.
import { build, preview } from 'vite';
const common = { cacheDir: 'node_modules/.vite-C21' };
if (process.argv[2] === 'build') await build(common);
else {
  if (process.env.PORTLY !== '1') throw new Error('Démarrer le serveur avec Portly.');
  await preview({ ...common, preview: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true } });
}
