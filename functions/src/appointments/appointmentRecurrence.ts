import { HttpsError } from "firebase-functions/v2/https";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

import {
  getVacationTodayISO,
} from "../schedules/vacationSchedule";

import {
  MAX_APPOINTMENTS_PER_SERIES,
  MAX_BOOKING_ADVANCE_DAYS,
  isValidAppointmentRecurrenceInterval,
  type AppointmentRecurrenceInterval,
} from "./appointmentValidation";

// ==================================================
// TIPOS
// ==================================================

export type AppointmentRecurrenceEnd =
  | {
      type: "count";
      count: number;
    }
  | {
      type: "date";
      endDateISO: string;
    };

export interface AppointmentRecurrence {
  intervalWeeks: AppointmentRecurrenceInterval;
  end: AppointmentRecurrenceEnd;
}

// ==================================================
// VALIDAR OBJETOS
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

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) =>
      Object.prototype.hasOwnProperty.call(value, key)
    )
  );
}

// ==================================================
// SUMAR DÍAS A UNA FECHA
// ==================================================

export function addAppointmentDays(
  dateISO: string,
  days: number
): string {
  if (
    !isValidSpecialScheduleDate(dateISO) ||
    !Number.isSafeInteger(days)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha de la cita no es válida."
    );
  }

  const date = new Date(
    `${dateISO}T12:00:00.000Z`
  );

  date.setUTCDate(
    date.getUTCDate() + days
  );

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() < 1 ||
    date.getUTCFullYear() > 9999
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha calculada está fuera del rango permitido."
    );
  }

  const result = date.toISOString().slice(0, 10);

  if (!isValidSpecialScheduleDate(result)) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha calculada no es válida."
    );
  }

  return result;
}

// ==================================================
// VALIDAR FECHA DE RESERVA
// ==================================================

export function validateAppointmentBookingDate(
  dateISO: unknown,
  todayISO: string = getVacationTodayISO()
): string {
  if (
    !isValidSpecialScheduleDate(dateISO) ||
    !isValidSpecialScheduleDate(todayISO)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha de reserva no es válida."
    );
  }

  if (dateISO < todayISO) {
    throw new HttpsError(
      "failed-precondition",
      "No se pueden reservar citas en fechas pasadas."
    );
  }

  const maximumDateISO = addAppointmentDays(
    todayISO,
    MAX_BOOKING_ADVANCE_DAYS
  );

  if (dateISO > maximumDateISO) {
    throw new HttpsError(
      "failed-precondition",
      "La fecha supera la antelación máxima de reserva."
    );
  }

  return dateISO;
}

// ==================================================
// VALIDAR CONFIGURACIÓN DE RECURRENCIA
// ==================================================

export function validateAppointmentRecurrence(
  value: unknown
): AppointmentRecurrence {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["intervalWeeks", "end"]) ||
    !isValidAppointmentRecurrenceInterval(
      value.intervalWeeks
    ) ||
    !isRecord(value.end)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La configuración de repetición no es válida."
    );
  }

  const intervalWeeks = value.intervalWeeks;
  const end = value.end;

  if (end.type === "count") {
    const count = end.count;

    if (
      !hasExactKeys(end, ["type", "count"]) ||
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 2 ||
      count > MAX_APPOINTMENTS_PER_SERIES
    ) {
      throw new HttpsError(
        "invalid-argument",
        `La serie debe contener entre 2 y ${MAX_APPOINTMENTS_PER_SERIES} citas.`
      );
    }

    return {
      intervalWeeks,
      end: {
        type: "count",
        count,
      },
    };
  }

  if (end.type === "date") {
    if (
      !hasExactKeys(end, ["type", "endDateISO"]) ||
      !isValidSpecialScheduleDate(end.endDateISO)
    ) {
      throw new HttpsError(
        "invalid-argument",
        "La fecha de finalización no es válida."
      );
    }

    return {
      intervalWeeks,
      end: {
        type: "date",
        endDateISO: end.endDateISO,
      },
    };
  }

  throw new HttpsError(
    "invalid-argument",
    "El tipo de finalización no es válido."
  );
}

// ==================================================
// GENERAR FECHAS DE CITAS
// ==================================================

export function generateAppointmentDates(
  startDateISO: string,
  recurrence?: AppointmentRecurrence,
  todayISO: string = getVacationTodayISO()
): string[] {
  const firstDate = validateAppointmentBookingDate(
    startDateISO,
    todayISO
  );

  if (recurrence === undefined) {
    return [firstDate];
  }

  const configuration =
    validateAppointmentRecurrence(recurrence);

  const stepDays =
    configuration.intervalWeeks * 7;

  const dates: string[] = [];

  // --------------------------------------------------
  // FINALIZAR POR NÚMERO DE CITAS
  // --------------------------------------------------

  if (configuration.end.type === "count") {
    for (
      let index = 0;
      index < configuration.end.count;
      index++
    ) {
      const dateISO = addAppointmentDays(
        firstDate,
        index * stepDays
      );

      dates.push(
        validateAppointmentBookingDate(
          dateISO,
          todayISO
        )
      );
    }

    return dates;
  }

  // --------------------------------------------------
  // FINALIZAR POR FECHA
  // --------------------------------------------------

  const endDateISO =
    validateAppointmentBookingDate(
      configuration.end.endDateISO,
      todayISO
    );

  if (endDateISO < firstDate) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha de finalización es anterior a la primera cita."
    );
  }

  let currentDateISO = firstDate;

  while (currentDateISO <= endDateISO) {
    if (
      dates.length >= MAX_APPOINTMENTS_PER_SERIES
    ) {
      throw new HttpsError(
        "invalid-argument",
        "La serie supera el número máximo de citas."
      );
    }

    dates.push(currentDateISO);

    if (currentDateISO === endDateISO) {
      break;
    }

    currentDateISO = addAppointmentDays(
      currentDateISO,
      stepDays
    );
  }

  if (dates.length < 2) {
    throw new HttpsError(
      "invalid-argument",
      "Una serie recurrente debe contener al menos dos citas."
    );
  }

  return dates;
}
