import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_BLUEPRINTS,
  buildDiscoveredDevices,
  createPoller,
  findBlueprintByDevice,
} from '../src/devices/index.js';
import { ejp } from '../src/devices/ejp.js';
import { pp } from '../src/devices/pp.js';
import { tempo } from '../src/devices/tempo.js';
import { normalizeConfig } from '../src/config.js';
import { lireFichier, oublierLectures } from '../src/api.js';

const tout = normalizeConfig({ suivre_ejp: true, suivre_pp: true, suivre_tempo: true });
const AVANT = new Date('2026-11-18T14:00:00+01:00');
const APRES = new Date('2026-11-19T12:30:00+01:00');
const PERIME = '2026-11-19T12:00:00+01:00';

const EJP = {
  api: 'v1',
  perime_apres: PERIME,
  aujourdhui: { date: '2026-11-18', code: 'normal', libelle: 'Jour normal' },
  demain: { date: '2026-11-19', code: 'ejp', libelle: 'Jour EJP' },
  saison: { restants: 19 },
};
const PP = {
  api: 'v1',
  perime_apres: PERIME,
  aujourdhui: { date: '2026-11-18', code: 'non-pp', libelle: 'Pas de jour PP' },
  demain: { date: '2026-11-19', code: 'attente', libelle: 'Pas encore publié' },
  saison: { restants: 22 },
};
const TEMPO = {
  api: 'v1',
  perime_apres: PERIME,
  aujourdhui: { date: '2026-11-18', code: 'blanc', libelle: 'Blanc' },
  demain: { date: '2026-11-19', code: 'rouge', libelle: 'Rouge' },
  saison: {
    compteurs: { bleu: { restants: 220 }, blanc: { restants: 38 }, rouge: { restants: 19 } },
  },
};

// Valeurs publiées, par clé de capteur.
function parCle(gladys, bp, etats) {
  const prefixe = `${gladys.externalIds(bp.key, 'jourtempo').device}:`;
  return Object.fromEntries(
    etats.map((e) => [e.device_feature_external_id.slice(prefixe.length), e.text ?? e.state]),
  );
}

beforeEach(() => oublierLectures());

test('Gladys accepte les trois appareils et toutes leurs colonnes', async () => {
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(gladys, tout);
  await gladys.publishDiscoveredDevices(devices);
  assert.equal(gladys.fake.discoveredDevices.length, 3);
  for (const device of devices) {
    assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
    for (const f of device.features) {
      const ou = `${device.name} / ${f.name}`;
      assert.ok(f.name, `${ou}: name`);
      assert.ok(
        Number.isFinite(f.min) && Number.isFinite(f.max) && f.min <= f.max,
        `${ou}: min/max`,
      );
      assert.equal(f.read_only, true, `${ou}: read_only`);
      assert.equal(f.has_feedback, false, `${ou}: has_feedback`);
    }
  }
});

test('seuls les appareils cochés sont proposés (EJP et PP par défaut)', () => {
  const gladys = createFakeGladys();
  const noms = buildDiscoveredDevices(gladys, normalizeConfig()).map((d) => d.name);
  assert.deepEqual(noms, ['Jour Tempo · EJP', 'Jour Tempo · Jours PP']);
});

test('chaque appareil se retrouve par son identifiant', () => {
  const gladys = createFakeGladys();
  for (const bp of DEVICE_BLUEPRINTS) {
    assert.equal(findBlueprintByDevice(gladys, { external_id: bp.deviceExternalId(gladys) }), bp);
  }
});

test('EJP : valeurs justes', () => {
  const gladys = createFakeGladys();
  assert.deepEqual(parCle(gladys, ejp, ejp.etats(gladys, EJP, AVANT)), {
    aujourdhui: 0,
    demain: 1,
    etat_aujourdhui: 'Jour normal',
    etat_demain: 'Jour EJP',
    restants: 19,
  });
});

test('PP : demain pas encore publié', () => {
  const gladys = createFakeGladys();
  const v = parCle(gladys, pp, pp.etats(gladys, PP, AVANT));
  assert.equal(v.demain, 0);
  assert.equal(v.etat_demain, 'Pas encore publié');
  assert.equal(v.restants, 22);
});

