import { HttpsError } from "firebase-functions/v2/https";

import {
  normalizeClientSearchText,
  normalizeClientSearchPhone,
  getClientSearchTokens,
  MIN_CLIENT_SEARCH_LENGTH,
  MAX_CLIENT_SEARCH_LENGTH,
  DEFAULT_CLIENT_SEARCH_PAGE_SIZE,
  MAX_CLIENT_SEARCH_PAGE_SIZE,
} from "./clientSearchNormalization";

// ==================================================
// CONSTANTES
// ==================================================

// Admite identificadores Firestore de hasta 1500 bytes,
// incluyendo escapado JSON y doble codificacion Base64URL.
export const MAX_CLIENT_SEARCH_CURSOR_LENGTH = 16384;

export const MAX_CLIENT_SEARCH_TOKENS = 20;

// ==================================================
// TIPOS
// ==================================================

export type ClientSearchType =
  | "name"
  | "phone";

export interface ClientSearchInput {

  query: string;

  pageSize: number;

  cursor: string | null;
}

export interface ClientSearchPlan {

  type: ClientSearchType;

  normalizedQuery: string;

  tokens: string[];

  anchor: string;

  fieldPath:
    | "search.prefixes"
    | "search.phonePrefixes";
}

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

function characterLength(
  value: string
): number {

  return Array.from(value).length;
}

function invalidArgument(
  message: string
): never {

  throw new HttpsError(
    "invalid-argument",
    message
  );
}

// ==================================================
// VALIDAR ENTRADA
// ==================================================

export function validateClientSearchInput(
  value: unknown
): ClientSearchInput {

  if (!isRecord(value)) {

    invalidArgument(
      "La búsqueda no es válida."
    );
  }

  const allowedFields = new Set([
    "query",
    "pageSize",
    "cursor",
  ]);

  for (const key of Object.keys(value)) {

    if (!allowedFields.has(key)) {

      invalidArgument(
        "La búsqueda contiene campos no permitidos."
      );
    }
  }

  if (typeof value.query !== "string") {

    invalidArgument(
      "Debes introducir un texto de búsqueda."
    );
  }

  // Limitar también la entrada original,
  // antes de realizar la normalización.

  if (
    characterLength(value.query) >
    MAX_CLIENT_SEARCH_LENGTH
  ) {

    invalidArgument(
      "El texto de búsqueda es demasiado largo."
    );
  }

  const query = value.query.trim();

  if (
    characterLength(query) <
    MIN_CLIENT_SEARCH_LENGTH
  ) {

    invalidArgument(
      "Introduce al menos dos caracteres."
    );
  }

  const pageSize =
    value.pageSize === undefined

      ? DEFAULT_CLIENT_SEARCH_PAGE_SIZE

      : value.pageSize;

  if (
    typeof pageSize !== "number" ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_CLIENT_SEARCH_PAGE_SIZE
  ) {

    invalidArgument(
      "El tamaño de página no es válido."
    );
  }

  let cursor: string | null = null;

  if (
    value.cursor !== undefined &&
    value.cursor !== null
  ) {

    if (
      typeof value.cursor !== "string" ||
      value.cursor.length === 0 ||
      value.cursor.length >
        MAX_CLIENT_SEARCH_CURSOR_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(value.cursor)
    ) {

      invalidArgument(
        "El cursor de búsqueda no es válido."
      );
    }

    cursor = value.cursor;
  }

  // Validar también que la búsqueda pueda
  // convertirse en una consulta real.

  buildClientSearchPlan(query);

  return {
    query,
    pageSize,
    cursor,
  };
}

// ==================================================
// IDENTIFICAR BUSQUEDA TELEFONICA
// ==================================================

function isPhoneSearch(
  query: string
): boolean {

  return (
    /^[+0-9\s()-]+$/.test(query) &&
    /[0-9]/.test(query)
  );
}

// ==================================================
// GENERAR PLAN DE BUSQUEDA
// ==================================================

export function buildClientSearchPlan(
  query: string
): ClientSearchPlan {

  if (
    typeof query !== "string" ||
    characterLength(query) >
      MAX_CLIENT_SEARCH_LENGTH
  ) {

    invalidArgument(
      "El texto de búsqueda no es válido."
    );
  }

  const trimmedQuery = query.trim();

  // ------------------------------------------------
  // BUSQUEDA TELEFONICA
  // ------------------------------------------------

  if (isPhoneSearch(trimmedQuery)) {

    const phone =
      normalizeClientSearchPhone(
        trimmedQuery
      );

    if (
      phone.length <
        MIN_CLIENT_SEARCH_LENGTH ||
      phone.length >
        MAX_CLIENT_SEARCH_LENGTH
    ) {

      invalidArgument(
        "Introduce al menos dos dígitos."
      );
    }

    return {

      type: "phone",

      normalizedQuery: phone,

      tokens: [phone],

      anchor: phone,

      fieldPath: "search.phonePrefixes",
    };
  }

  // ------------------------------------------------
  // BUSQUEDA POR NOMBRE Y APELLIDOS
  // ------------------------------------------------

  const normalizedQuery =
    normalizeClientSearchText(
      trimmedQuery
    );

  if (
    characterLength(normalizedQuery) <
      MIN_CLIENT_SEARCH_LENGTH ||
    characterLength(normalizedQuery) >
      MAX_CLIENT_SEARCH_LENGTH
  ) {

    invalidArgument(
      "Introduce al menos dos caracteres válidos."
    );
  }

  const tokens =
    getClientSearchTokens(
      normalizedQuery
    );

  if (
    tokens.length === 0 ||
    tokens.length > MAX_CLIENT_SEARCH_TOKENS
  ) {

    invalidArgument(
      "El número de términos de búsqueda no es válido."
    );
  }

  // Los términos de un carácter se conservan
  // para la comprobación posterior.
  //
  // Firestore solo recibe un prefijo de
  // al menos dos caracteres.

  const eligibleTokens = tokens.filter(
    token =>
      characterLength(token) >=
        MIN_CLIENT_SEARCH_LENGTH
  );

  if (eligibleTokens.length === 0) {

    invalidArgument(
      "Introduce al menos un término de dos caracteres."
    );
  }

  // Seleccionar el término más largo como
  // filtro inicial.
  //
  // En caso de empate, conservar el primero.

  const anchor = eligibleTokens.reduce(
    (longest, current) =>

      characterLength(current) >
        characterLength(longest)

        ? current

        : longest
  );

  return {

    type: "name",

    normalizedQuery,

    tokens,

    anchor,

    fieldPath: "search.prefixes",
  };
}
