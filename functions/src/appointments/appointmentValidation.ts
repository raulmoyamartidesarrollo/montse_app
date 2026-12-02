import { HttpsError } from "firebase-functions/v2/https";

import {
  SCHEDULE_TIMEZONE,
  isValidScheduleTime,
  scheduleTimeToMinutes,
} from "../schedules/weeklySchedule";

// ==================================================
// CONSTANTES
// ==================================================

export const APPOINTMENT_DURATION_MINUTES = 60;

export const APPOINTMENT_SLOT_MINUTES = 60;

export const APPOINTMENT_TIMEZONE = SCHEDULE_TIMEZONE;

export const MAX_APPOINTMENT_NOTES_LENGTH = 1000;

export const MAX_APPOINTMENTS_PER_SERIES = 52;

export const MAX_BOOKING_ADVANCE_DAYS = 365;

export const APPOINTMENT_RECURRENCE_INTERVALS = [
  1,
  2,
  3,
  4,
] as const;

export const APPOINTMENT_STATUSES = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
] as const;

// ==================================================
// TIPOS
// ==================================================

export type AppointmentStatus =
  typeof APPOINTMENT_STATUSES[number];

export type AppointmentRecurrenceInterval =
  typeof APPOINTMENT_RECURRENCE_INTERVALS[number];

export interface AppointmentTimeRange {
  startTime: string;
  endTime: string;
}

export interface AppointmentOccupancy
  extends AppointmentTimeRange {
  status: AppointmentStatus;
  deleted: boolean;
}

// ==================================================
// CONVERTIR MINUTOS A HORA
// ==================================================

export function appointmentMinutesToTime(
  minutes: number
): string {
  if (
    !Number.isSafeInteger(minutes) ||
    minutes < 0 ||
    minutes >= 1440
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La hora de la cita está fuera del día."
    );
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return (
    String(hours).padStart(2, "0") +
    ":" +
    String(remainingMinutes).padStart(2, "0")
  );
}

// ==================================================
// CALCULAR HORA DE FINALIZACIÓN
// ==================================================

export function calculateAppointmentEndTime(
  startTime: unknown
): string {
  if (!isValidScheduleTime(startTime)) {
    throw new HttpsError(
      "invalid-argument",
      "La hora de inicio de la cita no es válida."
    );
  }

  const startMinutes =
    scheduleTimeToMinutes(startTime);

  return appointmentMinutesToTime(
    startMinutes + APPOINTMENT_DURATION_MINUTES
  );
}

// ==================================================
// VALIDAR INTERVALO DE UNA CITA
// ==================================================

export function validateAppointmentTimeRange(
  range: AppointmentTimeRange
): AppointmentTimeRange {
  const expectedEndTime =
    calculateAppointmentEndTime(range.startTime);

  if (
    !isValidScheduleTime(range.endTime) ||
    range.endTime !== expectedEndTime
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La duración de la cita debe ser de 60 minutos."
    );
  }

  return {
    startTime: range.startTime,
    endTime: range.endTime,
  };
}

// ==================================================
// DETECTAR SOLAPAMIENTOS
// ==================================================

export function doAppointmentTimesOverlap(
  first: AppointmentTimeRange,
  second: AppointmentTimeRange
): boolean {
  const a = validateAppointmentTimeRange(first);
  const b = validateAppointmentTimeRange(second);

  const firstStart =
    scheduleTimeToMinutes(a.startTime);

  const firstEnd =
    scheduleTimeToMinutes(a.endTime);

  const secondStart =
    scheduleTimeToMinutes(b.startTime);

  const secondEnd =
    scheduleTimeToMinutes(b.endTime);

  return (
    firstStart < secondEnd &&
    secondStart < firstEnd
  );
}

// ==================================================
// COMPROBAR SI UNA CITA OCUPA UN HUECO
// ==================================================

export function appointmentBlocksAvailability(
  appointment: AppointmentOccupancy
): boolean {
  return (
    !appointment.deleted &&
    appointment.status !== "cancelled"
  );
}

// ==================================================
// VALIDAR ESTADO
// ==================================================

export function isValidAppointmentStatus(
  value: unknown
): value is AppointmentStatus {
  return APPOINTMENT_STATUSES.some(
    (status) => status === value
  );
}

// ==================================================
// VALIDAR FRECUENCIA RECURRENTE
// ==================================================

export function isValidAppointmentRecurrenceInterval(
  value: unknown
): value is AppointmentRecurrenceInterval {
  return APPOINTMENT_RECURRENCE_INTERVALS.some(
    (interval) => interval === value
  );
}

// ==================================================
// VALIDAR OBSERVACIONES
// ==================================================

export function validateAppointmentNotes(
  value: unknown
): string {
  if (
    typeof value !== "string" ||
    value.length > MAX_APPOINTMENT_NOTES_LENGTH
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Las observaciones de la cita no son válidas."
    );
  }

  return value.trim();
}