test('Tempo : alertes et compteurs', () => {
  const gladys = createFakeGladys();
  assert.deepEqual(parCle(gladys, tempo, tempo.etats(gladys, TEMPO, AVANT)), {
    aujourdhui_rouge: 0,
    demain_rouge: 1,
    demain_blanc: 0,
    couleur_aujourdhui: 'Blanc',
    couleur_demain: 'Rouge',
    restants_bleu: 220,
    restants_blanc: 38,
    restants_rouge: 19,
  });
});

test('Tempo : le jour change à 6 h, pas à minuit', () => {
  const gladys = createFakeGladys();
  // Réponse réelle de l'API dans la nuit du 6 au 7 décembre 2026.
  const nuit = {
    ...TEMPO,
    perime_apres: '2026-12-08T12:00:00+01:00',
    aujourdhui: { date: '2026-12-07', code: 'rouge', libelle: 'Rouge' },
    demain: { date: '2026-12-08', code: 'inconnu', libelle: 'Pas encore annoncée' },
    legende: { bleu: 'Bleu', blanc: 'Blanc', rouge: 'Rouge', inconnu: 'Pas encore annoncée' },
    calendrier: { '2026-12-06': 'bleu', '2026-12-07': 'rouge' },
  };
  const a = (heure) =>
    parCle(gladys, tempo, tempo.etats(gladys, nuit, new Date(`2026-12-07T${heure}:00+01:00`)));
  for (const heure of ['00:08', '03:00', '05:59']) {
    const v = a(heure);
    assert.equal(v.couleur_aujourdhui, 'Bleu', heure);
    assert.equal(v.aujourdhui_rouge, 0, heure);
    assert.equal(v.couleur_demain, 'Rouge', heure);
    assert.equal(v.demain_rouge, 1, heure);
  }
  const matin = a('06:00');
  assert.equal(matin.couleur_aujourdhui, 'Rouge');
  assert.equal(matin.aujourdhui_rouge, 1);
  assert.equal(matin.demain_rouge, 0);
  assert.equal(matin.couleur_demain, 'Pas encore annoncée');
});

test('EJP : la pointe finit à 1 h', () => {
  const gladys = createFakeGladys();
  const nuit = {
    ...EJP,
    perime_apres: '2026-12-10T12:00:00+01:00',
    aujourdhui: { date: '2026-12-09', code: 'normal', libelle: 'Jour normal' },
    demain: { date: '2026-12-10', code: 'non-verifie', libelle: 'Pas encore publié' },
    jours: { '2026-12-08': { ejp: true }, '2026-12-09': { ejp: false } },
  };
  const a = (heure) =>
    parCle(gladys, ejp, ejp.etats(gladys, nuit, new Date(`2026-12-09T${heure}:00+01:00`)));
  assert.equal(a('00:30').aujourdhui, 1);
  assert.equal(a('00:30').etat_aujourdhui, 'Jour EJP');
  assert.equal(a('00:30').etat_demain, 'Jour normal');
  assert.equal(a('01:00').aujourdhui, 0);
  assert.equal(a('01:00').etat_demain, 'Pas encore publié');
});

test("le jour reste juste les nuits de changement d'heure", () => {
  const gladys = createFakeGladys();
  const donnees = {
    api: 'v1',
    perime_apres: '2099-01-01T00:00:00+01:00',
    aujourdhui: { date: '2027-03-28', code: 'blanc', libelle: 'Blanc' },
    demain: { date: '2027-03-29', code: 'inconnu' },
    legende: { bleu: 'Bleu' },
    calendrier: { '2027-03-27': 'bleu' },
  };
  const a = (iso) => parCle(gladys, tempo, tempo.etats(gladys, donnees, new Date(iso)));
  assert.equal(a('2027-03-28T05:59:00+02:00').couleur_aujourdhui, 'Bleu');
  assert.equal(a('2027-03-28T06:00:00+02:00').couleur_aujourdhui, 'Blanc');
});

