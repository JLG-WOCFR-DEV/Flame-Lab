/** Stable, locked workspace; outputs isolated from the S1 baseline and shells. */
import { spawnSync } from 'node:child_process';
import { rustTarget } from './paths.mjs';
const args = process.argv.slice(2);
if (args[0] !== 'fmt' && !args.includes('--locked')) args.splice(args.includes('--') ? args.indexOf('--') : args.length, 0, '--locked');
const result = spawnSync('cargo', ['+stable', ...args], {
  stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: rustTarget },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
