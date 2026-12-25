#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { DEEP_LINK_QUERY_VALUES, MAX_DEEP_LINK_LENGTH, parseDeepLinkUrl } from '../electron/deepLink.mjs';

const base = 'flame-lab://app/index.html#flame-core-v1=';
const entry = 'flame-lab://app/index.html';
const fragment = '#flame-core-v1=YWJj';

// desktop:check also runs on Node 22.12, where TypeScript needs this explicit flag.
function runStudioAssertions(source) {
  const result = spawnSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', '--input-type=module', '-e', source,
  ], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 30_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('desktop links accept only the studio entry and preserve the opaque base64url fragment', () => {
  for (const payload of ['eyJ2ZXJzaW9uIjoxfQ', 'YWJj-_', 'a']) {
    assert.equal(parseDeepLinkUrl(base + payload), base + payload);
    assert.equal(parseDeepLinkUrl('flame-lab://app/#flame-core-v1=' + payload), base + payload);
  }
  // Invalid JSON/base64 length is deliberately left to the studio's C6 admission.
});

test('the Electron query allow-list stays synchronized with the real studio catalogue, presets and tiers', () => {
  runStudioAssertions(`
    import assert from 'node:assert/strict';
    import { DEEP_LINK_QUERY_VALUES } from './electron/deepLink.mjs';
    import { PRESETS } from './src/core/presets.ts';
    import { GRID_TIERS } from './src/core/sim/gridSpec.ts';
    import { STUDIO_SCENES } from './src/app/scenes/catalogue.ts';
    import { AMBIENCES, WEATHERS } from './src/core/render/ambience.ts';
    assert.deepEqual(DEEP_LINK_QUERY_VALUES, {
      scene: STUDIO_SCENES.map((scene) => scene.id),
      preset: PRESETS.map((preset) => preset.id),
      tier: GRID_TIERS,
      foyer: ['buches', 'buches-froid'],
      decor: AMBIENCES.map((entry) => entry.id),
      meteo: WEATHERS.map((entry) => entry.id).filter((id) => id !== 'aucune'),
      cinema: ['on'], fumee: ['on', 'off'], nappes: ['on', 'off'],
    });
  `);
});

test('each allowed studio query value is accepted literally, without adding absent keys', () => {
  for (const [key, values] of Object.entries(DEEP_LINK_QUERY_VALUES)) {
    for (const value of values) {
      const query = '?' + key + '=' + value;
      for (const path of [entry, 'flame-lab://app/']) {
        assert.equal(parseDeepLinkUrl(path + query + fragment), entry + query + fragment);
      }
    }
  }
});

test('studio query keys in every order and subset are rebuilt in scene/preset/tier order', () => {
  const canonical = ['scene=piece', 'preset=bois', 'tier=XL'];
  const [scene, preset, tier] = canonical;
  for (const order of [
    [scene, preset, tier], [scene, tier, preset], [preset, scene, tier],
    [preset, tier, scene], [tier, scene, preset], [tier, preset, scene],
  ]) {
    for (let mask = 1; mask < 8; mask += 1) {
      const selected = order.filter((_, index) => mask & (1 << index));
      const inputQuery = '?' + selected.join('&');
      const expectedQuery = '?' + canonical.filter((pair) => selected.includes(pair)).join('&');
      for (const path of [entry, 'flame-lab://app/']) {
        const target = parseDeepLinkUrl(path + inputQuery + fragment);
        assert.equal(target, entry + expectedQuery + fragment);
        assert.equal(parseDeepLinkUrl(target), target, 'canonical output must remain admissible');
      }
    }
  }
});

test('accept actual studioSceneUrl/createShareUrl links for recipes and decorated scenes', () => {
  runStudioAssertions(`
    import assert from 'node:assert/strict';
    import { parseDeepLinkUrl } from './electron/deepLink.mjs';
    import { STUDIO_SCENES, admitStudioScene, studioSceneUrl } from './src/app/scenes/catalogue.ts';
    import { createSceneDocument, createShareUrl, readSceneFromUrl } from './src/core/persistence/index.ts';

    for (const entry of ['flame-lab://app/index.html', 'flame-lab://app/']) {
      for (const scene of [null, ...STUDIO_SCENES]) {
        const preset = scene?.preset ?? 'torche';
        const document = {
          ...createSceneDocument(preset, 'M'),
          ...(scene ? { camera: scene.camera } : {}),
          // C75/C76: a document always carries the new render keys (here the recipe's).
          flow: { wind: [0.2, 0.1, -0.3] }, render: { ...createSceneDocument(preset, 'M').render, exposure: 3 },
        };
        const studioUrl = studioSceneUrl(entry, scene, preset, 'M');
        const sharedUrl = createShareUrl(document, studioUrl);
        const target = parseDeepLinkUrl(sharedUrl);
        const query = (scene ? '?scene=' + scene.id + '&' : '?') + 'preset=' + preset + '&tier=M';
        assert.equal(target, 'flame-lab://app/index.html' + query + new URL(sharedUrl).hash);
        assert.deepEqual(readSceneFromUrl(target), document);
        const admitted = admitStudioScene(target, readSceneFromUrl(target));
        assert.equal(admitted.scene, scene);
        assert.deepEqual(admitted.document, document);
      }
    }
  `);
});

