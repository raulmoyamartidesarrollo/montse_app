import { createHash } from "node:crypto";

import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  APPOINTMENT_DURATION_MINUTES,
  APPOINTMENT_TIMEZONE,
  MAX_APPOINTMENTS_PER_SERIES,
  validateAppointmentNotes,
} from "./appointmentValidation";

import {
  generateAppointmentDates,
} from "./appointmentRecurrence";

import {
  getAppointmentCurrentDateTime,
} from "./appointmentAvailability";

import {
  validateAppointmentDocumentId,
} from "./appointmentDetailsSerializer";

import {
  previewAppointment,
  validateAppointmentPreviewInput,
  type AppointmentPreviewInput,
} from "./appointmentPreview";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentCreationInput
  extends AppointmentPreviewInput {

  notes: string;
  requestId: string;
  allowPartial: boolean;
  acceptedDates: string[];
}

export interface AppointmentCreationResult {
  success: true;

  appointmentIds: string[];
  recurrenceId: string | null;

  createdDates: string[];
  skippedDates: string[];

  totalRequested: number;
  totalCreated: number;
  totalSkipped: number;
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentCreationInput(
  value: unknown
): AppointmentCreationInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de la reserva no son válidos."
    );
  }

  const input = value as Record<string, unknown>;

  const {
    notes,
    requestId,
    allowPartial,
    acceptedDates,
    ...previewInput
  } = input;

  const preview =
    validateAppointmentPreviewInput(previewInput);

  const normalizedNotes =
    validateAppointmentNotes(notes);

  const normalizedRequestId =
    validateAppointmentDocumentId(requestId);

  if (typeof allowPartial !== "boolean") {
    throw new HttpsError(
      "invalid-argument",
      "La confirmación de la reserva no es válida."
    );
  }

  if (
    !Array.isArray(acceptedDates) ||
    acceptedDates.length === 0 ||
    acceptedDates.length >
      MAX_APPOINTMENTS_PER_SERIES ||
    !acceptedDates.every(
      isValidSpecialScheduleDate
    ) ||
    new Set(acceptedDates).size !==
      acceptedDates.length
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Las fechas confirmadas no son válidas."
    );
  }

  if (
    allowPartial &&
    preview.recurrence === undefined
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Una cita individual no admite guardado parcial."
    );
  }

  return {
    ...preview,

    notes: normalizedNotes,
    requestId: normalizedRequestId,
    allowPartial,

    acceptedDates: [...acceptedDates].sort(),
  };
}

// ==================================================
// IDENTIFICAR OPERACIÓN
// ==================================================

