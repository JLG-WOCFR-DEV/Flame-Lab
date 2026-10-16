import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({root:process.cwd(),base:'./',build:{outDir:'artifacts/integration-example-dist',emptyOutDir:true,target:'es2023',minify:'oxc',rolldownOptions:{input:resolve('examples/threejs-integration/index.html')}}});
