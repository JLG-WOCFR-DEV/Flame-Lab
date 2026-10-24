import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const run=(command,args,env={...process.env,CARGO_TARGET_DIR:'artifacts/refonte/C38/target'})=>execFileSync(command,args,{stdio:'inherit',env});
const binding='artifacts/refonte/C38/target/tools/bin/wasm-bindgen';
if(!existsSync(binding)) run('cargo',['install','wasm-bindgen-cli','--version','0.2.129','--root','artifacts/refonte/C38/target/tools','--locked','-j','3'],{...process.env,CARGO_TARGET_DIR:'artifacts/refonte/C38/target/cli-build'});
run('cargo',['build','-p','flame-wasm','--target','wasm32-unknown-unknown','--release','--locked']);
run(binding,['artifacts/refonte/C38/target/wasm32-unknown-unknown/release/flame_wasm.wasm','--target','web','--out-dir','artifacts/refonte/C38/target/wasm-pkg']);
