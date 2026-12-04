import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import {
  HttpsError,
} from "firebase-functions/v2/https";

import type {
  AppointmentManagementRole,
} from "../appointments/appointmentAccess";

import type {
  ClientSearchPlan,
} from "./clientSearchValidation";

import {
  MAX_CLIENT_SEARCH_CURSOR_LENGTH,
} from "./clientSearchValidation";

import {
  CLIENT_SEARCH_VERSION,
} from "./clientSearchNormalization";

// ==================================================
// CONSTANTES
// ==================================================

export const CLIENT_SEARCH_CURSOR_VERSION = 1;

export const CLIENT_SEARCH_CURSOR_TTL_MS =
  30 * 60 * 1000;

export const CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES =
  32;

// ==================================================
// TIPOS
// ==================================================

export interface ClientSearchCursorContext {

  uid: string;

  centerId: string;

  role: AppointmentManagementRole;

  plan: ClientSearchPlan;
}

interface ClientSearchCursorPayload {

  v: number;

  d: string;

  c: string;

  iat: number;

  exp: number;
}

// ==================================================
// ERRORES
// ==================================================

function invalidCursor(): never {

  throw new HttpsError(
    "invalid-argument",
    "El cursor de búsqueda no es válido o ha caducado."
  );
}

function invalidConfiguration(): never {

  throw new HttpsError(
    "internal",
    "La configuración del buscador no es válida."
  );
}

// ==================================================
// VALIDACIONES INTERNAS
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

function validateSecret(
  secret: string
): void {

  if (
    typeof secret !== "string" ||
    Buffer.byteLength(secret, "utf8") <
      CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES
  ) {

    invalidConfiguration();
  }
}

function validateDocumentId(
  value: unknown
): value is string {

  return (

    typeof value === "string" &&

    value.length > 0 &&

    Buffer.byteLength(value, "utf8") <= 1500 &&

    !value.includes("/") &&

    value !== "." &&

    value !== ".." &&

    !/^__.*__$/.test(value)
  );
}

function validateContext(
  context: ClientSearchCursorContext
): void {

  if (
    !context ||
    typeof context.uid !== "string" ||
    context.uid.length === 0 ||
    typeof context.centerId !== "string" ||
    context.centerId.length === 0 ||
    (
      context.role !== "owner" &&
      context.role !== "developer"
    ) ||
    !context.plan ||
    typeof context.plan.normalizedQuery !== "string" ||
    context.plan.normalizedQuery.length === 0 ||
    typeof context.plan.anchor !== "string" ||
    !Array.isArray(context.plan.tokens) ||
    context.plan.tokens.length === 0
  ) {

    invalidConfiguration();
  }

  if (
    !(
      (
        context.plan.type === "name" &&
        context.plan.fieldPath === "search.prefixes"
      ) ||
      (
        context.plan.type === "phone" &&
        context.plan.fieldPath === "search.phonePrefixes"
      )
    )
  ) {

    invalidConfiguration();
  }
}

function validateTime(
  now: number
): void {

  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    now >
      Number.MAX_SAFE_INTEGER -
      CLIENT_SEARCH_CURSOR_TTL_MS
  ) {

    invalidConfiguration();
  }
}

// ==================================================
// HUELLA DEL CONTEXTO
// ==================================================

/**
 * Vincula el cursor a la consulta y al contexto
 * de autorizacion sin almacenar nombres,
 * telefonos ni identificadores de usuario
 * directamente en el cursor.
 */

function createContextFingerprint(
  context: ClientSearchCursorContext,
  secret: string
): string {

  const canonicalContext = JSON.stringify([

    "client-search-context",

    CLIENT_SEARCH_CURSOR_VERSION,

    CLIENT_SEARCH_VERSION,

    context.uid,

    context.centerId,

    context.role,

    context.plan.type,

    context.plan.normalizedQuery,

    context.plan.anchor,

    context.plan.fieldPath,

    context.plan.tokens,
  ]);

  return createHmac(
    "sha256",
    secret
  )

    .update(canonicalContext, "utf8")

    .digest("base64url");
}

// ==================================================
// FIRMA DEL CURSOR
// ==================================================

function createSignature(
  encodedPayload: string,
  secret: string
): Buffer {

  return createHmac(
    "sha256",
    secret
  )

    .update(
      "client-search-cursor:",
      "utf8"
    )

    .update(
      encodedPayload,
      "utf8"
    )

    .digest();
}

function safeEqual(
  first: Buffer,
  second: Buffer
): boolean {

  if (first.length !== second.length) {

    return false;
  }

  return timingSafeEqual(
    first,
    second
  );
}

// ==================================================
// CREAR CURSOR
// ==================================================

