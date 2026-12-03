import { createHash } from "node:crypto";

import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  MAX_APPOINTMENTS_PER_SERIES,
} from "./appointmentValidation";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  validateAppointmentSeriesPreviewInput,
  previewAppointmentSeries,
  type AppointmentSeriesPreviewInput,
} from "./appointmentSeries";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentSeriesUpdateInput
  extends AppointmentSeriesPreviewInput {

  allowPartial: boolean;
  previewFingerprint: string;
  acceptedAppointmentIds: string[];
  requestId: string;
}

export interface AppointmentSeriesUpdateResult {
  success: true;
  recurrenceId: string;

  updatedAppointmentIds: string[];
  skippedAppointmentIds: string[];

  totalRequested: number;
  totalUpdated: number;
  totalSkipped: number;
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentSeriesUpdateInput(
  value: unknown
): AppointmentSeriesUpdateInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de modificación no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  const {
    allowPartial,
    previewFingerprint,
    acceptedAppointmentIds,
    requestId,
    ...previewInput
  } = input;

  const preview =
    validateAppointmentSeriesPreviewInput(
      previewInput
    );

  if (
    typeof allowPartial !== "boolean" ||
    typeof previewFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(previewFingerprint) ||
    !Array.isArray(acceptedAppointmentIds) ||
    acceptedAppointmentIds.length === 0 ||
    acceptedAppointmentIds.length >
      MAX_APPOINTMENTS_PER_SERIES
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La confirmación de las citas no es válida."
    );
  }

  const ids = acceptedAppointmentIds.map(
    validateAppointmentDocumentId
  );

  if (new Set(ids).size !== ids.length) {
    throw new HttpsError(
      "invalid-argument",
      "Existen citas duplicadas en la confirmación."
    );
  }

  return {
    ...preview,

    allowPartial,

    previewFingerprint,

    acceptedAppointmentIds:
      ids.sort(),

    requestId:
      validateAppointmentDocumentId(
        requestId
      ),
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

// ==================================================
// MODIFICAR SERIE
// ==================================================

export async function updateAppointmentSeries(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentSeriesUpdateInput
): Promise<AppointmentSeriesUpdateResult> {

  // ------------------------------------------------
  // BLOQUEO COMPARTIDO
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
  // COMPROBAR ACCESO A LA CITA ORIGINAL
  // ------------------------------------------------

  const selectedSnapshot =
    await transaction.get(
      centerRef
        .collection("appointments")
        .doc(input.appointmentId)
    );

  if (!selectedSnapshot.exists) {
    throw new HttpsError(
      "not-found",
      "La cita no existe."
    );
  }

  const clientId =
    validateAppointmentDocumentId(
      selectedSnapshot.data()?.clientId
    );

  const clientSnapshot =
    await transaction.get(
      centerRef
        .collection("clients")
        .doc(clientId)
    );

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    clientSnapshot.data()
  );

  const selected =
    serializeFullCenterAppointment(
      selectedSnapshot
    );

  // ------------------------------------------------
  // CONTROL DE OPERACIONES DUPLICADAS
  // ------------------------------------------------

  const operationId = hashValue(
    JSON.stringify([
      "series-update",
      uid,
      input.requestId,
    ])
  );

  const operationRef = centerRef
    .collection("appointmentRequests")
    .doc(operationId);

  const operationSnapshot =
    await transaction.get(operationRef);

  const fingerprint = hashValue(
    JSON.stringify(input)
  );

  if (operationSnapshot.exists) {
    const operation =
      operationSnapshot.data();

    if (
      operation?.uid !== uid ||
      operation?.fingerprint !== fingerprint
    ) {
      throw new HttpsError(
        "already-exists",
        "El identificador de operación ya está en uso."
      );
    }

    if (
      operation.result?.success !== true ||
      operation.result?.recurrenceId !==
        selected.recurrenceId
    ) {
      throw new HttpsError(
        "failed-precondition",
        "La operación anterior no es válida."
      );
    }

    return operation.result as
      AppointmentSeriesUpdateResult;
  }

  // ------------------------------------------------
  // RECALCULAR DISPONIBILIDAD
  // ------------------------------------------------

  const preview =
    await previewAppointmentSeries(
      transaction,
      centerRef,
      centerSnapshot,
      role,
      input
    );

  if (
    preview.previewFingerprint !==
    input.previewFingerprint
  ) {
    throw new HttpsError(
      "aborted",
      "La serie ha cambiado. Revisa nuevamente las fechas y confirma la modificación."
    );
  }

  const availableOccurrences =
    preview.occurrences.filter(
      (item) => item.available
    );

  const availableIds =
    availableOccurrences
      .map((item) => item.appointmentId)
      .sort();

  if (
    !input.allowPartial &&
    !preview.summary.allAvailable
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Existen conflictos en la modificación."
    );
  }

  if (availableIds.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      "No existen citas disponibles para modificar."
    );
  }

  if (
    JSON.stringify(availableIds) !==
    JSON.stringify(
      input.acceptedAppointmentIds
    )
  ) {
    throw new HttpsError(
      "aborted",
      "La disponibilidad ha cambiado. Revisa nuevamente las citas."
    );
  }

  // ------------------------------------------------
  // RECUPERAR SERVICIO
  // ------------------------------------------------

  const serviceSnapshot =
    await transaction.get(
      centerRef
        .collection("services")
        .doc(input.serviceId)
    );

  const service =
    serviceSnapshot.data();

  if (!serviceSnapshot.exists || !service) {
    throw new HttpsError(
      "failed-precondition",
      "El servicio no está disponible."
    );
  }

  // ------------------------------------------------
  // RECUPERAR CITAS QUE SE MODIFICARÁN
  // ------------------------------------------------

  const snapshots = await Promise.all(
    availableOccurrences.map((item) =>
      transaction.get(
        centerRef
          .collection("appointments")
          .doc(item.appointmentId)
      )
    )
  );

  const appointments = snapshots.map(
    (snapshot) =>
      serializeFullCenterAppointment(snapshot)
  );

  const skippedIds = preview.occurrences
    .filter((item) => !item.available)
    .map((item) => item.appointmentId);

  const timestamp =
    FieldValue.serverTimestamp();

  // ==================================================
  // A PARTIR DE AQUÍ: SOLO ESCRITURAS
  // ==================================================

  for (
    let index = 0;
    index < availableOccurrences.length;
    index++
  ) {
    const occurrence =
      availableOccurrences[index];

    const appointment =
      appointments[index];

    const serviceChanged =
      appointment.serviceId !==
      input.serviceId;

    transaction.update(
      snapshots[index].ref,
      {
        serviceId: input.serviceId,

        serviceName: serviceChanged
          ? service.name.trim()
          : appointment.serviceName,

        priceCents: serviceChanged
          ? service.priceCents
          : appointment.priceCents,

        dateISO: occurrence.dateISO,
        startTime: occurrence.startTime,
        endTime: occurrence.endTime,

        notes: input.notes,

        updatedAt: timestamp,
        updatedBy: uid,
      }
    );
  }

  // ------------------------------------------------
  // AUDITORÍA DE LA SERIE
  // ------------------------------------------------

  const seriesRef = centerRef
    .collection("appointmentSeries")
    .doc(preview.recurrenceId);

  transaction.update(seriesRef, {
    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // RESULTADO
  // ------------------------------------------------

  const result: AppointmentSeriesUpdateResult = {
    success: true,

    recurrenceId:
      preview.recurrenceId,

    updatedAppointmentIds:
      availableIds,

    skippedAppointmentIds:
      skippedIds,

    totalRequested:
      preview.occurrences.length,

    totalUpdated:
      availableIds.length,

    totalSkipped:
      skippedIds.length,
  };

  transaction.create(operationRef, {
    uid,
    fingerprint,
    result,
    createdAt: timestamp,
  });

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return result;
}
