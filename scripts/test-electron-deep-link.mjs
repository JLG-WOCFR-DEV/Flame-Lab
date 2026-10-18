#!/usr/bin/env node
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEEP_LINK_LENGTH, parseDeepLinkUrl } from '../electron/deepLink.mjs';

const base = 'flame-lab://app/index.html#flame-core-v1=';

test('desktop links accept only the studio entry and preserve the opaque base64url fragment', () => {
  for (const payload of ['eyJ2ZXJzaW9uIjoxfQ', 'YWJj-_', 'a']) {
    assert.equal(parseDeepLinkUrl(base + payload), base + payload);
    assert.equal(parseDeepLinkUrl('flame-lab://app/#flame-core-v1=' + payload), base + payload);
  }
  // Invalid JSON/base64 length is deliberately left to the studio's C6 admission.
});

test('reject foreign schemes, authorities, paths, query strings and normalisation tricks', () => {
  const fragment = '#flame-core-v1=YWJj';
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

test('the entire incoming URL is bounded at 16,384 characters, inclusively', () => {
  assert.equal(MAX_DEEP_LINK_LENGTH, 16_384);
  const limit = base + 'a'.repeat(MAX_DEEP_LINK_LENGTH - base.length);
  assert.equal(parseDeepLinkUrl(limit), limit);
  assert.equal(parseDeepLinkUrl(limit + 'a'), null);
  assert.equal(parseDeepLinkUrl('a'.repeat(100_000)), null);
});
