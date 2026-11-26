/** Build outputs stay under the source-manifest's existing artifacts exclusion. */
import {spawnSync} from 'node:child_process';
const result=spawnSync('cargo',process.argv.slice(2),{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:'artifacts/refonte/C38/target'}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
