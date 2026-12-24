// C204: the décor, weather and looks chosen by hand travel with a shared link; the recipe decides the rest.
import assert from 'node:assert/strict';
import test from 'node:test';
import { namesAmbience, readAmbience, urlWithAmbience } from '../src/app/ambienceLink.ts';
import { urlWithFire } from '../src/app/welcomeFire.ts';
import { AMBIENCES, WEATHERS } from '../src/core/render/ambience.ts';
import { createSceneDocument, createShareUrl, readSceneFromUrl } from '../src/core/persistence/index.ts';

const base = 'http://localhost/';
const none = { decor: null, weather: 'aucune', cinema: false, smoke: null, sheets: null };

test('sans choix à la main, l’adresse ne dit rien et la recette décide', () => {
  assert.deepEqual(readAmbience(''), none);
  assert.equal(urlWithAmbience(base, none), base);
  assert.equal(namesAmbience(base), false);
  assert.equal(namesAmbience(`${base}?foyer=buches&tier=L`), false);
});

test('chaque choix fait l’aller-retour', () => {
  for (const decor of [null, ...AMBIENCES.map(({ id }) => id)]) for (const { id: weather } of WEATHERS)
    for (const cinema of [false, true]) for (const smoke of [null, false, true]) for (const sheets of [null, false, true]) {
      const choices = { decor, weather, cinema, smoke, sheets }, link = urlWithAmbience(`${base}?tier=M`, choices);
      assert.deepEqual(readAmbience(new URL(link).search), choices);
      assert.equal(new URL(link).searchParams.get('tier'), 'M');
      assert.equal(urlWithAmbience(link, choices), link);
      assert.equal(urlWithAmbience(link, none), `${base}?tier=M`);
    }
});

test('une valeur inconnue ne casse pas le lien', () => {
  assert.deepEqual(readAmbience('?decor=plage&meteo=grele&cinema=oui&fumee=1&nappes='), none);
});

test('le lien partagé garde la scène, le feu et l’ambiance de l’écran, pas celle de l’adresse', () => {
  const document = createSceneDocument('bois', 'M');
  const link = urlWithAmbience(createShareUrl(document, urlWithFire(`${base}?decor=forge&nappes=on&fumee=off`, 'buches')),
    { ...none, decor: 'lune', weather: 'neige', sheets: false });
  assert.deepEqual([...new URL(link).searchParams].sort(), [['decor', 'lune'], ['foyer', 'buches'], ['meteo', 'neige'], ['nappes', 'off']]);
  assert.deepEqual(readSceneFromUrl(link), document);
});
