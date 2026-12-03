import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

import {
  SESSION_PACKAGE_MOVEMENTS_COLLECTION,
  readPatientSessionPackages,
  requireAvailableSessionPackage,
} from "./sessionPackageRepository";

// ==================================================
// TIPOS
// ==================================================

export interface ConsumeSessionPackageInput {
  clientId: string;
  appointmentId: string;
  reason: string;
}

export interface SessionPackageConsumptionResult {
  packageId: string;
  movementId: string;

  previousBalance: number;
  newBalance: number;

  consumedAt: FieldValue;
  consumedBy: string;
}

// ==================================================
// CONSUMIR UNA SESIÓN MEDIANTE FIFO
// ==================================================

/**
 * El acceso al paciente y a la cita debe comprobarse
 * antes de invocar esta función.
 *
 * El llamador debe haber comprobado que la cita
 * no tiene ya un consumo asociado.
 *
 * Todas las lecturas adicionales del llamador
 * deben completarse antes de invocar este módulo.
 *
 * No registra ingresos económicos adicionales.
 */
export async function consumePatientSessionPackage(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  uid: string,
  input: ConsumeSessionPackageInput
): Promise<SessionPackageConsumptionResult> {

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

  if (
    typeof uid !== "string" ||
    uid.length === 0 ||
    uid.length > 128 ||
    uid.trim() !== uid
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El usuario del consumo no es válido."
    );
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 300
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El motivo del consumo no es válido."
    );
  }

  const reason = input.reason.trim();

  // ------------------------------------------------
  // RECUPERAR BONOS DEL PACIENTE
  // ------------------------------------------------

  const records =
    await readPatientSessionPackages(
      transaction,
      centerRef,
      clientId
    );

  // ------------------------------------------------
  // SELECCIONAR BONO FIFO
  // ------------------------------------------------

  const selected =
    requireAvailableSessionPackage(
      records
    );

  const sessionPackage = selected.data;

  // ------------------------------------------------
  // CALCULAR NUEVO SALDO
  // ------------------------------------------------

  const previousBalance =
    sessionPackage.remainingSessions;

  const newBalance =
    previousBalance - 1;

  const newUsedSessions =
    sessionPackage.usedSessions + 1;

  if (
    newBalance < 0 ||
    newUsedSessions >
      sessionPackage.totalSessions ||
    newUsedSessions + newBalance !==
      sessionPackage.totalSessions
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El saldo del bono no es válido."
    );
  }

  const newStatus =
    newBalance === 0
      ? "exhausted"
      : "active";

  // ------------------------------------------------
  // PREPARAR MOVIMIENTO
  // ------------------------------------------------

  const movementRef = centerRef
    .collection(
      SESSION_PACKAGE_MOVEMENTS_COLLECTION
    )
    .doc();

  const timestamp =
    FieldValue.serverTimestamp();

  // ------------------------------------------------
  // ACTUALIZAR BONO
  // ------------------------------------------------

  transaction.update(selected.ref, {
    usedSessions: newUsedSessions,

    remainingSessions: newBalance,

    status: newStatus,

    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // REGISTRAR MOVIMIENTO
  // ------------------------------------------------

  transaction.create(movementRef, {
    packageId: sessionPackage.id,

    clientId,
    appointmentId,

    type: "consume",

    sessions: 1,

    previousBalance,
    newBalance,

    reason,

    reversedMovementId: null,

    createdAt: timestamp,
    createdBy: uid,
  });

  // ------------------------------------------------
  // DEVOLVER REFERENCIA DEL CONSUMO
  // ------------------------------------------------

  return {
    packageId: sessionPackage.id,

    movementId: movementRef.id,

    previousBalance,
    newBalance,

    consumedAt: timestamp,
    consumedBy: uid,
  };
}
