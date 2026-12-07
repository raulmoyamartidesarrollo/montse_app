import { HttpsError } from "firebase-functions/v2/https";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

import type {
  PatientAppointmentView,
} from "./appointmentPatientQuery";

// ==================================================
// CONSTANTES
// ==================================================

const TIMEZONE = "Europe/Madrid";

// ==================================================
// TIPOS
// ==================================================

export interface PatientAppointmentReferenceTime {
  dateISO: string;
  time: string;
}

export interface PatientAppointmentClassificationInput {
  dateISO: string;
  endTime: string;
  status: string;
  deleted: boolean;
}

// ==================================================
// VALIDACION HORARIA
// ==================================================

function isValidTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}

// ==================================================
// HORA ACTUAL DEL CENTRO
// ==================================================

export function getPatientAppointmentReferenceTime(
  now: Date = new Date()
): PatientAppointmentReferenceTime {

  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La referencia temporal no es válida."
    );
  }

  const formatter = new Intl.DateTimeFormat(
    "en-GB",
    {
      timeZone: TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }
  );

  const parts = formatter.formatToParts(now);

  const getPart = (
    type: Intl.DateTimeFormatPartTypes
  ): string =>
    parts.find((part) => part.type === type)?.value ?? "";

  const dateISO =
    `${getPart("year").padStart(4, "0")}-` +
    `${getPart("month")}-` +
    getPart("day");

  const time =
    `${getPart("hour")}:${getPart("minute")}`;

  if (
    !isValidSpecialScheduleDate(dateISO) ||
    !isValidTime(time)
  ) {
    throw new HttpsError(
      "internal",
      "No se ha podido determinar la hora del centro."
    );
  }

  return {
    dateISO,
    time,
  };
}

// ==================================================
// CLASIFICACION DE CITAS
// ==================================================

export function classifyPatientAppointment(
  appointment: PatientAppointmentClassificationInput,
  reference: PatientAppointmentReferenceTime
): PatientAppointmentView | null {

  if (
    !appointment ||
    typeof appointment !== "object" ||
    typeof appointment.deleted !== "boolean" ||
    !isValidSpecialScheduleDate(appointment.dateISO) ||
    !isValidTime(appointment.endTime)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La cita contiene datos no válidos."
    );
  }

  if (
    !reference ||
    typeof reference !== "object" ||
    !isValidSpecialScheduleDate(reference.dateISO) ||
    !isValidTime(reference.time)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La referencia temporal no es válida."
    );
  }

  const status = appointment.status;

  if (
    status !== "pending" &&
    status !== "confirmed" &&
    status !== "in_progress" &&
    status !== "completed" &&
    status !== "cancelled" &&
    status !== "no_show"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El estado de la cita no es válido."
    );
  }

  // Las citas eliminadas no aparecen en ninguna vista.

  if (appointment.deleted) {
    return null;
  }

  // Estados definitivos.

  if (
    status === "completed" ||
    status === "cancelled" ||
    status === "no_show"
  ) {
    return "history";
  }

  // Las citas en curso siguen visibles hasta
  // que el profesional finalice la sesión.

  if (status === "in_progress") {
    return "upcoming";
  }

  // Citas pendientes o confirmadas.

  const hasEnded =
    appointment.dateISO < reference.dateISO ||
    (
      appointment.dateISO === reference.dateISO &&
      appointment.endTime <= reference.time
    );

  return hasEnded
    ? "history"
    : "upcoming";
}
