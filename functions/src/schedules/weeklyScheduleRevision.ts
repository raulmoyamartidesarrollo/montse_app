import { HttpsError } from "firebase-functions/v2/https";

// ==================================================
// REVISIÓN DEL HORARIO SEMANAL
// ==================================================

export const INITIAL_WEEKLY_SCHEDULE_REVISION = 0;

// ==================================================
// VALIDAR REVISIÓN
// ==================================================

export function isValidWeeklyScheduleRevision(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= INITIAL_WEEKLY_SCHEDULE_REVISION
  );
}

// ==================================================
// RECUPERAR REVISIÓN ALMACENADA
// ==================================================

export function readWeeklyScheduleRevision(
  value: unknown
): number {
  // Compatibilidad con horarios anteriores
  // a la incorporación del control de versiones.

  if (value === undefined) {
    return INITIAL_WEEKLY_SCHEDULE_REVISION;
  }

  if (!isValidWeeklyScheduleRevision(value)) {
    throw new HttpsError(
      "failed-precondition",
      "La revisión almacenada del horario semanal no es válida."
    );
  }

  return value;
}

// ==================================================
// VALIDAR REVISIÓN RECIBIDA DEL CLIENTE
// ==================================================

export function validateExpectedWeeklyScheduleRevision(
  value: unknown
): number {
  if (!isValidWeeklyScheduleRevision(value)) {
    throw new HttpsError(
      "invalid-argument",
      "La revisión del horario semanal no es válida."
    );
  }

  return value;
}

// ==================================================
// COMPROBAR CONCURRENCIA
// ==================================================

export function assertWeeklyScheduleRevision(
  storedRevision: unknown,
  expectedRevision: unknown
): number {
  const current =
    readWeeklyScheduleRevision(storedRevision);

  const expected =
    validateExpectedWeeklyScheduleRevision(
      expectedRevision
    );

  if (current !== expected) {
    throw new HttpsError(
      "aborted",
      "El horario semanal ha sido modificado. Recupera la versión actualizada antes de guardar."
    );
  }

  if (current >= Number.MAX_SAFE_INTEGER) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede incrementar la revisión del horario semanal."
    );
  }

  return current + 1;
}
