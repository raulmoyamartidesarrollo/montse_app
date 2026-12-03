import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

import {
  SESSION_PACKAGES_COLLECTION,
  SESSION_PACKAGE_MOVEMENTS_COLLECTION,
} from "./sessionPackageRepository";

import {
  serializeSessionPackage,
  serializeSessionPackageMovement,
} from "./sessionPackageSerializer";

// ==================================================
// TIPOS
// ==================================================

export interface RefundSessionPackageInput {
  clientId: string;
  appointmentId: string;

  packageId: string;
  movementId: string;

  reason: string;
}

export interface SessionPackageRefundResult {
  packageId: string;

  originalMovementId: string;
  refundMovementId: string;

  previousBalance: number;
  newBalance: number;

  refundedAt: FieldValue;
  refundedBy: string;
}

// ==================================================
// DEVOLVER UNA SESIÓN AL BONO ORIGINAL
// ==================================================

/**
 * El llamador debe comprobar previamente:
 *
 * - Permisos de acceso al paciente.
 * - Permisos de acceso a la cita.
 * - Versión actual de la cita.
 * - Consumo asociado a la cita.
 *
 * Todas las lecturas adicionales del llamador
 * deben completarse antes de invocar este módulo.
 *
 * No modifica ingresos económicos.
 */
export async function refundPatientSessionPackage(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  uid: string,
  input: RefundSessionPackageInput
): Promise<SessionPackageRefundResult> {

  // ------------------------------------------------
  // VALIDAR DATOS
  // ------------------------------------------------

  const clientId =
    validateAppointmentDocumentId(
      input.clientId
    );

  const appointmentId =
    validateAppointmentDocumentId(
      input.appointmentId
    );

  const packageId =
    validateAppointmentDocumentId(
      input.packageId
    );

  const movementId =
    validateAppointmentDocumentId(
      input.movementId
    );

  if (
    typeof uid !== "string" ||
    uid.length === 0 ||
    uid.length > 128 ||
    uid.trim() !== uid
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El usuario de la devolución no es válido."
    );
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 300
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Debes indicar un motivo de devolución válido."
    );
  }

  const reason = input.reason.trim();

  // ------------------------------------------------
  // REFERENCIAS
  // ------------------------------------------------

  const packageRef = centerRef
    .collection(SESSION_PACKAGES_COLLECTION)
    .doc(packageId);

  const movementsCollection = centerRef
    .collection(
      SESSION_PACKAGE_MOVEMENTS_COLLECTION
    );

  const originalMovementRef =
    movementsCollection.doc(movementId);

  const previousRefundQuery =
    movementsCollection
      .where(
        "reversedMovementId",
        "==",
        movementId
      )
      .limit(1);

  // ------------------------------------------------
  // RECUPERAR DATOS
  // ------------------------------------------------

  const [
    packageSnapshot,
    movementSnapshot,
    previousRefundSnapshot,
  ] = await Promise.all([
    transaction.get(packageRef),
    transaction.get(originalMovementRef),
    transaction.get(previousRefundQuery),
  ]);

  if (
    !packageSnapshot.exists ||
    !movementSnapshot.exists
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se encuentra el bono o el consumo original."
    );
  }

  const sessionPackage =
    serializeSessionPackage(
      packageSnapshot
    );

  const originalMovement =
    serializeSessionPackageMovement(
      movementSnapshot
    );

  // ------------------------------------------------
  // COMPROBAR TITULARIDAD
  // ------------------------------------------------

  if (
    sessionPackage.clientId !== clientId ||
    originalMovement.clientId !== clientId ||
    originalMovement.packageId !== packageId ||
    originalMovement.appointmentId !== appointmentId
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El consumo no pertenece al bono o a la cita indicada."
    );
  }

  // ------------------------------------------------
  // COMPROBAR MOVIMIENTO ORIGINAL
  // ------------------------------------------------

  if (
    originalMovement.type !== "consume" ||
    originalMovement.sessions !== 1 ||
    originalMovement.reversedMovementId !== null
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El movimiento original no es un consumo válido."
    );
  }

  // ------------------------------------------------
  // EVITAR DEVOLUCIONES DUPLICADAS
  // ------------------------------------------------

  if (!previousRefundSnapshot.empty) {
    throw new HttpsError(
      "failed-precondition",
      "Esta sesión ya ha sido devuelta al bono."
    );
  }

  // ------------------------------------------------
  // PROTEGER BONOS CANCELADOS
  // ------------------------------------------------

  if (sessionPackage.status === "cancelled") {
    throw new HttpsError(
      "failed-precondition",
      "No se pueden devolver sesiones a un bono cancelado."
    );
  }

  // ------------------------------------------------
  // CALCULAR NUEVO SALDO
  // ------------------------------------------------

  const previousBalance =
    sessionPackage.remainingSessions;

  const newBalance =
    previousBalance + 1;

  const newUsedSessions =
    sessionPackage.usedSessions - 1;

  if (
    newUsedSessions < 0 ||
    newBalance > sessionPackage.totalSessions ||
    newUsedSessions + newBalance !==
      sessionPackage.totalSessions
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La devolución produciría un saldo de bono no válido."
    );
  }

  // ------------------------------------------------
  // PREPARAR MOVIMIENTO DE DEVOLUCIÓN
  // ------------------------------------------------

  const refundMovementRef =
    movementsCollection.doc();

  const timestamp =
    FieldValue.serverTimestamp();

  // ------------------------------------------------
  // ACTUALIZAR BONO ORIGINAL
  // ------------------------------------------------

  transaction.update(packageRef, {
    usedSessions: newUsedSessions,

    remainingSessions: newBalance,

    // Recuperar una sesión reactiva un bono agotado.
    status: "active",

    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // REGISTRAR DEVOLUCIÓN
  // ------------------------------------------------

  transaction.create(refundMovementRef, {
    packageId,
    clientId,
    appointmentId,

    type: "refund",

    sessions: 1,

    previousBalance,
    newBalance,

    reason,

    reversedMovementId: movementId,

    createdAt: timestamp,
    createdBy: uid,
  });

  // ------------------------------------------------
  // DEVOLVER RESULTADO
  // ------------------------------------------------

  return {
    packageId,

    originalMovementId: movementId,
    refundMovementId: refundMovementRef.id,

    previousBalance,
    newBalance,

    refundedAt: timestamp,
    refundedBy: uid,
  };
}
