#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Sha256, assertSha256Hex, equalSha256Hex, sha256Hex } from '../src/scene/checksum.ts';

const encoder = new TextEncoder();
const vectors = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
];
async function checkVectors() {
  for (const [text, expected] of vectors) {
    const data = encoder.encode(text);
    assert.equal(await sha256Hex(data), expected);
    assert.equal(await sha256Hex(new Blob([data])), expected);
    const streaming = new Sha256();
    for (let index = 0; index < data.length; index += 2) {
      streaming.update(data.subarray(index, index + 2));
    }
    assert.equal(streaming.digestHex(), expected);
    assert.equal(assertSha256Hex(expected), expected);
    assert.equal(equalSha256Hex(expected, expected), true);
  }


  function deterministicBytes(length, seed = 0x1234abcd) {
    const bytes = new Uint8Array(length);
    let state = seed >>> 0;
    for (let index = 0; index < length; index += 1) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      bytes[index] = state >>> 24;
    }
    return bytes;
  }

  for (const size of [0, 1, 2, 3, 7, 31, 55, 56, 57, 63, 64, 65, 127, 128, 129, 1_024, 65_537]) {
    const bytes = deterministicBytes(size, 0x9e3779b9 ^ size);
    const expected = createHash('sha256').update(bytes).digest('hex');
    assert.equal(await sha256Hex(bytes), expected, `one-shot cross-check ${size}`);
    assert.equal(await sha256Hex(new Blob([bytes])), expected, `Blob cross-check ${size}`);
    const streaming = new Sha256();
    let offset = 0;
    let chunkSize = 1;
    while (offset < bytes.length) {
      const end = Math.min(bytes.length, offset + chunkSize);
      streaming.update(bytes.subarray(offset, end));
      offset = end;
      chunkSize = (chunkSize * 7) % 83 + 1;
    }
    assert.equal(streaming.digestHex(), expected, `incremental cross-check ${size}`);
  }
}

await checkVectors();
const toHexDescriptor = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toHex');
const nativeToHex = Uint8Array.prototype.toHex;
let codecCalls = 0;
try {
  // Model supported browsers that do not yet expose the ES2026 codec.
  Object.defineProperty(Uint8Array.prototype, 'toHex', { configurable: true, value: undefined });
  await checkVectors();
  Object.defineProperty(Uint8Array.prototype, 'toHex', {
    configurable: true,
    value() {
      codecCalls += 1;
      assert.equal(this.byteLength, 32);
      // Node 22 lacks toHex; Buffer supplies an independent codec there.
      return nativeToHex ? nativeToHex.call(this) : Buffer.from(this).toString('hex');
    },
  });
  await checkVectors();
  assert.ok(codecCalls > 0, 'native codec path exercised');
  const repeated = new Sha256().update(encoder.encode('abc'));
  assert.equal(repeated.digestHex(), vectors[1][1]);
  repeated.digestBytes().fill(0);
  assert.equal(repeated.digestHex(), vectors[1][1], 'digest output does not mutate hash state');
} finally {
  if (toHexDescriptor) Object.defineProperty(Uint8Array.prototype, 'toHex', toHexDescriptor);
  else delete Uint8Array.prototype.toHex;
}

const finalized = new Sha256().update(encoder.encode('finalized'));
finalized.digestHex();
assert.throws(() => finalized.update(encoder.encode('late')), /déjà finalisé/);

assert.equal(equalSha256Hex(vectors[0][1], vectors[1][1]), false);
assert.throws(() => assertSha256Hex('abc'), /invalide/);
console.log('[checksum:behavior] vecteurs connus, cross-check Node crypto, SHA-256 incrémental, Blob streaming, codec toHex présent/absent et comparaison constante vérifiés.');
