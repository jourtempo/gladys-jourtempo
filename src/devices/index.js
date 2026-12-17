// -----------------------------------------------------------------------------
// Registre des appareils : EJP, jours PP et Tempo. Chacun est publié seulement
// si son option est cochée dans la configuration.
// -----------------------------------------------------------------------------

import { ejp } from './ejp.js';
import { pp } from './pp.js';
import { tempo } from './tempo.js';

export const DEVICE_BLUEPRINTS = [ejp, pp, tempo];

/** Appareils activés dans la configuration. */
export function activeBlueprints(config) {
  return DEVICE_BLUEPRINTS.filter((bp) => config[bp.option]);
}

/** Liste des appareils à proposer dans l'écran Découverte de Gladys. */
export function buildDiscoveredDevices(gladys, config) {
  return activeBlueprints(config).map((bp) => bp.buildDevice(gladys, config));
}

/** Appareil propriétaire d'un device Gladys, d'après son external_id. */
export function findBlueprintByDevice(gladys, device) {
  return DEVICE_BLUEPRINTS.find((bp) => bp.deviceExternalId(gladys) === device.external_id);
}

/**
 * Répartiteur de `onPoll`. Gladys interroge chaque appareil chaque minute : les
 * états sont recalculés à chaque fois (le jour facturé change dans la minute qui suit 6 h et 1 h,
 * une donnée périmée passe à « Inconnu » dès son échéance), et seuls les
 * changements sont envoyés. Le réseau, lui, n'est lu que toutes les 15 minutes
 * (voir `lireFichier`). Renvoie true si l'appareil est connu.
 */
export function createPoller() {
  return async function pollDevice(gladys, device, config, options) {
    const blueprint = findBlueprintByDevice(gladys, device);
    if (!blueprint) {
      return false;
    }
    await blueprint.onPoll(gladys, config, options);
    return true;
  };
}
