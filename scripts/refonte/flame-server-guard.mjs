/** Detect running Flame Lab servers that would compete with a GPU campaign. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

function real(path) { try { return realpathSync(path); } catch { return resolve(path); } }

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
 * Running Flame servers (this checkout, its worktrees or another clone) that
 * could host a concurrent GPU campaign. Only the caller's own server and its
 * control server, named by port, are allowed: a second campaign registered
 * against the same checkout still competes.
 */
export function competingFlameServers(servers, { root, allowedPorts = [], identify = checkoutIdentity }) {
  const own = identify(root);
  return servers.filter((server) => {
    if (server.state !== 'running' || !server.directory) return false;
    if (allowedPorts.includes(server.port)) return false;
    const other = identify(server.directory);
    return (own.commonDir !== undefined && other.commonDir === own.commonDir)
      || (own.packageName !== undefined && other.packageName === own.packageName);
  });
}
