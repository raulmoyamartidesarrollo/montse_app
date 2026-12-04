import {
  getClientSearchTokens,
  normalizeClientSearchPhone,
  MIN_CLIENT_SEARCH_LENGTH,
  MAX_CLIENT_SEARCH_LENGTH,
} from "./clientSearchNormalization";

// ==================================================
// CONFIGURACION
// ==================================================

export const MAX_CLIENT_SEARCH_PREFIX_LENGTH =
  MAX_CLIENT_SEARCH_LENGTH;

export const SPANISH_PHONE_COUNTRY_CODE = "34";

export const SPANISH_PHONE_LOCAL_LENGTH = 9;

// ==================================================
// GENERACION DE PREFIJOS
// ==================================================

export function generateSearchPrefixes(
  value: string
): string[] {

  const prefixes: string[] = [];

  const characters = Array.from(value);

  const maximumLength = Math.min(
    characters.length,
    MAX_CLIENT_SEARCH_PREFIX_LENGTH
  );

  for (
    let length = MIN_CLIENT_SEARCH_LENGTH;
    length <= maximumLength;
    length++
  ) {
    prefixes.push(
      characters.slice(0, length).join("")
    );
  }

  return prefixes;
}

// ==================================================
// PREFIJOS DE NOMBRES Y APELLIDOS
// ==================================================

export function buildClientNamePrefixes(
  value: string
): string[] {

  const tokens =
    getClientSearchTokens(value);

  const prefixes = new Set<string>();

  for (const token of tokens) {
    for (
      const prefix of generateSearchPrefixes(token)
    ) {
      prefixes.add(prefix);
    }
  }

  return [...prefixes];
}

// ==================================================
// VARIANTES DE TELEFONO
// ==================================================

export function getClientPhoneVariants(
  value: string
): string[] {

  const phone =
    normalizeClientSearchPhone(value);

  if (!phone) {
    return [];
  }

  const variants = new Set<string>([phone]);

  const internationalPrefix =
    `00${SPANISH_PHONE_COUNTRY_CODE}`;

  const internationalLength =
    internationalPrefix.length +
    SPANISH_PHONE_LOCAL_LENGTH;

  const countryCodeLength =
    SPANISH_PHONE_COUNTRY_CODE.length +
    SPANISH_PHONE_LOCAL_LENGTH;

  // Numero español con prefijo 0034.
  if (
    phone.startsWith(internationalPrefix) &&
    phone.length === internationalLength
  ) {
    variants.add(phone.slice(2));

    variants.add(
      phone.slice(internationalPrefix.length)
    );
  }

  // Numero español con prefijo +34.
  else if (
    phone.startsWith(SPANISH_PHONE_COUNTRY_CODE) &&
    phone.length === countryCodeLength
  ) {
    variants.add(
      phone.slice(
        SPANISH_PHONE_COUNTRY_CODE.length
      )
    );

    variants.add(`00${phone}`);
  }

  // Numero español sin prefijo internacional.
  else if (
    phone.length === SPANISH_PHONE_LOCAL_LENGTH &&
    !value.trim().startsWith("+") &&
    !phone.startsWith("00") &&
    /^[6789]/.test(phone)
  ) {
    variants.add(
      `${SPANISH_PHONE_COUNTRY_CODE}${phone}`
    );

    variants.add(
      `00${SPANISH_PHONE_COUNTRY_CODE}${phone}`
    );
  }

  return [...variants];
}

// ==================================================
// PREFIJOS DE TELEFONO
// ==================================================

export function buildClientPhonePrefixes(
  value: string
): string[] {

  const variants =
    getClientPhoneVariants(value);

  const prefixes = new Set<string>();

  for (const variant of variants) {
    for (
      const prefix of generateSearchPrefixes(variant)
    ) {
      prefixes.add(prefix);
    }
  }

  return [...prefixes];
}
