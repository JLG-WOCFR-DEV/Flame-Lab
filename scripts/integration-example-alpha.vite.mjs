import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({root:process.cwd(),base:'./',build:{outDir:'artifacts/native-alpha-integration-2026-10-12/compiled-r1',emptyOutDir:true,target:'es2023',minify:'oxc',rolldownOptions:{input:resolve('examples/threejs-integration/index.html')}}});
