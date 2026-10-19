/** Detect running Flame Lab servers that would compete with a GPU campaign. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

function real(path) { try { return realpathSync(path); } catch { return resolve(path); } }

/** True when `path` is `root` itself or below it. */
export function isInside(path, root) {
  const rel = relative(real(root), real(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Identity of a checkout: shared git object store (clones differ, worktrees match) and package name. */
export function checkoutIdentity(dir) {
  let commonDir;
  try {
    const out = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: dir, encoding: 'utf8', timeout: 5000 }).trim();
    commonDir = real(resolve(dir, out));
  } catch { /* not a git checkout */ }
  let packageName;
  try { packageName = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name; } catch { /* no package */ }
  return { commonDir, packageName };
}

/**
 * Running servers from another Flame checkout (worktree or clone, any path).
 * Servers rooted in `root` and the explicit control ports are allowed.
 */
export function competingFlameServers(servers, { root, controlPorts = [], identify = checkoutIdentity }) {
  const own = identify(root);
  return servers.filter((server) => {
    if (server.state !== 'running' || !server.directory) return false;
    if (isInside(server.directory, root) || controlPorts.includes(server.port)) return false;
    const other = identify(server.directory);
    return (own.commonDir !== undefined && other.commonDir === own.commonDir)
      || (own.packageName !== undefined && other.packageName === own.packageName);
  });
}
