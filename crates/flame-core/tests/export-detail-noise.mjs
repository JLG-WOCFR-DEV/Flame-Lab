import {createNoiseLatticeData, sampleNoiseLattices} from '../../../src/core/noise.ts';
const bands = createNoiseLatticeData();
const cases = [[0,0,0], [1/128,-1/128,1], [-0.12345,0.87654,2.13],
  [0.37,-131072.013,0.73], [233300.37,-233300.19,233300.73]];
console.log(JSON.stringify(cases.map(p => [p, sampleNoiseLattices(bands,p,64,Math.fround)])));
