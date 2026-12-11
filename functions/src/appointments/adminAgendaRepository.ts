import {
  HttpsError,
} from "firebase-functions/v2/https";

import {
  type AppointmentDateQuery,
  validateAppointmentDateQuery,
} from "./appointmentQuery";

import type {
  AppointmentManagementRole,
} from "./appointmentAccess";

import {
  readCenterAppointmentDocuments,
  serializeCenterAppointmentDocuments,
  MAX_APPOINTMENT_QUERY_DOCUMENTS,
} from "./appointmentDetailsRepository";

import {
  readCenterAvailabilityData,
  type CenterAvailabilityData,
} from "./appointmentRepository";

import type {
  CenterAgendaAppointment,
} from "./appointmentDetailsSerializer";

// ==================================================
// TIPOS
// ==================================================

export interface AdminAgendaData {
  appointments: CenterAgendaAppointment[];
  availabilityData: CenterAvailabilityData;
}

// ==================================================
// CONSULTA UNIFICADA DE AGENDA
// ==================================================

/**
 * Recupera citas y disponibilidad dentro de una
 * unica transaccion y reutiliza los documentos.
 *
 * El llamador debe resolver previamente los
 * permisos de citas y horarios.
 *
 * No realiza escrituras en Firestore.
 */
export async function readAdminAgendaData(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  input: AppointmentDateQuery
): Promise<AdminAgendaData> {

  if (
    role !== "owner" &&
    role !== "developer"
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar la agenda."
    );
  }

  const query =
    validateAppointmentDateQuery(input);

  if (
    !centerSnapshot.exists ||
    !centerSnapshot.data() ||
    centerSnapshot.ref.path !== centerRef.path
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El centro no esta disponible."
    );
  }

  const documents =
    await readCenterAppointmentDocuments(
      transaction,
      centerRef,
      query
    );

  const [
    appointments,
    availabilityData,
  ] = await Promise.all([

    serializeCenterAppointmentDocuments(
      transaction,
      centerRef,
      role,
      documents
    ),

    readCenterAvailabilityData(
      transaction,
      centerRef,
      centerSnapshot,
      query,
      {
        maxAppointmentDocuments:
          MAX_APPOINTMENT_QUERY_DOCUMENTS,

        appointmentDocuments:
          documents,
      }
    ),
  ]);

  return {
    appointments,
    availabilityData,
  };
}
