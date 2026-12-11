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
  previewAppointmentAvailability,
} from "./appointmentPreview";

import {
  isNewPatientAppointment,
  validateAppointmentBookingPreviewInput,
  type AppointmentBookingPreviewInput,
} from "./appointmentPatientSelection";

import {
  prepareClientCreation,
  writePreparedClient,
  type PreparedClientCreation,
} from "../clients/clientCreation";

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

export type AppointmentCreationInput =
  AppointmentBookingPreviewInput & {
    notes: string;
    requestId: string;
    allowPartial: boolean;
    acceptedDates: string[];
  };

export interface CreatedAppointmentPatient {
  clientId: string;
  linkingCode: string | null;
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

  createdPatient?: CreatedAppointmentPatient;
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
    validateAppointmentBookingPreviewInput(previewInput);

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

  const creatingNewPatient =
    isNewPatientAppointment(input);

  let client:
    FirebaseFirestore.DocumentData | undefined;

  let preparedClient:
    PreparedClientCreation | null = null;

  let clientId = "";

  // ------------------------------------------------
  // PACIENTE Y CONTROL DE OPERACION
  // ------------------------------------------------

  const operationId = hashValue(
    JSON.stringify([uid, input.requestId])
  );

  const operationRef = centerRef
    .collection("appointmentRequests")
    .doc(operationId);

  if (!creatingNewPatient) {
    clientId = input.clientId;
  }

  // Ambas lecturas son independientes y se realizan
  // dentro de la misma transaccion de escritura.

  const [
    clientSnapshot,
    operationSnapshot,
  ] = await Promise.all([
    creatingNewPatient
      ? Promise.resolve(null)
      : transaction.get(
          centerRef
            .collection("clients")
            .doc(clientId)
        ),

    transaction.get(operationRef),
  ]);

  if (clientSnapshot !== null) {

    client = clientSnapshot.data();

    assertFullAppointmentAccess(
      role,
      clientSnapshot.exists,
      client
    );
  }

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

    const previousResult =
      operation.result as AppointmentCreationResult;

    if (creatingNewPatient) {

      const previousClientId =
        previousResult.createdPatient?.clientId;

      if (!previousClientId) {
        throw new HttpsError(
          "failed-precondition",
          "No se ha encontrado el paciente de la operación anterior."
        );
      }

      validateAppointmentDocumentId(
        previousClientId
      );

      const previousClientSnapshot =
        await transaction.get(
          centerRef
            .collection("clients")
            .doc(previousClientId)
        );

      assertFullAppointmentAccess(
        role,
        previousClientSnapshot.exists,
        previousClientSnapshot.data()
      );

      return {
        ...previousResult,

        createdPatient: {
          clientId: previousClientId,
          linkingCode: null,
        },
      };
    }

    return previousResult;
  }

  // ------------------------------------------------
  // VALIDAR NOMBRE DEL PACIENTE
  // ------------------------------------------------

  if (creatingNewPatient) {

    preparedClient =
      await prepareClientCreation(
        transaction,
        centerRef,
        uid,
        centerId,
        userSnapshot.data(),
        centerSnapshot.data(),
        input.newClient,
        "quick"
      );

    clientId = preparedClient.clientRef.id;
    client = preparedClient.input;
  }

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

  // El paciente existente ya se ha recuperado
  // y autorizado dentro de esta transaccion.
  // Conservamos la validacion de paciente inactivo
  // sin realizar una segunda lectura de Firestore.

  if (
    !creatingNewPatient &&
    client?.status === "inactive"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El paciente está inactivo."
    );
  }

  const preview =
    await previewAppointmentAvailability(
      transaction,
      centerRef,
      centerSnapshot,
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

  const createdPatient = preparedClient
    ? writePreparedClient(
        transaction,
        preparedClient
      )
    : null;

  if (seriesRef && input.recurrence) {
    transaction.create(seriesRef, {
      clientId,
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
      clientId,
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

    ...(createdPatient
      ? {
          createdPatient: {
            clientId: createdPatient.clientId,
            linkingCode: null,
          },
        }
      : {}),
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

  if (createdPatient) {
    return {
      ...result,

      createdPatient: {
        clientId: createdPatient.clientId,
        linkingCode: createdPatient.linkingCode,
      },
    };
  }

  return result;
}
