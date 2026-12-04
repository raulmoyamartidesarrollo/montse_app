import type {
  ClientCreationInput,
} from "./clientTypes";

import {
  buildClientSearchData,
  type ClientSearchData,
} from "./clientSearchNormalization";

import {
  buildClientNamePrefixes,
  buildClientPhonePrefixes,
} from "./clientSearchPrefixes";

// ==================================================
// TIPOS
// ==================================================

export interface ClientSearchIndexData
  extends ClientSearchData {

  prefixes: string[];

  phonePrefixes: string[];
}

// ==================================================
// CONSTRUCCION DEL INDICE DE BUSQUEDA
// ==================================================

/**
 * Construye los datos derivados utilizados
 * exclusivamente para localizar pacientes.
 *
 * No modifica los datos personales originales.
 * No realiza lecturas ni escrituras en Firestore.
 */

export function buildClientSearchIndexData(
  client: Pick<
    ClientCreationInput,
    "name" | "surname" | "phone"
  >
): ClientSearchIndexData {

  const normalized =
    buildClientSearchData(client);

  return {
    ...normalized,

    prefixes: buildClientNamePrefixes(
      normalized.fullName
    ),

    phonePrefixes: buildClientPhonePrefixes(
      client.phone
    ),
  };
}
