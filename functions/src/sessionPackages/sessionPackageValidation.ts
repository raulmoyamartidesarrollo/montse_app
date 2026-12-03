import { HttpsError } from "firebase-functions/v2/https";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

import {
  MIN_PACKAGE_SESSIONS,
  MAX_PACKAGE_SESSIONS,
  MAX_PACKAGE_PRICE_CENTS,
  SESSION_PACKAGE_CURRENCY,
  type SessionPackageSettings,
  type GetSessionPackagesInput,
  type CreateSessionPackageInput,
  type RefundAppointmentSessionPackageInput,
  DEFAULT_MOVEMENT_PAGE_SIZE,
  MAX_MOVEMENT_PAGE_SIZE,
  type GetSessionPackageMovementsInput,
  type SessionPackageMovementCursor,
} from "./sessionPackageTypes";

// ==================================================
// VALIDAR OBJETOS
// ==================================================

function readObject(
  value: unknown
): Record<string, unknown> {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos del bono no son válidos."
    );
  }

  return value as Record<string, unknown>;
}

function assertExactKeys(
  input: Record<string, unknown>,
  keys: readonly string[]
): void {

  if (
    Object.keys(input).length !== keys.length ||
    !keys.every((key) =>
      Object.prototype.hasOwnProperty.call(
        input,
        key
      )
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los campos del bono no son válidos."
    );
  }
}

// ==================================================
// VALIDAR NÚMERO DE SESIONES
// ==================================================

export function validatePackageSessions(
  value: unknown
): number {

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < MIN_PACKAGE_SESSIONS ||
    value > MAX_PACKAGE_SESSIONS
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El bono debe contener entre 1 y 100 sesiones."
    );
  }

  return value;
}

// ==================================================
// VALIDAR PRECIO
// ==================================================

export function validatePackagePrice(
  value: unknown
): number {

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_PACKAGE_PRICE_CENTS
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El precio del bono no es válido."
    );
  }

  return value;
}

// ==================================================
// VALIDAR CONFIGURACIÓN DEL CENTRO
// ==================================================

export function validateEnabledPackageSettings(
  value: unknown
): SessionPackageSettings {

  try {
    const settings = readObject(value);

    if (
      settings.enabled !== true ||
      settings.currency !== SESSION_PACKAGE_CURRENCY
    ) {
      throw new Error(
        "Configuración no disponible."
      );
    }

    return {
      enabled: true,

      sessionsPerPackage:
        validatePackageSessions(
          settings.sessionsPerPackage
        ),

      priceCents:
        validatePackagePrice(
          settings.priceCents
        ),

      currency: SESSION_PACKAGE_CURRENCY,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "La venta de bonos no está activada o su configuración no es válida."
    );
  }
}

// ==================================================
// VALIDAR CONSULTA DE BONOS
// ==================================================

export function validateGetSessionPackagesInput(
  value: unknown
): GetSessionPackagesInput {

  const input = readObject(value);

  assertExactKeys(input, [
    "clientId",
  ]);

  return {
    clientId:
      validateAppointmentDocumentId(
        input.clientId
      ),
  };
}

// ==================================================
// VALIDAR CREACIÓN DE BONO
// ==================================================

export function validateCreateSessionPackageInput(
  value: unknown
): CreateSessionPackageInput {

  const input = readObject(value);

  assertExactKeys(input, [
    "clientId",
    "requestId",
    "expectedSessions",
    "expectedPriceCents",
  ]);

  return {
    clientId:
      validateAppointmentDocumentId(
        input.clientId
      ),

    requestId:
      validateAppointmentDocumentId(
        input.requestId
      ),

    expectedSessions:
      validatePackageSessions(
        input.expectedSessions
      ),

    expectedPriceCents:
      validatePackagePrice(
        input.expectedPriceCents
      ),
  };
}


// ==================================================
// VALIDAR DEVOLUCIÓN DE SESIÓN
// ==================================================

export function validateRefundAppointmentSessionPackageInput(
  value: unknown
): RefundAppointmentSessionPackageInput {

  const input = readObject(value);

  assertExactKeys(input, [
    "appointmentId",
    "expectedVersion",
    "expectedMovementId",
    "reason",
  ]);

  if (
    typeof input.expectedVersion !== "string" ||
    !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
      input.expectedVersion
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La versión de la cita no es válida."
    );
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 300
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Debes indicar un motivo de devolución válido."
    );
  }

  return {
    appointmentId:
      validateAppointmentDocumentId(
        input.appointmentId
      ),

    expectedVersion:
      input.expectedVersion,

    expectedMovementId:
      validateAppointmentDocumentId(
        input.expectedMovementId
      ),

    reason:
      input.reason.trim(),
  };
}


/* ==================================================
 * VALIDAR CURSOR DE MOVIMIENTOS
 * ================================================== */

function validateMovementCursor(
  value: unknown
): SessionPackageMovementCursor {

  const cursor = readObject(value);

  assertExactKeys(cursor, [
    "movementId",
    "seconds",
    "nanoseconds",
  ]);

  const seconds = cursor.seconds;
  const nanoseconds = cursor.nanoseconds;

  if (
    typeof seconds !== "number" ||
    !Number.isSafeInteger(seconds) ||
    seconds < -62135596800 ||
    seconds > 253402300799 ||
    typeof nanoseconds !== "number" ||
    !Number.isSafeInteger(nanoseconds) ||
    nanoseconds < 0 ||
    nanoseconds > 999999999
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El cursor del historial no es válido."
    );
  }

  return {
    movementId:
      validateAppointmentDocumentId(
        cursor.movementId
      ),

    seconds,
    nanoseconds,
  };
}

/* ==================================================
 * VALIDAR CONSULTA DE MOVIMIENTOS
 * ================================================== */

export function validateGetSessionPackageMovementsInput(
  value: unknown
): GetSessionPackageMovementsInput {

  const input = readObject(value);

  const allowedKeys = [
    "clientId",
    "pageSize",
    "cursor",
  ];

  if (
    !Object.prototype.hasOwnProperty.call(
      input,
      "clientId"
    ) ||
    Object.keys(input).some(
      (key) => !allowedKeys.includes(key)
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los campos de consulta del historial no son válidos."
    );
  }

  const pageSize =
    input.pageSize === undefined
      ? DEFAULT_MOVEMENT_PAGE_SIZE
      : input.pageSize;

  if (
    typeof pageSize !== "number" ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_MOVEMENT_PAGE_SIZE
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El historial debe solicitar entre 1 y 50 movimientos."
    );
  }

  return {
    clientId:
      validateAppointmentDocumentId(
        input.clientId
      ),

    pageSize,

    ...(input.cursor === undefined
      ? {}
      : {
          cursor:
            validateMovementCursor(
              input.cursor
            ),
        }),
  };
}
