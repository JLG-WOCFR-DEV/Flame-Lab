// C172: which fire « Feu de bois » opens on, and how the address and the local mark carry it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { studioSceneUrl, getStudioScene } from '../src/app/scenes/catalogue.ts';
import { openingFire, rememberWelcomeFire, showsLogs, urlWithFire, WELCOME_FIRE_KEY } from '../src/app/welcomeFire.ts';
import { createSceneDocument, createShareUrl } from '../src/core/persistence/index.ts';

const base = 'http://localhost/';
const store = (entries = {}) => {
  const map = new Map(Object.entries(entries));
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: (key) => { map.delete(key); } };
};
const blocked = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('bloqué'); }, removeItem() { throw new Error('bloqué'); } };

test('une ouverture simple montre les bûches, un lien garde son feu', () => {
  const shared = createShareUrl(createSceneDocument('bois', 'M'), base);
  for (const [href, fire] of [
    [base, 'buches'], [`${base}?tier=L`, 'buches'], [`${base}?engine=tsl`, 'buches'], [`${base}?preset=torche`, 'buches'],
    [`${base}?preset=bois`, null], [shared, null], [`${base}?engine=approx`, null], [`${base}?engine=wasm`, null],
    [`${base}?preset=bois&foyer=buches`, 'buches'], [urlWithFire(shared, 'buches'), 'buches'], [`${base}?foyer=inconnu`, 'buches'],
  ]) assert.equal(openingFire(href, store()), fire, href);
});

test('les bûches coupées à la main le restent, sauf lien qui les demande', () => {
  const marks = store();
  rememberWelcomeFire(false, marks);
  assert.deepEqual([...marks.map], [[WELCOME_FIRE_KEY, 'off']]);
  assert.equal(openingFire(base, marks), null);
  assert.equal(openingFire(`${base}?foyer=buches`, marks), 'buches');
  rememberWelcomeFire(true, marks);
  assert.equal(marks.map.size, 0);
  assert.equal(openingFire(base, marks), 'buches');
  assert.equal(openingFire(base, store({ [WELCOME_FIRE_KEY]: 'abîmé' })), 'buches');
});

test('sans stockage local, l’accueil fonctionne', () => {
  assert.equal(openingFire(base, blocked), 'buches');
  assert.doesNotThrow(() => { rememberWelcomeFire(false, blocked); rememberWelcomeFire(true, blocked); });
});

test('l’adresse nomme le feu affiché et garde le reste', () => {
  assert.equal(urlWithFire(`${base}?tier=L#scene=x`, null), `${base}?tier=L#scene=x`);
  assert.equal(urlWithFire(`${base}?tier=L#scene=x`, 'buches'), `${base}?tier=L&foyer=buches#scene=x`);
  assert.equal(urlWithFire(`${base}?foyer=buches&tier=L#scene=x`, null), `${base}?tier=L#scene=x`);
  assert.equal(urlWithFire(`${base}?foyer=buches`, 'buches'), `${base}?foyer=buches`);
  const share = new URL(createShareUrl(createSceneDocument('bois', 'M'), urlWithFire(base, 'buches')));
  assert.equal(share.searchParams.get('foyer'), 'buches');
  assert.ok(share.hash);
  const piece = getStudioScene('piece');
  assert.equal(new URL(urlWithFire(studioSceneUrl(`${base}?foyer=buches`, piece, 'bois', 'M'), null)).searchParams.has('foyer'), false);
});

test('l’image d’attente suit ce que le moteur saura montrer', () => {
  const bois = createSceneDocument('bois', 'M');
  assert.equal(showsLogs(bois, 'buches'), true);
  assert.equal(showsLogs(bois, null), false);
  assert.equal(showsLogs(createSceneDocument('torche', 'M'), 'buches'), false);
  assert.equal(showsLogs({ ...bois, paddleEquipped: true }, 'buches'), false);
  assert.equal(showsLogs({ ...bois, obstacles: { 'solide-0': [0, 0, 0] } }, 'buches'), false);
  assert.equal(showsLogs({ ...bois, emitters: {} }, 'buches'), false);
});
