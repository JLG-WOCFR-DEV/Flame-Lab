// Use the repository's machine-wide GPU lock for each bounded native run.
import { acquireCampaignLock } from '../../../scripts/refonte/flame-server-guard.mjs';
import { spawn } from 'node:child_process';
const release = await acquireCampaignLock(`C39 ${process.argv.slice(2).join(' ')}`);
try {
  const child = spawn('python3', ['crates/flame-shell-egui/scripts/measure.py', ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error',reject); child.once('exit',(code)=>resolve(code??1));
  });
} finally { release(); }
