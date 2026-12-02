// Real wgpu compute and image probes, serialized with Chrome and the other native lots.
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireCampaignLock } from './flame-server-guard.mjs';

let release;
while (!release) {
  try {
    release = await acquireCampaignLock('C140 solveur natif');
  } catch (error) {
    if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
    console.log(error.message);
    await delay(10000);
  }
}
try {
  const child = spawn(
    process.execPath,
    [
      'scripts/rust/cargo.mjs',
      'test',
      '-p',
      'flame-core',
      '--test',
      'native_solver',
      '--',
      '--ignored',
      '--test-threads=1',
      '--nocapture',
    ],
    {
      env: { ...process.env, FLAME_GPU_LOCK_HELD: '1' },
      stdio: 'inherit',
    },
  );
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`C140 GPU : sortie ${code}`))));
  });
} finally {
  release();
}