function hashValue(value: string): string {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function getOperationFingerprint(
  input: AppointmentCreationInput
): string {
  return hashValue(
    JSON.stringify(input)
  );
}

// ==================================================
// CREAR CITAS
// ==================================================

export async function createAppointments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentCreationInput
): Promise<AppointmentCreationResult> {

  // ------------------------------------------------
  // BLOQUEO COMPARTIDO DE DISPONIBILIDAD
  // ------------------------------------------------

  const lock =
    await readCenterAvailabilityLock(
      transaction,
      centerRef
    );

  const [
    userSnapshot,
    centerSnapshot,
  ] = await Promise.all([
    transaction.get(userRef),
    transaction.get(centerRef),
  ]);

  const role =
    resolveAppointmentManagementRole(
      uid,
      centerId,
      userSnapshot.data(),
      centerSnapshot.data()
    );

  // ------------------------------------------------
  // PACIENTE AUTORIZADO
  // ------------------------------------------------

  const clientSnapshot =
    await transaction.get(
      centerRef
        .collection("clients")
        .doc(input.clientId)
    );

  const client = clientSnapshot.data();

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    client
  );

  // ------------------------------------------------
  // EVITAR OPERACIONES DUPLICADAS
  // ------------------------------------------------

  const operationId = hashValue(
    JSON.stringify([uid, input.requestId])
  );

  const operationRef = centerRef
    .collection("appointmentRequests")
    .doc(operationId);

  const operationSnapshot =
    await transaction.get(operationRef);

  const fingerprint =
    getOperationFingerprint(input);

  if (operationSnapshot.exists) {
    const operation =
      operationSnapshot.data();

    if (
      operation?.fingerprint !== fingerprint ||
      operation?.uid !== uid
    ) {
      throw new HttpsError(
        "already-exists",
        "El identificador de operación ya está en uso."
      );
    }

    if (operation.result?.success !== true) {
      throw new HttpsError(
        "failed-precondition",
        "La operación anterior no es válida."
      );
    }

    return operation.result as
      AppointmentCreationResult;
  }

  // ------------------------------------------------
  // VALIDAR NOMBRE DEL PACIENTE
  // ------------------------------------------------

  const patientName = [
    typeof client?.name === "string"
      ? client.name.trim()
      : "",

    typeof client?.surname === "string"
      ? client.surname.trim()
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (
    patientName.length === 0 ||
    patientName.length > 300
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El nombre del paciente no es válido."
    );
  }

  // ------------------------------------------------
  // RECALCULAR DISPONIBILIDAD
  // ------------------------------------------------

  const now = new Date();

  const current =
    getAppointmentCurrentDateTime(now);

  const requestedDates =
    generateAppointmentDates(
      input.dateISO,
      input.recurrence,
      current.dateISO
    );

  const preview =
    await previewAppointment(
      transaction,
      centerRef,
      centerSnapshot,
      role,
      input,
      now
    );

  const availableOccurrences =
    preview.occurrences.filter(
      (occurrence) => occurrence.available
    );

  const availableDates =
    availableOccurrences.map(
      (occurrence) => occurrence.dateISO
    );

  // ------------------------------------------------
  // COMPROBAR CONFIRMACIÓN DEL ADMINISTRADOR
  // ------------------------------------------------

  if (
    !input.allowPartial &&
    !preview.summary.allAvailable
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Existen fechas no disponibles. Revisa la reserva."
    );
  }

  if (availableDates.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      "No existen fechas disponibles para reservar."
    );
  }

  if (
    JSON.stringify(availableDates) !==
    JSON.stringify(input.acceptedDates)
  ) {
    throw new HttpsError(
      "aborted",
      "La disponibilidad ha cambiado. Revisa y confirma nuevamente las fechas."
    );
  }

  const skippedDates =
    requestedDates.filter(
      (dateISO) =>
        !availableDates.includes(dateISO)
    );

  // ------------------------------------------------
  // PREPARAR SERIE RECURRENTE
  // ------------------------------------------------

  const seriesRef = input.recurrence
    ? centerRef
        .collection("appointmentSeries")
        .doc()
    : null;

  const recurrenceId =
    seriesRef?.id ?? null;

  const timestamp =
    FieldValue.serverTimestamp();

  const appointmentIds: string[] = [];

  // ==================================================
  // A PARTIR DE AQUÍ: SOLO ESCRITURAS
  // ==================================================

  if (seriesRef && input.recurrence) {
    transaction.create(seriesRef, {
      clientId: input.clientId,
      serviceId: input.serviceId,

      startDateISO: input.dateISO,
      startTime: input.startTime,

      intervalWeeks:
        input.recurrence.intervalWeeks,

      end: input.recurrence.end,

      requestedDates,
      createdDates: availableDates,
      skippedDates,

      createdAt: timestamp,
      createdBy: uid,

      updatedAt: timestamp,
      updatedBy: uid,
    });
  }

  // ------------------------------------------------
  // GUARDAR CITAS
  // ------------------------------------------------

  for (const occurrence of availableOccurrences) {
    const appointmentRef = centerRef
      .collection("appointments")
      .doc();

    transaction.create(appointmentRef, {
      clientId: input.clientId,
      patientName,

      serviceId: input.serviceId,
      serviceName: preview.serviceName,

      priceCents: preview.priceCents,
      currency: "EUR",

      dateISO: occurrence.dateISO,
      startTime: occurrence.startTime,
      endTime: occurrence.endTime,

      durationMinutes:
        APPOINTMENT_DURATION_MINUTES,

      timezone: APPOINTMENT_TIMEZONE,

      status: "confirmed",
      source: "admin",

      notes: input.notes,

      recurrenceId,

      clinicalEpisodeId: null,
      clinicalSessionId: null,

      deleted: false,
      deletedAt: null,
      deletedBy: null,

      cancelledAt: null,
      cancelledBy: null,

      createdAt: timestamp,
      createdBy: uid,

      updatedAt: timestamp,
      updatedBy: uid,
    });

    appointmentIds.push(
      appointmentRef.id
    );
  }

  // ------------------------------------------------
  // RESULTADO
  // ------------------------------------------------

  const result: AppointmentCreationResult = {
    success: true,

    appointmentIds,
    recurrenceId,

    createdDates: availableDates,
    skippedDates,

    totalRequested: requestedDates.length,
    totalCreated: availableDates.length,
    totalSkipped: skippedDates.length,
  };

  // ------------------------------------------------
  // REGISTRAR OPERACIÓN COMPLETADA
  // ------------------------------------------------

  transaction.create(operationRef, {
    uid,
    fingerprint,
    result,
    createdAt: timestamp,
  });

  // ------------------------------------------------
  // ACTUALIZAR DISPONIBILIDAD
  // ------------------------------------------------

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return result;
}
