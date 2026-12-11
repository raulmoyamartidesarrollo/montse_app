import { HttpsError } from "firebase-functions/v2/https";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  readSessionPackageAccess,
} from "../sessionPackages/sessionPackageAccess";

import {
  refundPatientSessionPackage,
} from "../sessionPackages/sessionPackageRefund";

import {
  type RefundAppointmentSessionPackageInput,
  type RefundAppointmentSessionPackageResult,
} from "../sessionPackages/sessionPackageTypes";

// ==================================================
// DEVOLVER UNA SESIÓN ASOCIADA A UNA CITA
// ==================================================

export async function refundAppointmentSessionPackage(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: RefundAppointmentSessionPackageInput
): Promise<RefundAppointmentSessionPackageResult> {

  // ------------------------------------------------
  // RECUPERAR CITA
  // ------------------------------------------------

  const availabilityLock =
    await readCenterAvailabilityLock(
      transaction,
      centerRef
    );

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
  // COMPROBAR PERMISOS
  // ------------------------------------------------

  await readSessionPackageAccess(
    transaction,
    centerRef,
    userRef,
    uid,
    centerId,
    clientId
  );

  // ------------------------------------------------
  // VALIDAR CITA ALMACENADA
  // ------------------------------------------------

  const appointment =
    serializeFullCenterAppointment(
      appointmentSnapshot
    );

  if (appointment.deleted) {
    throw new HttpsError(
      "failed-precondition",
      "La cita ha sido eliminada."
    );
  }

  // ------------------------------------------------
  // COMPROBAR ESTADO
  // ------------------------------------------------

  if (
    appointment.status !== "completed" &&
    appointment.status !== "cancelled" &&
    appointment.status !== "no_show"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El estado de la cita no permite devolver sesiones."
    );
  }

  // ------------------------------------------------
  // RECUPERAR CONSUMO ORIGINAL
  // ------------------------------------------------

  const usage =
    appointment.sessionPackageUsage;

  if (usage === null) {
    throw new HttpsError(
      "failed-precondition",
      "La cita no tiene ninguna sesión de bono descontada."
    );
  }

  if (
    usage.movementId !== input.expectedMovementId
  ) {
    throw new HttpsError(
      "aborted",
      "El consumo de la cita ha cambiado. Actualiza la agenda."
    );
  }

  // ------------------------------------------------
  // IDEMPOTENCIA
  // ------------------------------------------------

  if (usage.refund !== null) {

    if (
      usage.refund.reason !== input.reason ||
      usage.refund.refundedBy !== uid
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Esta sesión ya ha sido devuelta al bono."
      );
    }

    return {
      success: true,

      appointmentId: appointment.id,

      packageId: usage.packageId,

      originalMovementId:
        usage.movementId,

      refundMovementId:
        usage.refund.movementId,

      alreadyRefunded: true,
    };
  }

  // ------------------------------------------------
  // CONTROL DE CONCURRENCIA
  // ------------------------------------------------

  if (
    appointment.version !== input.expectedVersion
  ) {
    throw new HttpsError(
      "aborted",
      "La cita ha sido modificada desde que la abriste. Actualiza la agenda antes de continuar."
    );
  }

  // ------------------------------------------------
  // DEVOLVER SESIÓN AL BONO ORIGINAL
  // ------------------------------------------------

  const refund =
    await refundPatientSessionPackage(
      transaction,
      centerRef,
      uid,
      {
        clientId,

        appointmentId: appointment.id,

        packageId: usage.packageId,

        movementId: usage.movementId,

        reason: input.reason,
      }
    );

  // ------------------------------------------------
  // ACTUALIZAR AUDITORÍA DE LA CITA
  // ------------------------------------------------

  const timestamp =
    FieldValue.serverTimestamp();

  transaction.update(appointmentRef, {

    "sessionPackageUsage.refund": {
      movementId: refund.refundMovementId,

      refundedAt: refund.refundedAt,
      refundedBy: refund.refundedBy,

      reason: input.reason,
    },

    updatedAt: timestamp,
    updatedBy: uid,
  });

  updateCenterAvailabilityLock(
    transaction,
    availabilityLock,
    uid
  );

  // ------------------------------------------------
  // RESPUESTA
  // ------------------------------------------------

  return {
    success: true,

    appointmentId: appointment.id,

    packageId: refund.packageId,

    originalMovementId:
      refund.originalMovementId,

    refundMovementId:
      refund.refundMovementId,

    alreadyRefunded: false,
  };
}
