/** Detect running Flame Lab servers that would compete with a GPU campaign. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/** Machine-wide lock: two campaigns may share the same allowed server, so server records alone cannot exclude them. */
export const CAMPAIGN_LOCK = join(tmpdir(), 'flame-lab-gpu-campaign.lock');

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Takes the GPU campaign lock or throws; a lock left by a dead process is reclaimed. Returns its release function. */
export function acquireCampaignLock(label, path = CAMPAIGN_LOCK) {
  const body = JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(path, body, { flag: 'wx' });
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try { if (JSON.parse(readFileSync(path, 'utf8')).pid === process.pid) unlinkSync(path); } catch { /* already gone */ }
      };
      process.once('exit', release);
      return release;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let holder;
      try { holder = JSON.parse(readFileSync(path, 'utf8')); } catch { holder = null; }
      if (holder && alive(holder.pid)) throw new Error(`Campagne GPU déjà active : ${holder.label} (pid ${holder.pid}, ${holder.at}).`);
      try { unlinkSync(path); } catch { /* raced */ }
    }
  }
  throw new Error('Verrou de campagne GPU indisponible.');
}
