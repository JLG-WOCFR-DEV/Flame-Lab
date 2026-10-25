#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { runEngineCampaign } from './engine-campaign.mjs';
const {values,positionals}=parseArgs({allowPositionals:true,options:{
  engine:{type:'string',default:'paired'},presets:{type:'string'},rounds:{type:'string'},out:{type:'string'},
  surfaces:{type:'string'},port:{type:'string'},'dev-port':{type:'string'},help:{type:'boolean'},
}});
if(values.help) console.log('npm run perf:engines -- trace|studio|startup|size|app [--engine paired|tsl|wasm] [--rounds 10] [--surfaces studio,bench] [--presets bougie,bois,torche,lance,brasier,fumee] [--out nouveau-dossier] [--port 5346] [--dev-port 5344]');
else await runEngineCampaign(positionals[0],values);
