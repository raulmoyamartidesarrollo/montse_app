import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentDeleteInput {
  appointmentId: string;
}

export interface AppointmentDeleteResult {
  success: true;
  appointmentId: string;
  deleted: true;
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentDeleteInput(
  value: unknown
): AppointmentDeleteInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de eliminación no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  if (
    Object.keys(input).length !== 1 ||
    !Object.prototype.hasOwnProperty.call(
      input,
      "appointmentId"
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La petición contiene campos no permitidos."
    );
  }

  return {
    appointmentId:
      validateAppointmentDocumentId(
        input.appointmentId
      ),
  };
}

// ==================================================
// ELIMINAR CITA
// ==================================================

export async function deleteAppointment(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentDeleteInput
): Promise<AppointmentDeleteResult> {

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
  // RECUPERAR CITA
  // ------------------------------------------------

  const appointmentRef = centerRef
    .collection("appointments")
    .doc(input.appointmentId);

  const appointmentSnapshot =
    await transaction.get(appointmentRef);

  if (!appointmentSnapshot.exists) {
    throw new HttpsError(
      "not-found",
      "La cita no existe o no está disponible."
    );
  }

  const storedAppointment =
    appointmentSnapshot.data();

  const clientId =
    validateAppointmentDocumentId(
      storedAppointment?.clientId
    );

  // ------------------------------------------------
  // COMPROBAR ACCESO AL PACIENTE
  // ------------------------------------------------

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

  const appointment =
    serializeFullCenterAppointment(
      appointmentSnapshot
    );

  // ------------------------------------------------
  // EVITAR ELIMINACIONES DUPLICADAS
  // ------------------------------------------------

  if (appointment.deleted) {
    return {
      success: true,
      appointmentId: input.appointmentId,
      deleted: true,
    };
  }

  // ------------------------------------------------
  // PROTEGER CITAS REALIZADAS
  // ------------------------------------------------

  if (
    appointment.status === "completed" ||
    appointment.status === "in_progress" ||
    appointment.status === "no_show"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede eliminar una cita con actividad registrada."
    );
  }

  // ------------------------------------------------
  // PROTEGER CONSUMOS DE BONOS
  // ------------------------------------------------

  if (
    storedAppointment?.sessionPackageUsage !== undefined &&
    storedAppointment?.sessionPackageUsage !== null
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede eliminar una cita con una sesión de bono descontada."
    );
  }

  // ------------------------------------------------
  // PROTEGER VINCULACIONES CLÍNICAS
  // ------------------------------------------------

  if (
    appointment.clinicalEpisodeId !== null ||
    appointment.clinicalSessionId !== null
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede eliminar una cita vinculada al historial clínico."
    );
  }

  // ------------------------------------------------
  // ELIMINACIÓN LÓGICA
  // ------------------------------------------------

  const timestamp =
    FieldValue.serverTimestamp();

  transaction.update(appointmentRef, {
    deleted: true,

    deletedAt: timestamp,
    deletedBy: uid,

    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // ACTUALIZAR DISPONIBILIDAD
  // ------------------------------------------------

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return {
    success: true,
    appointmentId: input.appointmentId,
    deleted: true,
  };
}
