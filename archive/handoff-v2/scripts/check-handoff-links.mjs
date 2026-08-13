import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ignoredDirectories = new Set(['node_modules', 'dist', '.git']);

function walk(directory) {
  const result = [];
  for (const entry of readdirSync(directory)) {
    if (ignoredDirectories.has(entry)) continue;
    const absolute = resolve(directory, entry);
    const stat = statSync(absolute);
    if (stat.isDirectory()) result.push(...walk(absolute));
    else result.push(absolute);
  }
  return result;
}

const markdownFiles = walk(root).filter((file) => extname(file) === '.md');
const failures = [];
let checked = 0;

for (const file of markdownFiles) {
  const source = readFileSync(file, 'utf8');
  const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
  let match;
  while ((match = linkPattern.exec(source)) !== null) {
    let target = match[1].trim();
    if (!target || /^(?:https?:|mailto:|#)/.test(target)) continue;
    if (target.startsWith('<')) target = target.slice(1, target.indexOf('>'));
    else target = target.split(/\s+["']/)[0];
    target = decodeURIComponent(target.split('#')[0]);
    if (!target) continue;
    checked += 1;
    const absolute = resolve(dirname(file), target);
    if (!existsSync(absolute)) {
      failures.push(`${relative(root, file)} -> ${target}`);
    }
  }
}

if (failures.length > 0) {
  console.error('[handoff:check] Liens locaux invalides :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`[handoff:check] ${markdownFiles.length} fichiers Markdown, ${checked} liens locaux vérifiés.`);
