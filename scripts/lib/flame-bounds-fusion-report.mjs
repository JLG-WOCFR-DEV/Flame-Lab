/** Recompute the predeclared R4a decision from raw timing and parity evidence. */
export const FLAME_BOUNDS_FUSION_CAMPAIGN = 'flame-bounds-fusion-local-campaign-v1';
export const FLAME_BOUNDS_FUSION_THRESHOLDS = Object.freeze({maxSparseRatio:.95,maxFullRatio:1.05,madMultiplier:2,rounds:9,iterations:80});
const median = values => { const s=[...values].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2; };
const mad = values => { const m=median(values);return median(values.map(v=>Math.abs(v-m))); };
const check=(v,m)=>{if(!v)throw new Error(m);};
export function evaluateBoundsFusionReport(report) {
  try {
    check(report.schemaVersion===1&&report.method===FLAME_BOUNDS_FUSION_CAMPAIGN,'report contract');
    check(report.sourceBefore.value===report.sourceAfter?.value,'sources changed');
    check(report.errors.length===0,'campaign error');
    check(JSON.stringify(report.thresholds)===JSON.stringify(FLAME_BOUNDS_FUSION_THRESHOLDS),'thresholds changed');
    const expected=['coverage-edge','coverage-safe','shapes-safe','shapes-balanced','cost-safe'];
    check(report.phases.length===expected.length,'incomplete phases');
    const summaries=[];
    for(let i=0;i<expected.length;i++) {
      const phase=report.phases[i];
      check(phase.name===expected[i]&&phase.errors.length===0,'phase order/error');
      check(phase.environment.capabilities.adapterIsFallback===false,'hardware adapter unconfirmed');
      check(phase.cleanup?.disposed&&phase.cleanup?.rollback,'cleanup missing');
      const result=phase.report;
      if(phase.name.startsWith('coverage')) {
        check(result.result==='PASS'&&result.cases.length===9,'coverage cases');
        for(const c of result.cases){check(c.fused.length===7&&c.separate.every((v,k)=>v===c.fused[k]),'bounds parity');
          check(c.fused.every((v,k)=>v===[...c.expected.min,...c.expected.max,c.expected.hold][k]),'CPU oracle');
          check(c.dye.bitEqual&&c.dye.separate===c.dye.fused,'dye parity');
          check(c.name==='nonfinite-edge'||c.transport?.bitEqual&&c.transport.dense===c.transport.boxed,'transport parity');}
        check(result.lifecycle.empty.slice(0,6).every(v=>v===0),'contraction');
        check(result.lifecycle.grown.slice(3,6).every((v,k)=>v===result.grid[k]),'growth');
        check(result.lifecycle.restored.every((v,k)=>v===result.lifecycle.initial[k]),'restored support');
        check(result.lifecycle.sessionRestored.every((v,k)=>v===result.lifecycle.densityInitial[k]),'session restore support');
      } else if(phase.name.startsWith('shapes')) {
        check(result.result==='PASS'&&result.cases.length===4,'shape cases');
        for(const c of result.cases){check(c.bitEqual&&c.states.length===3,'shape states');
          check(c.states.map(s=>s.routing).join(',')==='dense,separate,amortized','shape routing');
          check(c.states.every(s=>Math.abs(s.phase.simulationTime-1)<1e-9),'simulation clock');
          for(const key of ['velocityA','dyeA','flameA','flameB','flameSource'])check(c.states.every(s=>/^[a-f0-9]{64}$/.test(s.fields[key])&&s.fields[key]===c.states[0].fields[key]),'shape field '+key);}
      } else {
        check(result.cases.map(c=>c.scenario).join(',')==='still,moving,full','cost supports');
        for(const c of result.cases) {
          check(c.samples.length===27,'timing series');
          const byVariant={};
          for(const variant of ['dense','separate','amortized']) {
            const s=c.samples.filter(s=>s.variant===variant);
            check(s.length===9&&new Set(s.map(s=>s.round)).size===9,'timing rounds');
            check(s.every(s=>Number.isInteger(s.round)&&s.round>=0&&s.round<9&&s.iterations===80&&Number.isFinite(s.wallMs)&&s.wallMs>0&&Number.isFinite(s.encodingMs)&&s.encodingMs>=0&&s.encodingMs<=s.wallMs),'invalid timing');
            byVariant[variant]={medianMs:median(s.map(s=>s.wallMs)),madMs:mad(s.map(s=>s.wallMs))};
          }
          const ratios=Array.from({length:9},(_,round)=>c.samples.find(s=>s.variant==='amortized'&&s.round===round).wallMs/c.samples.find(s=>s.variant==='dense'&&s.round===round).wallMs);
          const ratio=median(ratios),gain=byVariant.dense.medianMs-byVariant.amortized.medianMs;
          const noise=2*Math.max(byVariant.dense.madMs,byVariant.amortized.madMs);
          const accepted=c.scenario==='full'?ratio<=1.05:ratio<=.95&&gain>noise;
          summaries.push({scenario:c.scenario,byVariant,pairedRatio:ratio,gainMs:gain,noiseFloorMs:noise,accepted});
        }
      }
    }
    return {status:summaries.every(s=>s.accepted)?'pass':'no-go',parity:true,costAccepted:summaries.every(s=>s.accepted),summaries};
  } catch(error) {return {status:'invalid',parity:false,error:error.message};}
}
