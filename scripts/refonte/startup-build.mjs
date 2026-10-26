#!/usr/bin/env node
/** C32: production bundle inventory from Rollup's actual emitted module graph. */
import { build } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '../..');
const label = process.argv[2];
if (!/^[a-z][a-z0-9-]*$/.test(label ?? '')) throw new Error('Usage: node scripts/refonte/startup-build.mjs before|after|<label>');
const out = resolve(root, 'artifacts/refonte/C32', label);
await mkdir(out, { recursive: true });
await build({ base: './', cacheDir: 'node_modules/.vite-C32', build: { outDir: resolve(out, 'dist'), emptyOutDir: true }, plugins: [{
  name: 'c32-bundle-inventory',
  async generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((item) => item.type === 'chunk');
    const entries = chunks.filter((c) => c.isEntry).map((c) => c.fileName);
    const inventory = Object.values(bundle).filter((item) => /\.(js|css)$/.test(item.fileName)).map((item) => {
      const data = Buffer.from(item.type === 'chunk' ? item.code : item.source);
      return { file: item.fileName, bytes: data.length, gzipBytes: gzipSync(data).length,
        ...(item.type === 'chunk' ? { isEntry: item.isEntry, facade: item.facadeModuleId && relative(root, item.facadeModuleId),
          imports: item.imports, dynamicImports: item.dynamicImports,
          modules: Object.entries(item.modules).map(([id, info]) => ({ id: relative(root, id), renderedLength: info.renderedLength })) } : {}) };
    });
    await writeFile(resolve(out, 'bundle.json'), JSON.stringify({ label, commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      base: './', entries, inventory }, null, 2) + '\n');
  },
}] });
