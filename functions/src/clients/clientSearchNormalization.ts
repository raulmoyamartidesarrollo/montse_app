import type { ClientCreationInput } from "./clientTypes";

// ==================================================
// CONFIGURACION DE BUSQUEDA
// ==================================================

export const CLIENT_SEARCH_VERSION = 1;

export const MIN_CLIENT_SEARCH_LENGTH = 2;

export const MAX_CLIENT_SEARCH_LENGTH = 100;

export const DEFAULT_CLIENT_SEARCH_PAGE_SIZE = 20;

export const MAX_CLIENT_SEARCH_PAGE_SIZE = 50;

// ==================================================
// TIPOS
// ==================================================

export interface ClientSearchData {
  version: number;
  fullName: string;
  phone: string;
  tokens: string[];
}

// ==================================================
// NORMALIZACION DE TEXTO
// ==================================================

export function normalizeClientSearchText(
  value: string
): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ==================================================
// NORMALIZACION DE TELEFONO
// ==================================================

export function normalizeClientSearchPhone(
  value: string
): string {
  return value.replace(/[^0-9]/g, "");
}

// ==================================================
// GENERACION DE TOKENS
// ==================================================

export function getClientSearchTokens(
  value: string
): string[] {
  const normalized = normalizeClientSearchText(value);

  if (!normalized) {
    return [];
  }

  return [...new Set(normalized.split(" "))];
}

// ==================================================
// CONSTRUCCION DE DATOS DE BUSQUEDA
// ==================================================

export function buildClientSearchData(
  client: Pick<
    ClientCreationInput,
    "name" | "surname" | "phone"
  >
): ClientSearchData {
  const fullName = normalizeClientSearchText(
    `${client.name} ${client.surname}`
  );

  return {
    version: CLIENT_SEARCH_VERSION,
    fullName,
    phone: normalizeClientSearchPhone(client.phone),
    tokens: getClientSearchTokens(fullName),
  };
}
