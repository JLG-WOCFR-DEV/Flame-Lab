/** Only launched by Portly. No production route or build input is changed. */
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
const server=await createServer({cacheDir:'node_modules/.vite-C42',server:{host:'127.0.0.1',port:Number(process.env.PORT??5342),strictPort:true},plugins:[{
  name:'C42-scene-bench',configureServer(server){server.middlewares.use(async(req,res,next)=>{
    if(req.url?.split('?')[0]!=='/scene.html')return next();
    try{const html=await readFile(new URL('./scene.html',import.meta.url),'utf8');res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/scene.html',html));}catch(e){next(e);}
  });}
}]});await server.listen();server.printUrls();
