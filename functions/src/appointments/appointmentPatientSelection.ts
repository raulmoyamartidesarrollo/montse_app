import { HttpsError } from "firebase-functions/v2/https";

import {
  validateClientCreationInput,
} from "../clients/clientValidation";

import type {
  ClientCreationInput,
} from "../clients/clientTypes";

import {
  validateAppointmentPreviewInput,
  type AppointmentPreviewInput,
} from "./appointmentPreview";

// ==================================================
// TIPOS
// ==================================================

export interface NewPatientAppointmentPreviewInput
  extends Omit<AppointmentPreviewInput, "clientId"> {

  newClient: ClientCreationInput;
}

export type AppointmentBookingPreviewInput =
  | AppointmentPreviewInput
  | NewPatientAppointmentPreviewInput;

// ==================================================
// IDENTIFICAR MODALIDAD
// ==================================================

export function isNewPatientAppointment(
  input: AppointmentBookingPreviewInput
): input is NewPatientAppointmentPreviewInput {

  return "newClient" in input;
}

// ==================================================
// VALIDAR SELECCIÓN DE PACIENTE
// ==================================================

export function validateAppointmentBookingPreviewInput(
  value: unknown
): AppointmentBookingPreviewInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de la cita no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  const hasClientId =
    Object.prototype.hasOwnProperty.call(
      input,
      "clientId"
    );

  const hasNewClient =
    Object.prototype.hasOwnProperty.call(
      input,
      "newClient"
    );

  // Debe seleccionarse exactamente una modalidad.

  if (hasClientId === hasNewClient) {
    throw new HttpsError(
      "invalid-argument",
      "Debes seleccionar un paciente existente o registrar uno nuevo."
    );
  }

  // ------------------------------------------------
  // PACIENTE EXISTENTE
  // ------------------------------------------------

  if (hasClientId) {
    return validateAppointmentPreviewInput(input);
  }

  // ------------------------------------------------
  // PACIENTE NUEVO
  // ------------------------------------------------

  const {
    newClient,
    ...appointmentInput
  } = input;

  const normalizedClient =
    validateClientCreationInput(
      newClient,
      "quick"
    );

  // Reutilizar la validación existente de servicio,
  // fecha, hora y recurrencia.
  //
  // Este identificador es exclusivamente temporal
  // para la validación. No se consulta ni se guarda.

  const validated =
    validateAppointmentPreviewInput({
      ...appointmentInput,
      clientId: "new-patient-preview",
    });

  return {
    newClient: normalizedClient,

    serviceId: validated.serviceId,
    dateISO: validated.dateISO,
    startTime: validated.startTime,

    ...(validated.recurrence !== undefined
      ? { recurrence: validated.recurrence }
      : {}),
  };
}
