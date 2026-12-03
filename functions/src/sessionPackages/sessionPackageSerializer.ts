import { HttpsError } from "firebase-functions/v2/https";

import {
  Timestamp,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
  validateNullableAppointmentId,
  serializeAppointmentVersion,
} from "../appointments/appointmentDetailsSerializer";

import {
  validatePackageSessions,
  validatePackagePrice,
} from "./sessionPackageValidation";

import {
  SESSION_PACKAGE_CURRENCY,
  MAX_PACKAGE_SESSIONS,
  type SessionPackageStatus,
  type SessionPackageMovementType,
} from "./sessionPackageTypes";

// ==================================================
// TIPOS SERIALIZADOS
// ==================================================

export interface SerializedSessionPackage {
  id: string;
  clientId: string;
  isTest: boolean;

  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;

  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;

  status: SessionPackageStatus;

  purchasedAt: string;

  createdAt: string;
  createdBy: string;

  updatedAt: string;
  updatedBy: string;

  version: string;
}

export interface SerializedSessionPackageMovement {
  id: string;

  packageId: string;
  clientId: string;
  appointmentId: string | null;

  type: SessionPackageMovementType;

  sessions: 1;

  previousBalance: number;
  newBalance: number;

  reason: string;

  reversedMovementId: string | null;

  createdAt: string;
  createdBy: string;
}

// ==================================================
// VALIDAR AUDITORÍA
// ==================================================

function readAuditUserId(
  value: unknown
): string {

  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value
  ) {
    throw new Error(
      "Usuario de auditoría no válido."
    );
  }

  return value;
}

// ==================================================
// VALIDAR FECHAS
// ==================================================

function readTimestamp(
  value: unknown
): Timestamp {

  if (!(value instanceof Timestamp)) {
    throw new Error(
      "Fecha almacenada no válida."
    );
  }

  return value;
}

function compareTimestamps(
  first: Timestamp,
  second: Timestamp
): number {

  if (first.seconds !== second.seconds) {
    return first.seconds - second.seconds;
  }

  return first.nanoseconds - second.nanoseconds;
}

// ==================================================
// VALIDAR SALDOS
// ==================================================

function readBalance(
  value: unknown,
  maximum: number
): number {

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > maximum
  ) {
    throw new Error(
      "Saldo de sesiones no válido."
    );
  }

  return value;
}

// ==================================================
// SERIALIZAR BONO
// ==================================================

export function serializeSessionPackage(
  document: FirebaseFirestore.DocumentSnapshot
): SerializedSessionPackage {

  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "El bono no existe."
      );
    }

    const id =
      validateAppointmentDocumentId(
        document.id
      );

    const clientId =
      validateAppointmentDocumentId(
        data.clientId
      );

    const isTest = data.isTest;

    if (typeof isTest !== "boolean") {
      throw new Error(
        "El indicador de bono de prueba no es válido."
      );
    }

    const totalSessions =
      validatePackageSessions(
        data.totalSessions
      );

    const usedSessions =
      readBalance(
        data.usedSessions,
        totalSessions
      );

    const remainingSessions =
      readBalance(
        data.remainingSessions,
        totalSessions
      );

    if (
      usedSessions + remainingSessions !==
      totalSessions
    ) {
      throw new Error(
        "El saldo del bono es inconsistente."
      );
    }

    const priceCents =
      validatePackagePrice(
        data.priceCents
      );

    if (
      data.currency !== SESSION_PACKAGE_CURRENCY
    ) {
      throw new Error(
        "Moneda no válida."
      );
    }

    const status = data.status;

    if (
      status !== "active" &&
      status !== "exhausted" &&
      status !== "cancelled"
    ) {
      throw new Error(
        "Estado del bono no válido."
      );
    }

    if (
      status === "active" &&
      remainingSessions === 0
    ) {
      throw new Error(
        "Un bono activo debe tener sesiones disponibles."
      );
    }

    if (
      status === "exhausted" &&
      remainingSessions !== 0
    ) {
      throw new Error(
        "Un bono agotado no puede tener sesiones disponibles."
      );
    }

    const purchasedAt =
      readTimestamp(data.purchasedAt);

    const createdAt =
      readTimestamp(data.createdAt);

    const updatedAt =
      readTimestamp(data.updatedAt);

    if (
      compareTimestamps(
        updatedAt,
        createdAt
      ) < 0 ||
      compareTimestamps(
        purchasedAt,
        createdAt
      ) > 0
    ) {
      throw new Error(
        "Las fechas del bono son inconsistentes."
      );
    }

    return {
      id,
      clientId,
      isTest,

      totalSessions,
      usedSessions,
      remainingSessions,

      priceCents,

      currency: SESSION_PACKAGE_CURRENCY,

      status,

      purchasedAt:
        purchasedAt.toDate().toISOString(),

      createdAt:
        createdAt.toDate().toISOString(),

      createdBy:
        readAuditUserId(data.createdBy),

      updatedAt:
        updatedAt.toDate().toISOString(),

      updatedBy:
        readAuditUserId(data.updatedBy),

      version:
        serializeAppointmentVersion(updatedAt),
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe un bono almacenado cuyos datos no son válidos."
    );
  }
}

// ==================================================
// SERIALIZAR MOVIMIENTO
// ==================================================

export function serializeSessionPackageMovement(
  document: FirebaseFirestore.DocumentSnapshot
): SerializedSessionPackageMovement {

  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "El movimiento no existe."
      );
    }

    const id =
      validateAppointmentDocumentId(
        document.id
      );

    const packageId =
      validateAppointmentDocumentId(
        data.packageId
      );

    const clientId =
      validateAppointmentDocumentId(
        data.clientId
      );

    const appointmentId =
      validateNullableAppointmentId(
        data.appointmentId
      );

    const reversedMovementId =
      validateNullableAppointmentId(
        data.reversedMovementId
      );

    const type = data.type;

    if (
      type !== "consume" &&
      type !== "refund"
    ) {
      throw new Error(
        "Tipo de movimiento no válido."
      );
    }

    if (data.sessions !== 1) {
      throw new Error(
        "Cada movimiento debe afectar a una sesión."
      );
    }

    const previousBalance =
      readBalance(
        data.previousBalance,
        MAX_PACKAGE_SESSIONS
      );

    const newBalance =
      readBalance(
        data.newBalance,
        MAX_PACKAGE_SESSIONS
      );

    if (
      type === "consume" &&
      (
        newBalance !== previousBalance - 1 ||
        reversedMovementId !== null
      )
    ) {
      throw new Error(
        "Consumo de sesión inconsistente."
      );
    }

    if (
      type === "refund" &&
      (
        newBalance !== previousBalance + 1 ||
        reversedMovementId === null ||
        reversedMovementId === id
      )
    ) {
      throw new Error(
        "Devolución de sesión inconsistente."
      );
    }

    const reason = data.reason;

    if (
      typeof reason !== "string" ||
      reason.trim().length === 0 ||
      reason.length > 1000
    ) {
      throw new Error(
        "Motivo del movimiento no válido."
      );
    }

    return {
      id,
      packageId,
      clientId,
      appointmentId,

      type,
      sessions: 1,

      previousBalance,
      newBalance,

      reason: reason.trim(),

      reversedMovementId,

      createdAt:
        readTimestamp(
          data.createdAt
        ).toDate().toISOString(),

      createdBy:
        readAuditUserId(
          data.createdBy
        ),
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe un movimiento de bono cuyos datos no son válidos."
    );
  }
}