export function encodeClientSearchCursor(
  lastDocumentId: string,
  context: ClientSearchCursorContext,
  secret: string,
  now: number = Date.now()
): string {

  validateSecret(secret);

  validateContext(context);

  validateTime(now);

  if (!validateDocumentId(lastDocumentId)) {

    invalidConfiguration();
  }

  const payload: ClientSearchCursorPayload = {

    v: CLIENT_SEARCH_CURSOR_VERSION,

    d: lastDocumentId,

    c: createContextFingerprint(
      context,
      secret
    ),

    iat: now,

    exp:
      now +
      CLIENT_SEARCH_CURSOR_TTL_MS,
  };

  const encodedPayload =
    Buffer.from(

      JSON.stringify(payload),

      "utf8"

    ).toString("base64url");

  const signature =
    createSignature(
      encodedPayload,
      secret
    );

  // Se utiliza un unico bloque Base64URL
  // compatible con el validador de entrada.

  const cursor = Buffer.concat([

    Buffer.from(
      encodedPayload,
      "ascii"
    ),

    Buffer.from("."),

    signature,

  ]).toString("base64url");

  if (
    cursor.length >
      MAX_CLIENT_SEARCH_CURSOR_LENGTH
  ) {

    invalidConfiguration();
  }

  return cursor;
}

// ==================================================
// DECODIFICAR CURSOR
// ==================================================

export function decodeClientSearchCursor(
  cursor: string,
  context: ClientSearchCursorContext,
  secret: string,
  now: number = Date.now()
): string {

  validateSecret(secret);

  validateContext(context);

  validateTime(now);

  if (
    typeof cursor !== "string" ||
    cursor.length === 0 ||
    cursor.length >
      MAX_CLIENT_SEARCH_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(cursor)
  ) {

    invalidCursor();
  }

  const decoded =
    Buffer.from(cursor, "base64url");

  // Rechazar codificaciones no canonicas.

  if (
    decoded.toString("base64url") !==
      cursor
  ) {

    invalidCursor();
  }

  const separator =
    decoded.indexOf(46);

  if (
    separator <= 0 ||
    decoded.length - separator - 1 !== 32
  ) {

    invalidCursor();
  }

  const encodedPayload =
    decoded
      .subarray(0, separator)
      .toString("ascii");

  if (
    !/^[A-Za-z0-9_-]+$/.test(
      encodedPayload
    )
  ) {

    invalidCursor();
  }

  const providedSignature =
    decoded.subarray(separator + 1);

  const expectedSignature =
    createSignature(
      encodedPayload,
      secret
    );

  if (
    !safeEqual(
      providedSignature,
      expectedSignature
    )
  ) {

    invalidCursor();
  }

  // Solo interpretar el contenido una vez
  // comprobada la firma criptografica.

  let payload: unknown;

  try {

    const payloadBuffer =
      Buffer.from(
        encodedPayload,
        "base64url"
      );

    if (
      payloadBuffer.toString("base64url") !==
        encodedPayload
    ) {

      invalidCursor();
    }

    payload = JSON.parse(
      payloadBuffer.toString("utf8")
    );

  } catch {

    invalidCursor();
  }

  if (!isRecord(payload)) {

    invalidCursor();
  }

  const expectedKeys = [
    "c",
    "d",
    "exp",
    "iat",
    "v",
  ];

  const actualKeys =
    Object.keys(payload).sort();

  if (
    actualKeys.length !==
      expectedKeys.length ||

    actualKeys.some(
      (key, index) =>
        key !== expectedKeys[index]
    )
  ) {

    invalidCursor();
  }

  // ------------------------------------------------
  // VERSION
  // ------------------------------------------------

  if (
    payload.v !==
      CLIENT_SEARCH_CURSOR_VERSION
  ) {

    invalidCursor();
  }

  // ------------------------------------------------
  // DOCUMENTO
  // ------------------------------------------------

  if (!validateDocumentId(payload.d)) {

    invalidCursor();
  }

  // ------------------------------------------------
  // CADUCIDAD
  // ------------------------------------------------

  const issuedAt = payload.iat;

  const expiresAt = payload.exp;

  if (
    typeof issuedAt !== "number" ||
    typeof expiresAt !== "number" ||
    !Number.isSafeInteger(issuedAt) ||
    !Number.isSafeInteger(expiresAt) ||
    issuedAt < 0 ||
    issuedAt > now ||
    expiresAt <= now ||
    expiresAt - issuedAt !==
      CLIENT_SEARCH_CURSOR_TTL_MS
  ) {

    invalidCursor();
  }

  // ------------------------------------------------
  // CONTEXTO DE AUTORIZACION
  // ------------------------------------------------

  if (
    typeof payload.c !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(
      payload.c
    )
  ) {

    invalidCursor();
  }

  const expectedContext =
    createContextFingerprint(
      context,
      secret
    );

  if (
    !safeEqual(

      Buffer.from(
        payload.c,
        "ascii"
      ),

      Buffer.from(
        expectedContext,
        "ascii"
      )
    )
  ) {

    invalidCursor();
  }

  return payload.d;
}
