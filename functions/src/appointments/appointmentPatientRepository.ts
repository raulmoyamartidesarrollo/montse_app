import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldPath,
} from "firebase-admin/firestore";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  serializeFullCenterAppointment,
  type FullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  validatePatientAppointmentQuery,
  type PatientAppointmentCursor,
  type PatientAppointmentView,
} from "./appointmentPatientQuery";

import {
  classifyPatientAppointment,
  getPatientAppointmentReferenceTime,
} from "./appointmentPatientClassification";

// ==================================================
// CONSTANTES
// ==================================================

export const PATIENT_APPOINTMENT_SCAN_BATCH_SIZE = 50;

export const MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS = 250;

// ==================================================
// RESPUESTA
// ==================================================

export interface GetPatientAppointmentsResult {
  success: true;

  clientId: string;

  view: PatientAppointmentView;

  timezone: "Europe/Madrid";

  appointments: FullCenterAppointment[];

  hasMore: boolean;

  nextCursor: PatientAppointmentCursor | null;
}

// ==================================================
// CONSTRUIR CURSOR
// ==================================================

function createCursor(
  appointment: FullCenterAppointment
): PatientAppointmentCursor {

  return {
    appointmentId: appointment.id,
    dateISO: appointment.dateISO,
    startTime: appointment.startTime,
  };
}

// ==================================================
// CONSULTAR CITAS DEL PACIENTE
// ==================================================

export async function getPatientAppointments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  rawInput: unknown,
  now: Date = new Date()
): Promise<GetPatientAppointmentsResult> {

  const input =
    validatePatientAppointmentQuery(rawInput);

  const reference =
    getPatientAppointmentReferenceTime(now);

  // ------------------------------------------------
  // VALIDAR REFERENCIAS
  // ------------------------------------------------

  if (
    centerRef.path !== `centers/${centerId}` ||
    userRef.path !== `users/${uid}`
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar estas citas."
    );
  }

  // ------------------------------------------------
  // COMPROBAR PERMISOS
  // ------------------------------------------------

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

  const clientRef = centerRef
    .collection("clients")
    .doc(input.clientId);

  const clientSnapshot =
    await transaction.get(clientRef);

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    clientSnapshot.data()
  );

  // ------------------------------------------------
  // PREPARAR CONSULTA
  // ------------------------------------------------

  const collection =
    centerRef.collection("appointments");

  const direction =
    input.view === "upcoming"
      ? "asc"
      : "desc";

  const baseQuery = collection
    .where(
      "clientId",
      "==",
      input.clientId
    )
    .orderBy(
      "dateISO",
      direction
    )
    .orderBy(
      "startTime",
      direction
    )
    .orderBy(
      FieldPath.documentId(),
      direction
    );

  // ------------------------------------------------
  // VALIDAR CURSOR
  // ------------------------------------------------

  let scanCursor:
    PatientAppointmentCursor | null =
      input.cursor ?? null;

  if (scanCursor !== null) {

    const cursorSnapshot =
      await transaction.get(
        collection.doc(
          scanCursor.appointmentId
        )
      );

    const cursorData =
      cursorSnapshot.data();

    if (
      !cursorSnapshot.exists ||
      !cursorData ||
      cursorData.clientId !== input.clientId ||
      cursorData.dateISO !== scanCursor.dateISO ||
      cursorData.startTime !== scanCursor.startTime
    ) {
      throw new HttpsError(
        "invalid-argument",
        "El cursor de citas no es válido. Actualiza el historial."
      );
    }
  }

  // ------------------------------------------------
  // RECUPERAR PAGINA
  // ------------------------------------------------

  const appointments:
    FullCenterAppointment[] = [];

  let scannedDocuments = 0;

  let hasMore = false;

  let finished = false;

  while (
    !finished &&
    scannedDocuments <
      MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS
  ) {

    const batchSize = Math.min(
      PATIENT_APPOINTMENT_SCAN_BATCH_SIZE,
      MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS -
        scannedDocuments
    );

    let query = baseQuery;

    if (scanCursor !== null) {

      query = query.startAfter(
        scanCursor.dateISO,
        scanCursor.startTime,
        scanCursor.appointmentId
      );
    }

    const snapshot =
      await transaction.get(
        query.limit(batchSize)
      );

    if (snapshot.docs.length === 0) {

      finished = true;

      break;
    }

    for (const document of snapshot.docs) {

      scannedDocuments += 1;

      const appointment =
        serializeFullCenterAppointment(
          document
        );

      // Defensa adicional frente a datos inconsistentes.

      if (
        appointment.clientId !== input.clientId
      ) {
        throw new HttpsError(
          "failed-precondition",
          "La cita no pertenece al paciente solicitado."
        );
      }

      const view =
        classifyPatientAppointment(
          appointment,
          reference
        );

      // Existe otra cita valida para esta vista.
      // No avanzamos el cursor sobre ella.

      if (
        view === input.view &&
        appointments.length >= input.pageSize
      ) {

        hasMore = true;

        finished = true;

        break;
      }

      // El cursor representa el ultimo documento
      // procesado, aunque no pertenezca a esta vista.

      scanCursor =
        createCursor(appointment);

      if (view === input.view) {

        appointments.push(
          appointment
        );
      }
    }

    if (finished) {
      break;
    }

    if (snapshot.docs.length < batchSize) {

      finished = true;

      break;
    }

    if (
      scannedDocuments >=
        MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS
    ) {

      // Puede haber mas documentos pendientes,
      // aunque esta pagina no contenga citas.

      hasMore = true;

      finished = true;

      break;
    }
  }

  // ------------------------------------------------
  // RESPUESTA
  // ------------------------------------------------

  return {
    success: true,

    clientId: input.clientId,

    view: input.view,

    timezone: "Europe/Madrid",

    appointments,

    hasMore,

    nextCursor:
      hasMore
        ? scanCursor
        : null,
  };
}
