/** C42's isolated native build cache, owned by the checkout. No changes to shared npm installation. */
import { spawnSync } from 'node:child_process';
import { sceneTarget } from './paths.mjs';
const args=process.argv.slice(2);
const result=spawnSync('cargo',['+stable',...args],{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:sceneTarget}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
