// C32 production preview. Only Portly owns this persistent listener.
import { preview } from 'vite';
if (process.env.PORTLY !== '1') throw new Error('Serveur C32 : Portly requis.');
const variant = process.env.C32_VARIANT ?? 'before';
if (!/^[a-z][a-z0-9-]*$/.test(variant)) throw new Error('Variante C32 invalide.');
await preview({ cacheDir: 'node_modules/.vite-C32', build: { outDir: `artifacts/refonte/C32/${variant}/dist` },
  preview: { host: '127.0.0.1', port: Number(process.env.PORT), strictPort: true } });