test('C204: accept the links of the welcome fire and of a chosen ambience', () => {
  runStudioAssertions(`
    import assert from 'node:assert/strict';
    import { parseDeepLinkUrl } from './electron/deepLink.mjs';
    import { readAmbience, urlWithAmbience } from './src/app/ambienceLink.ts';
    import { openingFire, urlWithFire } from './src/app/welcomeFire.ts';
    import { createSceneDocument, createShareUrl } from './src/core/persistence/index.ts';
    const share = createShareUrl(createSceneDocument('bois', 'M'), urlWithFire('flame-lab://app/index.html', 'buches'));
    const none = { decor: null, weather: 'aucune', cinema: false, smoke: null, sheets: null };
    for (const choices of [none, { decor: 'lune', weather: 'neige', cinema: true, smoke: true, sheets: false }, { ...none, weather: 'pluie' }]) {
      const link = urlWithAmbience(share, choices), target = parseDeepLinkUrl(link);
      assert.equal(target, link);
      assert.deepEqual(readAmbience(new URL(target).search), choices);
      assert.equal(openingFire(target), 'buches');
    }
  `);
});

test('reject unknown, empty, encoded, repeated or malformed studio query parameters', () => {
  const queries = [
    'other=bois', 'scene=piece&debug=1', 'Preset=bois', 'Scene=piece', 'Tier=M',
    'preset=BOIS', 'scene=Piece', 'tier=m', 'tier=XXL',
    '%70reset=bois', 'preset=%62ois', 'preset=bo%69s', 'tier=%4D', 'scene=pi%65ce',
    'preset=bois%26tier=M', 'preset=bois%', 'preset=bois%00', 'tier=M%0A',
    'pre+set=bois', 'preset=+bois', 'preset=bois+', 'scene=pi+ece', 'tier=M+',
    'preset=bois+tier=M', 'preset=bois&+tier=M',
    '', '&preset=bois', 'preset=bois&', 'preset=bois&&tier=M',
    'preset', '=bois', 'preset=bois=bois', 'preset=bois;tier=M', '?preset=bois',
    'preset[]=bois', '__proto__=bois', 'constructor=bois', 'toString=bois',
    'preset= bois', 'scene=piece\t', 'tier=M\n',
  ];
  for (const [key, values] of Object.entries(DEEP_LINK_QUERY_VALUES)) {
    queries.push(key + '=', key + '=unknown');
    queries.push(key + '=' + values[0] + '&' + key + '=' + values[0]);
    queries.push(key + '=' + values[0] + '&' + key + '=' + values[1]);
  }
  for (const query of queries) {
    for (const path of [entry, 'flame-lab://app/']) {
      const url = path + '?' + query + fragment;
      assert.equal(parseDeepLinkUrl(url), null, url);
    }
  }
});

test('studio queries require a nonempty C6 scene fragment', () => {
  for (const query of ['preset=bois', 'tier=M', 'scene=piece', 'scene=piece&preset=bois&tier=M']) {
    for (const path of [entry, 'flame-lab://app/']) {
      for (const hash of ['', '#', '#flame-core-v1=', '#other=YWJj', '#flame-core-v2=YWJj']) {
        const url = path + '?' + query + hash;
        assert.equal(parseDeepLinkUrl(url), null, url);
      }
    }
  }
  assert.equal(parseDeepLinkUrl(entry + '?preset=bois' + fragment + '\n'), null);
});

test('reject foreign schemes, authorities, paths and normalisation tricks', () => {
  for (const entry of [
    'https://app/index.html', 'http://app/index.html', 'file:///index.html',
    'javascript:alert(1)', 'data:text/html,hello', 'other://app/index.html',
    'flame-lab://evil/index.html', 'flame-lab://app.evil/index.html',
    'flame-lab://user@app/index.html', 'flame-lab://user:password@app/index.html',
    'flame-lab://app:443/index.html', 'flame-lab://app./index.html',
    'flame-lab://app/legacy.html', 'flame-lab://app/core.html', 'flame-lab://app/next.html',
    'flame-lab://app/sub/index.html', 'flame-lab://app//index.html',
    'flame-lab://app/./index.html', 'flame-lab://app/sub/../index.html',
    'flame-lab://app/%69ndex.html', 'flame-lab://%61pp/index.html',
    'flame-lab://app/%2e/index.html', 'flame-lab://app\\index.html',
    'flame-lab://app/index.html?x=1', 'flame-lab://app/index.html?',
    'flame-lab://app/?', 'flame-lab://app?x=1', 'flame-lab://app',
  ]) assert.equal(parseDeepLinkUrl(entry + fragment), null, entry);
  for (const value of [
    undefined, null, 7, {}, new URL(base + 'YWJj'), '',
    'flame-lab://app/index.html', 'flame-lab://app/index.html#',
    base, base + 'YWJj=', base + 'ab+c', base + 'ab/c', base + 'abc%2D',
    base + 'abc?x=1', base + 'abc#extra', base.replace('v1=', 'v2=') + 'abc',
    ' ' + base + 'abc', base + 'abc ', base + 'abc\n', base + 'abc\r\n',
    base + 'abc\0', base + 'a\tbc', base + 'a\nbc',
  ]) assert.equal(parseDeepLinkUrl(value), null, String(value));
});

test('incoming and canonical URLs including the query are bounded at 16,384 characters, inclusively', () => {
  assert.equal(MAX_DEEP_LINK_LENGTH, 16_384);
  for (const prefix of [base, entry + '?scene=piece&preset=bois&tier=XL#flame-core-v1=']) {
    const limit = prefix + 'a'.repeat(MAX_DEEP_LINK_LENGTH - prefix.length);
    assert.equal(parseDeepLinkUrl(limit), limit);
    assert.equal(parseDeepLinkUrl(limit + 'a'), null);
    const alias = limit.replace('/index.html', '/');
    assert.equal(parseDeepLinkUrl(alias), limit);
    assert.equal(parseDeepLinkUrl(alias + 'a'), null, 'canonical expansion must also fit');
  }
  assert.equal(parseDeepLinkUrl('a'.repeat(100_000)), null);
});
