// Capture and wasm arms use an already-running dedicated Portly server.
const [command,port]=process.argv.slice(2);
if(command==='capture' || command==='wasm'){
  process.argv.splice(2,2,port);
  if(command==='capture') await import('./c138-capture.mjs');
  else await import('./c138-wasm.mjs');
} else if(command==='native') await import('./c138-native.mjs');
else if(command==='oracle') await import('./c138-oracle.mjs');
else if(command==='compare' || !command) await import('./c138-compare.mjs');
else throw Error('c138 [capture PORT | wasm PORT | native | oracle | compare]');
