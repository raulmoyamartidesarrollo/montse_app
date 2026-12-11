import { Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

// ==================================================
// SERIALIZAR VERSION EXACTA
// ==================================================

export function serializeScheduleDocumentVersion(
  value: unknown
): string {
  if (!(value instanceof Timestamp)) {
    throw new HttpsError(
      "failed-precondition",
      "La versión del documento almacenado no es válida."
    );
  }

  return `${value.seconds}:${String(
    value.nanoseconds
  ).padStart(9, "0")}`;
}

// ==================================================
// VALIDAR VERSION RECIBIDA
// ==================================================

export function validateExpectedScheduleVersion(
  value: unknown
): string {
  if (
    typeof value !== "string" ||
    !/^(0|-?[1-9][0-9]{0,11}):[0-9]{9}$/.test(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La versión esperada del documento no es válida."
    );
  }

  const [seconds, nanoseconds] = value.split(":");

  try {
    const timestamp = new Timestamp(
      Number(seconds),
      Number(nanoseconds)
    );

    if (
      serializeScheduleDocumentVersion(timestamp) !== value
    ) {
      throw new Error("Versión no canónica.");
    }

  } catch {
    throw new HttpsError(
      "invalid-argument",
      "La versión esperada está fuera del rango permitido."
    );
  }

  return value;
}

// ==================================================
// COMPROBAR CONFLICTOS
// ==================================================

export function assertScheduleDocumentVersion(
  storedTimestamp: unknown,
  expectedVersion: unknown
): void {

  const expected =
    validateExpectedScheduleVersion(expectedVersion);

  const current =
    serializeScheduleDocumentVersion(storedTimestamp);

  if (current !== expected) {
    throw new HttpsError(
      "aborted",
      "El registro ha sido modificado desde otro dispositivo. Actualiza los datos antes de guardar."
    );
  }
}
