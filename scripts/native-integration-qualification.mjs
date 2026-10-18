import assert from 'node:assert/strict';

export const NATIVE_INTEGRATION_PROTOCOL = 'scripts/native-integration-qualification.mjs';
const archive = 'artifacts/native-emission-exports-2026-10-12/evidence-qualified-r1/native-evidence';
const defaults = Object.freeze({
  buildId: 'bf4ca0f30b77e9d71fb08c69d3a407b751c77f7a7d0a2e8971d25b2d149d76ad',
  runtime: 'fe60252d60eccd22ee69970a7410785ad89f9c45d7c2af3a09fbcb287da3218f',
  outputs: 'd03903832683113eac9b34700bc1ae3462f6e6a9102fe988d53b5e05cc7da463',
  sourceRoot: archive + '/source-full-r1/cases',
  guidedRoot: archive + '/guided-full-r1/cases',
  compiledDirectory: 'artifacts/native-emission-integration-2026-10-13/compiled-r1',
  compiledUrl: 'http://127.0.0.1:5210/examples/threejs-integration/index.html',
});
const flags = { buildId: 'native-build-id', runtime: 'runtime-sha', outputs: 'outputs-sha',
  sourceRoot: 'source-root', guidedRoot: 'guided-root', compiledDirectory: 'compiled-dir', compiledUrl: 'compiled-url' };

/** Independent expected identities: never infer them from a result being reviewed. */
export function nativeIntegrationQualification(argv = process.argv) {
  const identityFlags = ['native-build-id', 'runtime-sha', 'outputs-sha'];
  if (identityFlags.some(flag => argv.includes('--' + flag)))
    assert(identityFlags.every(flag => argv.includes('--' + flag)), 'Supply all three expected native identities');
  const result = {};
  for (const [key, flag] of Object.entries(flags)) {
    const index = argv.indexOf('--' + flag);
    assert(index < 0 || argv.lastIndexOf('--' + flag) === index, 'Duplicate --' + flag);
    const value = index < 0 ? defaults[key] : argv[index + 1];
    assert(typeof value === 'string' && value.length && !value.startsWith('--'), 'Missing --' + flag + ' value');
    result[key] = value;
  }
  for (const key of ['buildId', 'runtime', 'outputs']) assert.match(result[key], /^[a-f0-9]{64}$/);
  assert(['http:', 'https:'].includes(new URL(result.compiledUrl).protocol));
  return Object.freeze(result);
}

export function nativeIntegrationArguments(qualification) {
  return Object.entries(flags).flatMap(([key, flag]) => ['--' + flag, qualification[key]]);
}
