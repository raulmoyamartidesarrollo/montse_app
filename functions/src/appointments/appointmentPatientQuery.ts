import { HttpsError } from "firebase-functions/v2/https";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

// ==================================================
// CONSTANTES
// ==================================================

export const DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE = 20;

export const MAX_PATIENT_APPOINTMENT_PAGE_SIZE = 50;

export const PATIENT_APPOINTMENT_VIEWS = [
  "upcoming",
  "history",
] as const;

// ==================================================
// TIPOS
// ==================================================

export type PatientAppointmentView =
  typeof PATIENT_APPOINTMENT_VIEWS[number];

export interface PatientAppointmentCursor {
  appointmentId: string;
  dateISO: string;
  startTime: string;
}

export interface PatientAppointmentQuery {
  clientId: string;
  view: PatientAppointmentView;
  pageSize: number;
  cursor?: PatientAppointmentCursor;
}

// ==================================================
// VALIDACION DE IDENTIFICADORES
// ==================================================

function isValidDocumentId(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

// ==================================================
// VALIDAR CURSOR
// ==================================================

export function validatePatientAppointmentCursor(
  value: unknown
): PatientAppointmentCursor {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El cursor de citas no es válido."
    );
  }

  const cursor =
    value as Record<string, unknown>;

  const allowedKeys = [
    "appointmentId",
    "dateISO",
    "startTime",
  ];

  if (
    Object.keys(cursor).length !== 3 ||
    !Object.keys(cursor).every(
      (key) => allowedKeys.includes(key)
    ) ||
    !isValidDocumentId(cursor.appointmentId) ||
    typeof cursor.dateISO !== "string" ||
    !isValidSpecialScheduleDate(cursor.dateISO) ||
    typeof cursor.startTime !== "string" ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(
      cursor.startTime
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El cursor de citas no es válido."
    );
  }

  return {
    appointmentId: cursor.appointmentId,
    dateISO: cursor.dateISO,
    startTime: cursor.startTime,
  };
}

// ==================================================
// VALIDAR CONSULTA
// ==================================================

export function validatePatientAppointmentQuery(
  value: unknown
): PatientAppointmentQuery {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La consulta de citas del paciente no es válida."
    );
  }

  const payload =
    value as Record<string, unknown>;

  const allowedKeys = [
    "clientId",
    "view",
    "pageSize",
    "cursor",
  ];

  if (
    !Object.keys(payload).every(
      (key) => allowedKeys.includes(key)
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La consulta contiene parámetros no permitidos."
    );
  }

  if (!isValidDocumentId(payload.clientId)) {
    throw new HttpsError(
      "invalid-argument",
      "El identificador del paciente no es válido."
    );
  }

  const view = payload.view;

  if (
    view !== "upcoming" &&
    view !== "history"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El tipo de historial solicitado no es válido."
    );
  }

  const pageSize =
    payload.pageSize === undefined
      ? DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE
      : payload.pageSize;

  if (
    typeof pageSize !== "number" ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_PATIENT_APPOINTMENT_PAGE_SIZE
  ) {
    throw new HttpsError(
      "invalid-argument",
      `El tamaño de página debe estar entre 1 y ${MAX_PATIENT_APPOINTMENT_PAGE_SIZE}.`
    );
  }

  const cursor =
    payload.cursor === undefined
      ? undefined
      : validatePatientAppointmentCursor(
          payload.cursor
        );

  return {
    clientId: payload.clientId,
    view,
    pageSize,

    ...(cursor === undefined
      ? {}
      : { cursor }),
  };
}
