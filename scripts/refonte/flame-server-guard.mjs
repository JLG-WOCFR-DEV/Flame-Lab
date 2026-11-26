/** Detect running Flame Lab servers that would compete with a GPU campaign. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { connect, createServer } from 'node:net';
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

/**
 * Machine-wide GPU campaign lock: an exclusive listener on a fixed loopback
 * port. Binding is atomic and the OS releases it when the process ends, even
 * on a crash, so there is never a stale lock to reclaim (no lock file).
 * Two campaigns may share the same allowed server, so server records alone
 * cannot exclude them.
 */
export const CAMPAIGN_LOCK_PORT = 47391;

function holderOf(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port }, () => {});
    let data = '';
    socket.setTimeout(500, () => socket.destroy());
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('close', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    socket.on('error', () => resolve(null));
  });
}

/** Takes the lock or rejects; resolves to an idempotent release function. Released at exit regardless. */
export async function acquireCampaignLock(label, port = CAMPAIGN_LOCK_PORT) {
  const info = JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() });
  // A probe that closes abruptly resets the socket: never let that crash the campaign holding the lock.
  const server = createServer((socket) => { socket.on('error', () => {}); socket.end(info); });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const holder = await holderOf(port);
    throw new Error(holder
      ? `Campagne GPU déjà active : ${holder.label} (pid ${holder.pid}, ${holder.at}).`
      : `Campagne GPU déjà active, ou port ${port} occupé par un autre service.`);
  }
  server.unref(); // The lock never keeps a finished campaign alive.
  let released = false;
  return () => { if (!released) { released = true; server.close(); } };
}
