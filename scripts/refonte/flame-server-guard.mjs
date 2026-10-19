/** Detect running Flame Lab servers that would compete with a GPU campaign. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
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

/**
 * Removes a stale lock only if it still holds `staleBody`, under a short reclaim
 * guard: two contenders cannot both delete, nor delete a lock just re-acquired.
 */
export function reclaimStaleLock(path, staleBody) {
  const guard = `${path}.reclaim`;
  try { writeFileSync(guard, String(process.pid), { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A reclaimer that crashed leaves its guard behind: expire it after 10 s.
    try { if (Date.now() - statSync(guard).mtimeMs > 10_000) unlinkSync(guard); } catch { /* raced */ }
    return false;
  }
  try {
    let current;
    try { current = readFileSync(path, 'utf8'); } catch { return true; } // Already gone.
    if (current !== staleBody) return false; // A new owner holds it now.
    unlinkSync(path);
    return true;
  } finally {
    try { unlinkSync(guard); } catch { /* already gone */ }
  }
}

/** Takes the GPU campaign lock or throws; a lock left by a dead process is reclaimed. Returns its release function. */
export function acquireCampaignLock(label, path = CAMPAIGN_LOCK) {
  const body = JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      writeFileSync(path, body, { flag: 'wx' });
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try { if (readFileSync(path, 'utf8') === body) unlinkSync(path); } catch { /* already gone */ }
      };
      process.once('exit', release);
      return release;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let raw, holder, age = 0;
      try { raw = readFileSync(path, 'utf8'); age = Date.now() - statSync(path).mtimeMs; } catch { continue; } // Released meanwhile.
      try { holder = JSON.parse(raw); } catch { holder = null; }
      if (holder && alive(holder.pid)) throw new Error(`Campagne GPU déjà active : ${holder.label} (pid ${holder.pid}, ${holder.at}).`);
      // An unreadable lock may be one being written right now: only an old one counts as stale.
      if (!holder && age < 5_000) throw new Error('Verrou de campagne GPU en cours d’écriture : réessayer.');
      reclaimStaleLock(path, raw);
    }
  }
  throw new Error('Verrou de campagne GPU indisponible.');
}
