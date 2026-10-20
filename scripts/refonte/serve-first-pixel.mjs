// C22 production build/preview. Run the listener only through Portly.
import { build, preview } from 'vite';
const config = { cacheDir: 'node_modules/.vite-C22' };
if (process.argv[2] === 'build') await build(config);
else {
  if (process.env.PORTLY !== '1') throw new Error('Serveur C22 : Portly requis.');
  await preview({ ...config, preview: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true } });
}
