/** C42's isolated native build cache. No changes to shared npm installation. */
import { spawnSync } from 'node:child_process';
const args=process.argv.slice(2);
const result=spawnSync('cargo',['+stable',...args],{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:'artifacts/refonte/C42/target'}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
