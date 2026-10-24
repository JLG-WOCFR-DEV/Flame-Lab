// Bounded visual check, including UI-only mode; shares the repository GPU lock.
// Run through Portly. Close the window to finish; no benchmark report is emitted.
import { acquireCampaignLock } from '../../scripts/refonte/flame-server-guard.mjs';
import { spawn } from 'node:child_process';
const release = await acquireCampaignLock('C39 GPUI text probe');
let child;
let timeout;
const env = { ...process.env };
delete env.C39_REPORT;
try {
  child = spawn('artifacts/refonte/C39/apps/Flame C39 gpui.app/Contents/MacOS/flame-shell-gpui', [], {
    stdio: 'inherit',
    env,
  });
  timeout = setTimeout(() => child.kill('SIGTERM'), 120_000);
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 124));
  });
} finally {
  clearTimeout(timeout);
  if (child && child.exitCode === null) child.kill('SIGTERM');
  release();
}
