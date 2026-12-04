import {
  isDeepStrictEqual,
} from "node:util";

import {
  buildClientSearchIndexData,
  type ClientSearchIndexData,
} from "./clientSearchData";

import {
  normalizeClientSearchText,
  CLIENT_SEARCH_VERSION,
} from "./clientSearchNormalization";

// ==================================================
// TIPOS
// ==================================================

export type ClientSearchMigrationReason =
  | "missing"
  | "outdated"
  | "inconsistent";

export type ClientSearchMigrationDecision =
  | {
      action: "skip";
      reason: "up-to-date";
    }
  | {
      action: "skip";
      reason: "invalid-client";
    }
  | {
      action: "skip";
      reason: "future-version";
    }
  | {
      action: "update";
      reason: ClientSearchMigrationReason;
      search: ClientSearchIndexData;
    };

// ==================================================
// UTILIDADES
// ==================================================

function isRecord(
  value: unknown
): value is Record<string, unknown> {

  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function readOptionalString(
  value: unknown
): string | null {

  if (
    value === undefined ||
    value === null
  ) {
    return "";
  }

  return typeof value === "string"
    ? value
    : null;
}

// ==================================================
// ANALIZAR DOCUMENTO DE PACIENTE
// ==================================================

/**
 * Determina si un paciente necesita actualizar
 * sus campos derivados de busqueda.
 *
 * No modifica el documento original.
 * No realiza operaciones contra Firestore.
 */

export function evaluateClientSearchMigration(
  value: unknown
): ClientSearchMigrationDecision {

  if (!isRecord(value)) {
    return {
      action: "skip",
      reason: "invalid-client",
    };
  }

  const name = value.name;

  const surname =
    readOptionalString(value.surname);

  const phone =
    readOptionalString(value.phone);

  // Evitar indexar documentos invalidos
  // o con campos de tamaño inesperado.

  if (
    typeof name !== "string" ||
    !normalizeClientSearchText(name) ||
    name.length > 100 ||
    surname === null ||
    surname.length > 150 ||
    phone === null ||
    phone.length > 30
  ) {
    return {
      action: "skip",
      reason: "invalid-client",
    };
  }

  const existingSearch = value.search;

  // No sobrescribir versiones posteriores
  // creadas por una futura version del backend.

  if (
    isRecord(existingSearch) &&
    typeof existingSearch.version === "number" &&
    existingSearch.version > CLIENT_SEARCH_VERSION
  ) {
    return {
      action: "skip",
      reason: "future-version",
    };
  }

  const expectedSearch =
    buildClientSearchIndexData({
      name,
      surname,
      phone,
    });

  // Paciente que todavia no dispone de indice.

  if (
    existingSearch === undefined ||
    existingSearch === null
  ) {
    return {
      action: "update",
      reason: "missing",
      search: expectedSearch,
    };
  }

  // Indice creado con una version anterior.

  if (
    isRecord(existingSearch) &&
    typeof existingSearch.version === "number" &&
    existingSearch.version < CLIENT_SEARCH_VERSION
  ) {
    return {
      action: "update",
      reason: "outdated",
      search: expectedSearch,
    };
  }

  // El indice coincide exactamente con los
  // datos personales actuales del paciente.

  if (
    isDeepStrictEqual(
      existingSearch,
      expectedSearch
    )
  ) {
    return {
      action: "skip",
      reason: "up-to-date",
    };
  }

  // Indice incompleto, incorrecto o desactualizado.

  return {
    action: "update",
    reason: "inconsistent",
    search: expectedSearch,
  };
}