test('donnée périmée ou absente : binaires à 0, textes « Inconnu », compteurs non touchés', () => {
  const gladys = createFakeGladys();
  for (const donnees of [EJP, null]) {
    assert.deepEqual(parCle(gladys, ejp, ejp.etats(gladys, donnees, APRES)), {
      aujourdhui: 0,
      demain: 0,
      etat_aujourdhui: 'Inconnu',
      etat_demain: 'Inconnu',
    });
  }
  const t = parCle(gladys, tempo, tempo.etats(gladys, TEMPO, APRES));
  assert.equal(t.demain_rouge, 0);
  assert.equal(t.couleur_demain, 'Inconnu');
});

// Gladys interroge chaque minute ; le réseau n'est lu qu'environ toutes les 15 minutes,
// mais le jour facturé doit changer dans la minute qui suit 6 h et 1 h, sans attendre la
// lecture suivante (audit du 17/12/2026 : jusqu'à 14 minutes de retard en 1.0.3).
// L'horloge est simulée (Date.now() et new Date() avancent ensemble) ; `etat` garde la
// dernière valeur publiée de chaque capteur, que le SDK filtre ou non les doublons.
async function rejouer(t, bp, fichier, instants) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(instants[0]) });
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, tout));
  const lectures = [];
  const fetch = async () => {
    lectures.push(new Date(Date.now()).toISOString());
    return { ok: true, json: async () => fichier };
  };
  const poll = createPoller();
  const device = { external_id: bp.deviceExternalId(gladys) };
  const etat = {};
  const vus = {};
  for (const iso of instants) {
    t.mock.timers.setTime(Date.parse(iso));
    gladys.fake.states.length = 0;
    await poll(gladys, device, tout, { fetch });
    Object.assign(etat, parCle(gladys, bp, gladys.fake.states));
    vus[iso] = { ...etat };
  }
  return { vus, lectures };
}

test('Tempo : bascule à 6 h entre deux lectures du réseau', async (t) => {
  const nuit = {
    ...TEMPO,
    perime_apres: '2026-12-08T12:00:00+01:00',
    aujourdhui: { date: '2026-12-07', code: 'rouge', libelle: 'Rouge' },
    demain: { date: '2026-12-08', code: 'inconnu', libelle: 'Pas encore annoncée' },
    legende: { bleu: 'Bleu', blanc: 'Blanc', rouge: 'Rouge', inconnu: 'Pas encore annoncée' },
    calendrier: { '2026-12-06': 'bleu', '2026-12-07': 'rouge' },
  };
  const h = (x) => `2026-12-07T${x}:00+01:00`;
  const { vus, lectures } = await rejouer(t, tempo, nuit, [
    h('05:52'),
    h('05:59'),
    h('06:00'),
    h('06:01'),
  ]);
  assert.equal(vus[h('05:52')].couleur_aujourdhui, 'Bleu');
  assert.equal(vus[h('05:59')].couleur_aujourdhui, 'Bleu');
  assert.equal(vus[h('05:59')].demain_rouge, 1);
  assert.equal(vus[h('06:00')].couleur_aujourdhui, 'Rouge', 'rouge publié à 6 h 00');
  assert.equal(vus[h('06:00')].aujourdhui_rouge, 1);
  assert.equal(vus[h('06:01')].couleur_aujourdhui, 'Rouge');
  assert.deepEqual(
    lectures,
    ['2026-12-07T04:52:00.000Z'],
    'une seule lecture du réseau en neuf minutes',
  );
});

test('EJP : la pointe s’arrête à 1 h entre deux lectures du réseau', async (t) => {
  const nuit = {
    ...EJP,
    perime_apres: '2026-12-10T12:00:00+01:00',
    aujourdhui: { date: '2026-12-09', code: 'normal', libelle: 'Jour normal' },
    demain: { date: '2026-12-10', code: 'non-verifie', libelle: 'Pas encore publié' },
    jours: { '2026-12-08': { ejp: true }, '2026-12-09': { ejp: false } },
  };
  const h = (x) => `2026-12-09T${x}:00+01:00`;
  const { vus, lectures } = await rejouer(t, ejp, nuit, [h('00:50'), h('00:59'), h('01:00')]);
  assert.equal(vus[h('00:50')].aujourdhui, 1);
  assert.equal(vus[h('00:59')].aujourdhui, 1, 'encore la pointe du 8 à 0 h 59');
  assert.equal(vus[h('01:00')].aujourdhui, 0, 'jour normal publié à 1 h 00');
  assert.equal(lectures.length, 1);
});

