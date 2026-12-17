// -----------------------------------------------------------------------------
// Lecture de l'API gratuite de jourtempo.fr (sans clé ni compte).
//
// Trois fichiers JSON : tempo.json, ejp.json et pp.json. Chacun porte une date
// `perime_apres` : passé cette date, la donnée n'est plus vraie et l'intégration
// affiche « inconnu » au lieu d'une ancienne valeur. En cas de panne, la
// dernière réponse valide est gardée en mémoire, puis périme d'elle-même.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { INTERVALLE_LECTURE } from './config.js';

const logger = createLogger({ name: 'jourtempo-api' });

export const API_URL = 'https://jourtempo.fr/api/v1/';
export const FICHIERS = ['tempo', 'ejp', 'pp'];

// Sans User-Agent explicite, le pare-feu du site refuse les clients génériques.
const USER_AGENT = 'gladys-jourtempo/1.0';
const DELAI_MS = 20000;
// Le réseau est lu environ toutes les 15 minutes par fichier, réussite ou panne.
// Gladys interroge chaque minute (à quelques millisecondes près) : la lecture due
// dans la demi-minute est faite tout de suite (au moins 14 min 30 s entre deux lectures). Entre deux lectures, les états sont
// recalculés depuis la mémoire, pour changer de jour dans la minute qui suit 6 h et 1 h.
export const INTERVALLE_RESEAU_MS = INTERVALLE_LECTURE * 1000;
const TOLERANCE_MS = 30000;

const derniers = new Map(); // fichier -> { donnees, essai_le }

function estValide(donnees) {
  return (
    donnees !== null &&
    typeof donnees === 'object' &&
    donnees.api === 'v1' &&
    typeof donnees.aujourdhui === 'object' &&
    typeof donnees.demain === 'object'
  );
}

/**
 * Vrai si le fichier manque ou si sa date `perime_apres` est dépassée.
 * @param {object | null | undefined} donnees
 * @param {Date} [maintenant]
 */
export function estPerime(donnees, maintenant = new Date()) {
  if (!donnees?.perime_apres) {
    return true;
  }
  const limite = new Date(donnees.perime_apres);
  return Number.isNaN(limite.getTime()) || maintenant > limite;
}

// Heure (Paris) où commence le jour de la facture : Tempo va de 6 h à 6 h, la
// pointe d'un jour EJP de 7 h à 1 h. L'API, elle, change de date à minuit. Les
// signaux PP ne portent que sur des heures de journée : rien à recaler.
const DEBUT_JOUR = { tempo: 6, ejp: 1 };

function dateFacture(debut, decalage, maintenant) {
  const paris = maintenant.toLocaleString('sv-SE', { timeZone: 'Europe/Paris' });
  const d = new Date(`${paris.replace(' ', 'T')}Z`);
  d.setUTCHours(d.getUTCHours() - debut + 24 * decalage);
  return d.toISOString().slice(0, 10);
}

function jourDe(fichier, donnees, date) {
  const bloc = [donnees.aujourdhui, donnees.demain].find((b) => b?.date === date);
  if (bloc) {
    return bloc;
  }
  if (fichier === 'tempo') {
    const code = donnees.calendrier?.[date] ?? 'inconnu';
    return { date, code, libelle: donnees.legende?.[code] };
  }
  const ejp = donnees.jours?.[date]?.ejp;
  if (typeof ejp !== 'boolean') {
    return { date, code: 'inconnu' };
  }
  return { date, code: ejp ? 'ejp' : 'normal', libelle: ejp ? 'Jour EJP' : 'Jour normal' };
}

/**
 * Remet « aujourd'hui » et « demain » sur le jour de la facture.
 * @param {'tempo' | 'ejp' | 'pp'} fichier
 * @param {object} donnees
 * @param {Date} [maintenant]
 */
export function recaler(fichier, donnees, maintenant = new Date()) {
  const debut = DEBUT_JOUR[fichier];
  if (debut === undefined || !donnees?.aujourdhui?.date) {
    return donnees;
  }
  return {
    ...donnees,
    aujourdhui: jourDe(fichier, donnees, dateFacture(debut, 0, maintenant)),
    demain: jourDe(fichier, donnees, dateFacture(debut, 1, maintenant)),
  };
}

/**
 * Lit un fichier de l'API. Renvoie la dernière réponse valide (éventuellement
 * gardée en mémoire après une panne), ou null si aucune n'a jamais été lue.
 * Une seule lecture à la fois par fichier : un appel qui arrive pendant une
 * lecture en cours attend son résultat (au démarrage, `connected` et la première
 * interrogation de Gladys partagent la même requête).
 * @param {'tempo' | 'ejp' | 'pp'} fichier
 * @param {{ fetch?: typeof fetch, maintenant?: number }} [options]
 */
export async function lireFichier(fichier, { fetch: lire = fetch, maintenant = Date.now() } = {}) {
  const enMemoire = derniers.get(fichier);
  if (enMemoire?.enCours) {
    return enMemoire.enCours;
  }
  const ecart = enMemoire ? maintenant - enMemoire.essai_le : Infinity;
  // Une horloge remise en arrière (ecart négatif) ne doit pas bloquer les lectures.
  if (ecart >= 0 && ecart < INTERVALLE_RESEAU_MS - TOLERANCE_MS) {
    return enMemoire.donnees;
  }
  const entree = { donnees: enMemoire?.donnees ?? null, essai_le: maintenant, enCours: null };
  derniers.set(fichier, entree);
  entree.enCours = (async () => {
    try {
      const reponse = await lire(`${API_URL}${fichier}.json`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(DELAI_MS),
      });
      if (!reponse.ok) {
        throw new Error(`HTTP ${reponse.status}`);
      }
      const donnees = await reponse.json();
      if (!estValide(donnees)) {
        throw new Error('réponse inattendue');
      }
      entree.donnees = donnees;
    } catch (err) {
      logger.warn(`Lecture de ${fichier}.json impossible : ${err.message}`);
    }
    return entree.donnees;
  })().finally(() => {
    // Nettoyage sur la promesse elle-même : même une erreur levée de façon synchrone
    // par `lire` ne doit pas laisser une lecture « en cours » pour toujours.
    entree.enCours = null;
  });
  return entree.enCours;
}

/** Vide la mémoire (tests). */
export function oublierLectures() {
  derniers.clear();
}
