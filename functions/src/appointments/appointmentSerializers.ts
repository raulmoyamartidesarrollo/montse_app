import { HttpsError } from "firebase-functions/v2/https";

import {
  createEmptyWeeklySchedule,
  validateWeeklySchedule,
  type WeeklySchedule,
} from "../schedules/weeklySchedule";

import {
  isValidSpecialScheduleDate,
  validateSpecialScheduleInput,
} from "../schedules/specialSchedule";

import {
  validateVacationId,
  validateVacationInput,
} from "../schedules/vacationSchedule";

import {
  isValidAppointmentStatus,
  validateAppointmentTimeRange,
} from "./appointmentValidation";

import {
  type AvailabilitySpecialSchedule,
  type AvailabilityVacation,
  type AvailabilityAppointment,
} from "./appointmentAvailability";

// ==================================================
// TIPOS
// ==================================================

export interface AvailabilityWeeklySchedule {
  weeklyConfigured: boolean;
  weekly: WeeklySchedule;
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

// ==================================================
// SERIALIZAR HORARIO SEMANAL
// ==================================================

export function serializeAvailabilityWeeklySchedule(
  value: unknown
): AvailabilityWeeklySchedule {
  try {
    if (
      value !== undefined &&
      !isRecord(value)
    ) {
      throw new Error(
        "La configuración de horarios no es válida."
      );
    }

    const storedSchedule = value;

    const configuredFlag =
      storedSchedule?.weeklyConfigured;

    if (
      configuredFlag !== undefined &&
      typeof configuredFlag !== "boolean"
    ) {
      throw new Error(
        "El estado del horario semanal no es válido."
      );
    }

    const weeklyConfigured =
      configuredFlag === true;

    let weekly =
      createEmptyWeeklySchedule();

    if (weeklyConfigured) {
      weekly = validateWeeklySchedule(
        storedSchedule?.weekly
      );
    } else if (
      storedSchedule?.weekly !== undefined
    ) {
      throw new Error(
        "Existe un horario semanal sin configurar."
      );
    }

    return {
      weeklyConfigured,
      weekly,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "El horario semanal almacenado no es válido."
    );
  }
}

// ==================================================
// SERIALIZAR HORARIO ESPECIAL
// ==================================================

export function serializeAvailabilitySpecialSchedule(
  document: FirebaseFirestore.DocumentSnapshot
): AvailabilitySpecialSchedule {
  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "El horario especial no existe."
      );
    }

    const schedule =
      validateSpecialScheduleInput({
        dateISO: data.dateISO,
        closed: data.closed,
        periods: data.periods,
        reason: data.reason,
      });

    if (schedule.dateISO !== document.id) {
      throw new Error(
        "El identificador del horario no coincide."
      );
    }

    return {
      dateISO: schedule.dateISO,
      closed: schedule.closed,
      periods: schedule.periods,
      reason: schedule.reason,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe un horario especial almacenado que no es válido."
    );
  }
}

// ==================================================
// SERIALIZAR VACACIONES
// ==================================================

export function serializeAvailabilityVacation(
  document: FirebaseFirestore.DocumentSnapshot
): AvailabilityVacation {
  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "El periodo de vacaciones no existe."
      );
    }

    validateVacationId(document.id);

    const vacation = validateVacationInput({
      startDateISO: data.startDateISO,
      endDateISO: data.endDateISO,
      reason: data.reason,
    });

    return {
      startDateISO: vacation.startDateISO,
      endDateISO: vacation.endDateISO,
      reason: vacation.reason,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe un periodo de vacaciones almacenado que no es válido."
    );
  }
}

// ==================================================
// SERIALIZAR OCUPACIÓN DE UNA CITA
// ==================================================

/**
 * Recupera exclusivamente los datos necesarios
 * para calcular la ocupación de la agenda.
 *
 * No incluye información personal ni clínica.
 */
export function serializeAvailabilityAppointment(
  document: FirebaseFirestore.DocumentSnapshot
): AvailabilityAppointment {
  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "La cita no existe."
      );
    }

    if (
      typeof data.dateISO !== "string" ||
      !isValidSpecialScheduleDate(data.dateISO)
    ) {
      throw new Error(
        "La fecha de la cita no es válida."
      );
    }

    if (
      typeof data.startTime !== "string" ||
      typeof data.endTime !== "string"
    ) {
      throw new Error(
        "Las horas de la cita no son válidas."
      );
    }

    const range =
      validateAppointmentTimeRange({
        startTime: data.startTime,
        endTime: data.endTime,
      });

    if (!isValidAppointmentStatus(data.status)) {
      throw new Error(
        "El estado de la cita no es válido."
      );
    }

    if (typeof data.deleted !== "boolean") {
      throw new Error(
        "El estado de eliminación no es válido."
      );
    }

    return {
      id: document.id,

      dateISO: data.dateISO,

      startTime: range.startTime,
      endTime: range.endTime,

      status: data.status,
      deleted: data.deleted,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe una cita almacenada que no es válida."
    );
  }
}