test('donnée périmée : « Inconnu » dès l’échéance (midi exact encore valable)', async (t) => {
  const h = (x) => `2026-11-19T${x}+01:00`;
  const { vus } = await rejouer(t, ejp, EJP, [h('11:55:00'), h('12:00:00'), h('12:00:00.001')]);
  assert.equal(vus[h('11:55:00')].etat_aujourdhui, 'Jour EJP');
  assert.equal(vus[h('12:00:00')].aujourdhui, 1, 'midi exact : encore valable');
  assert.equal(vus[h('12:00:00.001')].aujourdhui, 0);
  assert.equal(vus[h('12:00:00.001')].etat_aujourdhui, 'Inconnu');
});

test('panne : une nouvelle tentative à 0, 15 et 30 minutes, pas à chaque minute', async (t) => {
  const debut = Date.parse('2026-12-09T10:00:00+01:00');
  t.mock.timers.enable({ apis: ['Date'], now: debut });
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, tout));
  const tentatives = [];
  const fetch = async () => {
    tentatives.push((Date.now() - debut) / 60000);
    throw new Error('réseau coupé');
  };
  const poll = createPoller();
  const device = { external_id: ejp.deviceExternalId(gladys) };
  for (let minute = 0; minute <= 30; minute += 1) {
    t.mock.timers.setTime(debut + minute * 60000);
    await poll(gladys, device, tout, { fetch });
  }
  assert.deepEqual(tentatives, [0, 15, 30]);
});

test('une interrogation pendant une lecture en cours attend sa réponse (démarrage)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T10:00:00+01:00') });
  const jourEjp = {
    ...EJP,
    perime_apres: '2026-12-09T12:00:00+01:00',
    aujourdhui: { date: '2026-12-08', code: 'ejp', libelle: 'Jour EJP' },
    demain: { date: '2026-12-09', code: 'normal', libelle: 'Jour normal' },
  };
  let repondre;
  let lectures = 0;
  const fetch = () => {
    lectures += 1;
    return new Promise((r) => {
      repondre = () => r({ ok: true, json: async () => jourEjp });
    });
  };
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, tout));
  const demarrage = lireFichier('ejp', { fetch }); // comme l'événement `connected`
  const interrogation = createPoller()(
    gladys,
    { external_id: ejp.deviceExternalId(gladys) },
    tout,
    { fetch },
  );
  repondre();
  assert.equal((await demarrage).aujourdhui.code, 'ejp');
  await interrogation;
  const v = parCle(gladys, ejp, gladys.fake.states);
  assert.equal(v.etat_aujourdhui, 'Jour EJP', 'pas de faux « Inconnu » au démarrage');
  assert.equal(lectures, 1, 'une seule requête');
});

test('une lecture toutes les 15 minutes, avec le User-Agent attendu', async () => {
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, tout));
  const appels = [];
  const fetch = async (url, init) => {
    appels.push({ url, ua: init.headers['User-Agent'] });
    return { ok: true, json: async () => EJP };
  };
  const poll = createPoller();
  const device = { external_id: ejp.deviceExternalId(gladys) };
  assert.equal(await poll(gladys, device, tout, { fetch }), true);
  assert.equal(await poll(gladys, device, tout, { fetch }), true, 'recalcul à chaque minute');
  assert.equal(appels.length, 1, 'mais le réseau n’est relu qu’au bout de 15 minutes');
  assert.equal(appels[0].url, 'https://jourtempo.fr/api/v1/ejp.json');
  assert.match(appels[0].ua, /^gladys-jourtempo\//);
});
