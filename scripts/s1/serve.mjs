/** Portly-only dev entry. /s1.html is virtual; production build inputs stay intact. */
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
const port = Number(process.env.PORT ?? 5338);
const server = await createServer({ cacheDir: 'artifacts/refonte/C38/target/vite-C38', server: { host: '127.0.0.1', port, strictPort: true, fs:{allow:[process.cwd(),realpathSync('artifacts/refonte/C38')]}  }, plugins: [{
  name: 's1-development-only', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url?.split('?')[0] !== '/s1.html') return next();
      try { const html = await readFile(new URL('./s1.html', import.meta.url), 'utf8');
        res.setHeader('Content-Type', 'text/html'); res.end(await server.transformIndexHtml('/s1.html', html));
      } catch (e) { next(e); }
    });
  },
}] });
await server.listen(); server.printUrls();
