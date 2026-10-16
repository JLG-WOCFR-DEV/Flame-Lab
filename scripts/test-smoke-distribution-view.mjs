import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { CollisionSmokeDistribution } = await vite.ssrLoadModule('/src/components/volume-panel/CollisionSmokeDistribution.tsx');
  const nodes = node => !node || typeof node !== 'object' ? [] : Array.isArray(node)
    ? node.flatMap(nodes) : [node, ...nodes(node.props?.children)];
  const distribution = { region: { label: 'Pièce en feu', minimum: [0, 0, 0], maximum: [1, 4, 1] },
    integratedSmokeDensity: 100, integratedSmokeDensityInRegion: 20, integratedSmokeDensityAbove: 30,
    integratedSmokeDensityBelow: 10, integratedSmokeDensityBeside: 40, intersectsDomain: true,
    bands: [0, 1, 2, 3].map(index => ({ minimumY: index, maximumY: index + 1, integratedSmokeDensity: 5, fractionOfRegion: .25 })) };
  const tree = nodes(CollisionSmokeDistribution({ distribution, capturedAtSimulationTime: 12.65 }));
  assert.equal(tree[0].type, 'details');
  assert.equal(tree[0].props.open, undefined, 'extra diagnostic waits behind a disclosure');
  assert.equal(tree.find(node => node.type === 'summary').props.children[1].props.children[0], '12.65');
  const values = tree.filter(node => node.type === 'dd').map(node => node.props.children);
  assert.deepEqual(values, ['20.0 %', '30.0 %', '40.0 %', '10.0 %'], 'domain fractions remain distinct from the internal-band denominator');
  const table = tree.find(node => node.type === 'table'); assert.ok(table);
  const rows = nodes(table).filter(node => node.type === 'tr').slice(1);
  assert.deepEqual(rows.map(row => nodes(row).find(node => node.props?.scope === 'row').props.children[0]), [75, 50, 25, 0], 'height bands read top to bottom');
  assert.equal(tree.filter(node => node.props?.['aria-hidden'] === 'true').length, 4, 'visual bars do not duplicate the semantic table values');
  assert.equal(CollisionSmokeDistribution({ capturedAtSimulationTime: 0 }), null, 'v1 report has no fabricated distribution');
  const empty = nodes(CollisionSmokeDistribution({ distribution: { ...distribution, integratedSmokeDensity: 0 }, capturedAtSimulationTime: 0 }));
  assert.ok(empty.some(node => node.props?.children === 'Pas de fumée à cet instant.'));
  assert.equal(empty.some(node => node.type === 'table'), false, 'empty capture has no meaningless percentage bars');
  const external = nodes(CollisionSmokeDistribution({ distribution: { ...distribution, intersectsDomain: false, integratedSmokeDensityInRegion: 0 }, capturedAtSimulationTime: 1 }));
  assert.ok(external.some(node => node.props?.children === 'Cette boîte est hors du domaine capturé.'));
  assert.equal(external.some(node => node.type === 'table'), false);
} finally { await vite.close(); }
console.log('[smoke-distribution-view] PASS: actual disclosure, captured time, disjoint domain fractions, top-down internal bands, semantic values and empty/legacy/outside states.');
