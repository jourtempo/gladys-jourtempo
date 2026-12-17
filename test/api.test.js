import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { estPerime, lireFichier, oublierLectures } from '../src/api.js';

const BON = { api: 'v1', perime_apres: '2026-11-19T12:00:00+01:00', aujourdhui: {}, demain: {} };
const repond =
  (corps, ok = true) =>
  async () => ({ ok, status: ok ? 200 : 503, json: async () => corps });
const panne = async () => {
  throw new Error('réseau coupé');
};

const QUINZE = 15 * 60000;

beforeEach(() => oublierLectures());

test('perime_apres : avant, après, absent', () => {
  assert.equal(estPerime(BON, new Date('2026-11-19T11:59:00+01:00')), false);
  assert.equal(estPerime(BON, new Date('2026-11-19T12:01:00+01:00')), true);
  assert.equal(estPerime({ api: 'v1' }), true);
  assert.equal(estPerime(null), true);
});

test('une panne rend la dernière réponse valide', async () => {
  assert.deepEqual(await lireFichier('ejp', { fetch: repond(BON), maintenant: 0 }), BON);
  assert.deepEqual(await lireFichier('ejp', { fetch: panne, maintenant: QUINZE }), BON);
});

test('sans réponse précédente, une panne rend null', async () => {
  assert.equal(await lireFichier('pp', { fetch: panne, maintenant: 0 }), null);
  assert.equal(await lireFichier('pp', { fetch: repond(BON, false), maintenant: QUINZE }), null);
});

test('une réponse non conforme est rejetée', async () => {
  assert.equal(await lireFichier('tempo', { fetch: repond({ api: 'v2' }), maintenant: 0 }), null);
  assert.equal(await lireFichier('tempo', { fetch: repond('<html>'), maintenant: QUINZE }), null);
});

test('le réseau est relu au bout de 15 minutes, pas avant', async () => {
  let n = 0;
  const compte = async () => {
    n += 1;
    return { ok: true, status: 200, json: async () => BON };
  };
  for (const minute of [0, 1, 14]) {
    await lireFichier('ejp', { fetch: compte, maintenant: minute * 60000 });
  }
  assert.equal(n, 1);
  await lireFichier('ejp', { fetch: compte, maintenant: QUINZE });
  assert.equal(n, 2);
});

test('une horloge remise en arrière ne bloque pas les lectures', async () => {
  let n = 0;
  const compte = async () => {
    n += 1;
    return { ok: true, status: 200, json: async () => BON };
  };
  await lireFichier('ejp', { fetch: compte, maintenant: 10 * 3600000 });
  await lireFichier('ejp', { fetch: compte, maintenant: 9 * 3600000 });
  assert.equal(n, 2);
});

test('une erreur levée de façon synchrone ne bloque pas les lectures suivantes', async () => {
  const synchrone = () => {
    throw new Error('panne');
  };
  assert.equal(await lireFichier('tempo', { fetch: synchrone, maintenant: 0 }), null);
  let n = 0;
  const compte = async () => {
    n += 1;
    return { ok: true, status: 200, json: async () => BON };
  };
  assert.deepEqual(await lireFichier('tempo', { fetch: compte, maintenant: QUINZE }), BON);
  assert.equal(n, 1, 'nouvelle lecture au bout de 15 minutes');
});

test('le seuil des 15 minutes : pas de lecture à 14 min 29,999 s, lecture à 14 min 30 s', async () => {
  let n = 0;
  const compte = async () => {
    n += 1;
    return { ok: true, status: 200, json: async () => BON };
  };
  await lireFichier('ejp', { fetch: compte, maintenant: 0 });
  await lireFichier('ejp', { fetch: compte, maintenant: 870000 - 1 });
  assert.equal(n, 1);
  await lireFichier('ejp', { fetch: compte, maintenant: 870000 });
  assert.equal(n, 2);
});
