// C28: isolated production build, served only by Portly.
import { build, preview } from 'vite';
const config = { cacheDir: 'node_modules/.vite-C28' };
if (process.argv[2] === 'build') await build(config);
else {
  if (process.env.PORTLY !== '1') throw new Error('Serveur C28 : Portly requis.');
  await preview({ ...config, preview: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true } });
}
