import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
try {
  const { VolumeSimulationCategory } = await vite.ssrLoadModule('/src/components/volume-panel/VolumeSimulationCategory.tsx');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { volumeDialConfig, collectVolumeDialSnapshot, applyVolumeDialValues, applyVolumeDialAction } = await vite.ssrLoadModule('/src/components/volumeDialConfig.ts');
  assert.equal(DEFAULT_VOLUME_CONTROLS.advectionScheme, 'semi-lagrangian', 'stable remains the default');
  const controls = Object.freeze({ ...DEFAULT_VOLUME_CONTROLS });
  function elements(node) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(elements);
    return [node, ...elements(node.props?.children)];
  }
  for (const audienceMode of ['creation', 'lab']) {
    const changes = [];
    const tree = elements(VolumeSimulationCategory({ controls, audienceMode, onChange: (...args) => changes.push(args) }));
    const select = tree.find(node => node.type === 'select' && node.props['aria-label'] === 'Transport du feu et de la fumée');
    assert.ok(select, `${audienceMode}: the actual Fluide panel must expose transport`);
    assert.equal(select.props.value, 'semi-lagrangian');
    const options = elements(select).filter(node => node.type === 'option');
    assert.deepEqual(options.map(node => node.props.value), ['semi-lagrangian', 'maccormack']);
    assert.match(options[1].props.children, /expérimental/);
    const help = tree.find(node => node.props?.id === select.props['aria-describedby']);
    assert.ok(help, 'help must be associated with the native select');
    assert.match(help.props.children, /coût|Coût|coûte/);
    select.props.onChange({ currentTarget: { value: 'maccormack' } });
    assert.deepEqual(changes, [['advectionScheme', 'maccormack']], 'patch only the existing transport control');
    select.props.onChange({ currentTarget: { value: 'semi-lagrangian' } });
    select.props.onChange({ currentTarget: { value: 'corrupt-choice' } });
    assert.equal(changes.length, 1, 'unchanged/invalid options must not record a history mutation');
    const detailed = elements(VolumeSimulationCategory({ controls: { ...controls, advectionScheme: 'maccormack' }, audienceMode, onChange: () => {} })).find(node => node.type === 'select');
    assert.equal(detailed.props.value, 'maccormack', 'restored controls must drive the selection');
  }
  const look = volumeDialConfig('Rendu', controls);
  assert.equal(look.projectionFluide.schémaAdvection, undefined, 'remove the old Rendu selector');
  const stableSnapshot = collectVolumeDialSnapshot('Rendu', controls);
  const detailedControls = { ...controls, advectionScheme: 'maccormack' };
  const detailedSnapshot = collectVolumeDialSnapshot('Rendu', detailedControls);
  assert.equal(stableSnapshot.signature, detailedSnapshot.signature, 'transport does not rebuild the Rendu dial tree');
  assert.equal(detailedSnapshot.values.projectionFluide.schémaAdvection, undefined);
  const staleChanges = [];
  applyVolumeDialValues('Rendu', { ...detailedSnapshot.values, projectionFluide: { ...detailedSnapshot.values.projectionFluide, schémaAdvection: 'semi-lagrangian' } }, detailedControls, (...args) => staleChanges.push(args));
  assert.ok(!staleChanges.some(([key]) => key === 'advectionScheme'), 'a stale old Rendu snapshot must not undo the explicit Fluide selection');
  const resetChanges = [];
  applyVolumeDialAction('Rendu', 'projectionFluide.réinit', (...args) => resetChanges.push(args));
  assert.deepEqual(resetChanges.map(([key]) => key), ['simulationQuality', 'pressureIterations', 'adaptiveSimulationQuality'], 'Rendu reset retains its budget controls without resetting Fluide transport');
  console.log('[volume-advection-control] PASS: actual controlled native selector, both audiences, one existing control patch, restore and stale Rendu isolation; GPU qualification separate.');
} finally { await vite.close(); }
