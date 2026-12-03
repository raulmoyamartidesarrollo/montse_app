import { HttpsError } from "firebase-functions/v2/https";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

import {
  addAppointmentDays,
} from "./appointmentRecurrence";

// ==================================================
// CONSTANTES
// ==================================================

export const MAX_APPOINTMENT_QUERY_DAYS = 42;

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentDateQuery {
  fromDateISO: string;
  toDateISO: string;
}

// ==================================================
// VALIDAR CONSULTA
// ==================================================

/**
 * Valida el intervalo de fechas solicitado para
 * consultar disponibilidad o citas del centro.
 *
 * Las fechas inicial y final son inclusivas.
 *
 * Permite consultar fechas anteriores porque
 * la agenda también debe mostrar el historial.
 */
export function validateAppointmentDateQuery(
  value: unknown
): AppointmentDateQuery {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La consulta de agenda no es válida."
    );
  }

  const payload =
    value as Record<string, unknown>;

  const keys = Object.keys(payload);

  if (
    keys.length !== 2 ||
    !Object.prototype.hasOwnProperty.call(
      payload,
      "fromDateISO"
    ) ||
    !Object.prototype.hasOwnProperty.call(
      payload,
      "toDateISO"
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La consulta contiene parámetros no permitidos."
    );
  }

  const fromDateISO =
    payload.fromDateISO;

  const toDateISO =
    payload.toDateISO;

  if (
    typeof fromDateISO !== "string" ||
    !isValidSpecialScheduleDate(fromDateISO)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha inicial no es válida."
    );
  }

  if (
    typeof toDateISO !== "string" ||
    !isValidSpecialScheduleDate(toDateISO)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha final no es válida."
    );
  }

  if (fromDateISO > toDateISO) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha inicial no puede ser posterior a la final."
    );
  }

  const start = Date.parse(
    `${fromDateISO}T12:00:00.000Z`
  );

  const end = Date.parse(
    `${toDateISO}T12:00:00.000Z`
  );

  const totalDays =
    (end - start) / 86400000 + 1;

  if (
    !Number.isSafeInteger(totalDays) ||
    totalDays < 1 ||
    totalDays > MAX_APPOINTMENT_QUERY_DAYS
  ) {
    throw new HttpsError(
      "invalid-argument",
      `Solo se pueden consultar hasta ${MAX_APPOINTMENT_QUERY_DAYS} días.`
    );
  }

  return {
    fromDateISO,
    toDateISO,
  };
}

// ==================================================
// GENERAR FECHAS DEL INTERVALO
// ==================================================

/**
 * Genera todas las fechas de la consulta,
 * incluyendo la fecha inicial y la final.
 *
 * Utiliza fechas UTC para evitar problemas
 * relacionados con los cambios de hora.
 */
export function generateAppointmentQueryDates(
  query: AppointmentDateQuery
): string[] {
  const {
    fromDateISO,
    toDateISO,
  } = validateAppointmentDateQuery(query);

  const dates: string[] = [];

  let currentDateISO = fromDateISO;

  while (currentDateISO <= toDateISO) {
    dates.push(currentDateISO);

    if (currentDateISO === toDateISO) {
      break;
    }

    currentDateISO = addAppointmentDays(
      currentDateISO,
      1
    );
  }

  return dates;
}
