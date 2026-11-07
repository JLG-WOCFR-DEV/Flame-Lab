#!/usr/bin/env node
/** Rebuild C44 tables from complete, admitted campaigns; never mix attempts. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
export async function writeEngineReport(path) {
const directory=resolve(path);
const c=JSON.parse(await readFile(join(directory,'campaign.json'),'utf8'));
assert.equal(c.complete,true,'Campagne incomplète : aucune synthèse qualifiante.');
assert.equal(c.valid,true,'Campagne non admise.');
assert.deepEqual(c.errors,[]);
const median=values=>{const a=values.toSorted((x,y)=>x-y),m=a.length>>1;assert.ok(a.length&&a.every(Number.isFinite));return a.length%2?a[m]:(a[m-1]+a[m])/2;};
const f=n=>Number.isFinite(n)?n.toFixed(3):'—';
const range=a=>a.length?`${f(median(a))} [${f(Math.min(...a))}–${f(Math.max(...a))}]`:'—';
const table=(columns,rows)=>['| '+columns.join(' | ')+' |','| '+columns.map(()=>'---').join(' | ')+' |',...rows.map(row=>'| '+row.join(' | ')+' |')].join('\n');
const paired=c.paired?.filter(p=>p.complete)??[];
const lines=[`# C44 — ${c.kind}`,`\n${c.startedAt} → ${c.finishedAt}. Commit ${c.commit}. ${c.browser??'Versions navigateur dans les rapports enfants'}. ${c.machine.cpu}.`,
 '\nCampagne complète ; sources et build inchangés ; instances vérifiées. Les étendues décrivent les passages, sans intervalle de confiance.'];
if(['trace','studio','startup'].includes(c.kind)&&c.engines.length===1)lines.push('Un seul moteur mesuré : aucune comparaison appariée ni qualification de bascule.');
if(c.kind==='trace'){
 lines.push('\nGPU en ms : médianes par fenêtre de 600 images. Ratio formé dans chaque paire, puis médiane des ratios. Le total est l’union des intervalles GPU ; les sections peuvent se recouvrir et ne se somment pas au total. Les timestamps rAF simulés ne qualifient pas la cadence d’affichage.');
 lines.push(table(['Recette','TSL ms médiane [min–max]','wasm ms médiane [min–max]','Ratio apparié médian','Étendue des ratios','Dans ±3 %','Porte ≤1,03'],paired.map(p=>[p.preset,range(p.pairs.map(x=>x.tsl)),range(p.pairs.map(x=>x.wasm)),f(p.ratio.median),`${f(Math.min(...p.pairs.map(x=>x.ratio)))}–${f(Math.max(...p.pairs.map(x=>x.ratio)))}`,p.ratio.median>=.97&&p.ratio.median<=1.03?'oui':'non',p.qualifies?'PASS':'ÉCHEC'])));
 if(c.calm){ // C58: held calm gate, pauses and discarded pairs
  const loads=c.passes.map(p=>p.calmWatch?.maxLoad).filter(Number.isFinite);
  lines.push('\n## Porte de calme tenue (C58)\n\n'+c.calm.rule);
  lines.push(table(['Pauses','Pause cumulée','Raisons','Paires écartées','Charge max par page, médiane [min–max]'],[[c.calm.pauses.length,`${(c.calm.used/60000).toFixed(1)} min`,[...new Set(c.calm.pauses.flatMap(p=>p.reasons))].join(', ')||'—',c.calm.discarded.length,range(loads)]]));
  const gpus=c.passes.map(p=>p.calmWatch?.samples?.[0]?.gpu).filter(Number.isFinite); // C61: before the page, the page itself counts afterwards
  lines.push(`\nOccupation GPU avant page (C61) : ${gpus.length?`médiane ${median(gpus)} % [${Math.min(...gpus)}–${Math.max(...gpus)}], ${gpus.length}/${c.passes.length} pages`:'non relevée'}.`);
  if(c.calm.discarded.length)lines.push(table(['Paire','Recette','Essai','Raison'],c.calm.discarded.map(d=>[d.pair,d.preset,d.attempt,d.reason])));
 }
 const sections=['simulation','light','scene','raymarch','temporal','bloom','composition'];
 lines.push('\n## Sections (médiane des médianes de fenêtre, ms)');
 lines.push(table(['Recette','Moteur',...sections],c.presets.flatMap(preset=>c.engines.map(engine=>[preset,engine,...sections.map(section=>f(median(c.passes.filter(p=>p.preset===preset&&p.engine===engine).map(p=>p.summary.gpu.sections[section].median))))]))));
 if(c.engines.length===2){
 lines.push('\n## Ratios par section (médiane des ratios appariés)');
 lines.push(table(['Recette',...sections],c.presets.map(preset=>[preset,...sections.map(section=>f(median(Array.from({length:c.rounds},(_,i)=>{const pair=c.passes.filter(p=>p.preset===preset&&p.pair===i+1);return pair.find(p=>p.engine==='wasm').summary.gpu.sections[section].median/pair.find(p=>p.engine==='tsl').summary.gpu.sections[section].median;}))))])));
 }
}else if(c.kind==='studio'){
 lines.push('\nIntervalles rAF réels ; chauffe 5 s puis mesure 15 s. Les deux ordres figurent dans chaque cellule. Le p95 rAF est une mesure de présentation, pas un temps GPU.');
 lines.push(table(['Recette','Cellule','Moteur','n','FPS médians [min–max]','p95 ms [min–max]','p99 ms [min–max]','Passages ≥55fps et p95≤20ms'],c.presets.flatMap(preset=>['build','dev'].flatMap(environment=>['cold','warm'].flatMap(cache=>c.engines.map(engine=>{const p=c.passes.filter(p=>p.preset===preset&&p.environment===environment&&p.cache===cache&&p.engine===engine);return [preset,`${environment}/${cache}`,engine,p.length,range(p.map(p=>p.summary.statistics.medianFps)),range(p.map(p=>p.summary.statistics.p95IntervalMs)),range(p.map(p=>p.summary.statistics.p99IntervalMs)),`${p.filter(p=>p.summary.meetsCriterion).length}/${p.length}`];}))))));
 lines.push('\n## Réglages finaux (valeurs observées ; trajectoires dans les données brutes)');
 lines.push(table(['Recette','Moteur','Sous-pas max','Cycles pression','Échelle','Rayons'],c.presets.flatMap(preset=>c.engines.map(engine=>{const p=c.passes.filter(p=>p.preset===preset&&p.engine===engine);const unique=k=>[...new Set(p.map(p=>p.summary.finalSettings[k]))].sort((a,b)=>a-b).join(', ');return [preset,engine,...['maxSubsteps','pressureCycles','renderScale','raySteps'].map(unique)];}))));
 lines.push('\n## Ratios des p95 rAF appariés (diagnostic)');
 lines.push(table(['Recette','Ratio médian','Étendue'],paired.map(p=>[p.preset,f(p.ratio.median),`${f(Math.min(...p.pairs.map(x=>x.ratio)))}–${f(Math.max(...p.pairs.map(x=>x.ratio)))}`])));
}else if(c.kind==='startup'){
 lines.push('\nDétecteur C22 inchangé : masque à 10 s, couverture 20 %, trois images consécutives. Froid = nouveau processus/profil ; chaud = rechargement dans ce profil. Caches OS/pilote non purgés.');
 lines.push(table(['Recette','Surface','Cache','TSL depuis 1er rAF ms [min–max]','wasm depuis 1er rAF ms [min–max]','Δ apparié médian ms','Porte ≤TSL'],paired.map(p=>[p.preset,p.surface??'studio',p.cache,range(p.pairs.map(x=>x.tsl)),range(p.pairs.map(x=>x.wasm)),f(p.deltaMedian),p.qualifies?'PASS':'ÉCHEC'])));
 lines.push('\n## Depuis navigationStart');
 lines.push(table(['Recette','Surface','Cache','Moteur','n','ms médiane [min–max]','<2s depuis 1er rAF'],c.presets.flatMap(preset=>(c.surfaces??['studio']).flatMap(surface=>['cold','warm'].flatMap(cache=>c.engines.map(engine=>{const p=c.passes.filter(p=>p.preset===preset&&(p.surface??'studio')===surface&&p.cache===cache&&p.engine===engine);return [preset,surface,cache,engine,p.length,range(p.map(p=>p.summary.navigationMs)),`${p.filter(p=>p.summary.meetsCriterion).length}/${p.length}`];}))))));
}else if(c.kind==='size'){
 const s=c.sizes;
 lines.push(table(['Graphe','Octets bruts','Octets gzip','Fichiers'],['initial','tslReady','wasmReady'].map(k=>[k,s[k].bytes,s[k].gzipBytes,s[k].files.length])));
 lines.push('\n'+s.initialDefinition+' '+s.gzip);
 lines.push(table(['Chunk','Octets bruts','Octets gzip','Imports statiques'],s.inventory.map(i=>[i.file,i.bytes,i.gzipBytes,i.imports.join(', ')])));
}else if(c.kind==='app'){
 lines.push(table(['Test','Moteur','Code sortie','Instances vérifiées'],c.passes.map(p=>[p.script,p.engine,p.exitCode,p.observations.length])));
}
await writeFile(join(directory,'summary.md'),lines.join('\n\n')+'\n');
return join(directory,'summary.md');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(await writeEngineReport(process.argv[2]));
