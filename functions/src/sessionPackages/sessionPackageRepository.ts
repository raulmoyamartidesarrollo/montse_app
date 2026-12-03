import { HttpsError } from "firebase-functions/v2/https";

import {
  Timestamp,
} from "firebase-admin/firestore";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

import {
  serializeSessionPackage,
  serializeSessionPackageMovement,
  type SerializedSessionPackage,
  type SerializedSessionPackageMovement,
} from "./sessionPackageSerializer";

// ==================================================
// CONSTANTES
// ==================================================

export const SESSION_PACKAGES_COLLECTION =
  "sessionPackages";

export const SESSION_PACKAGE_MOVEMENTS_COLLECTION =
  "sessionPackageMovements";

// ==================================================
// TIPOS
// ==================================================

export interface SessionPackageRecord {
  ref: FirebaseFirestore.DocumentReference;

  data: SerializedSessionPackage;

  purchasedAt: Timestamp;
}

export interface SessionPackageSummary {
  totalPackages: number;

  activePackages: number;
  exhaustedPackages: number;
  cancelledPackages: number;

  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
}

export interface SessionPackageMovementRecord {
  data: SerializedSessionPackageMovement;

  createdAt: Timestamp;
}

// ==================================================
// COMPARAR FECHAS CON PRECISIÓN COMPLETA
// ==================================================

function compareTimestamps(
  first: Timestamp,
  second: Timestamp
): number {

  if (first.seconds !== second.seconds) {
    return first.seconds - second.seconds;
  }

  return first.nanoseconds - second.nanoseconds;
}

function compareIds(
  first: string,
  second: string
): number {

  if (first === second) {
    return 0;
  }

  return first < second ? -1 : 1;
}

// ==================================================
// ORDENAR BONOS POR FECHA DE COMPRA
// ==================================================

export function sortSessionPackagesFIFO(
  records: readonly SessionPackageRecord[]
): SessionPackageRecord[] {

  return [...records].sort(
    (first, second) => {

      const dateComparison =
        compareTimestamps(
          first.purchasedAt,
          second.purchasedAt
        );

      if (dateComparison !== 0) {
        return dateComparison;
      }

      return compareIds(
        first.data.id,
        second.data.id
      );
    }
  );
}

// ==================================================
// RECUPERAR BONOS DEL PACIENTE
// ==================================================

/**
 * El acceso al paciente debe comprobarse
 * antes de invocar esta función.
 *
 * Todas las lecturas deben realizarse antes
 * de comenzar las escrituras de la transacción.
 */
export async function readPatientSessionPackages(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  clientId: string
): Promise<SessionPackageRecord[]> {

  const validatedClientId =
    validateAppointmentDocumentId(clientId);

  const query = centerRef
    .collection(SESSION_PACKAGES_COLLECTION)
    .where(
      "clientId",
      "==",
      validatedClientId
    );

  const snapshot =
    await transaction.get(query);

  const records =
    snapshot.docs.map((document) => {

      const data =
        serializeSessionPackage(document);

      const purchasedAt =
        document.data().purchasedAt;

      if (
        data.clientId !== validatedClientId ||
        !(purchasedAt instanceof Timestamp)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existe un bono que no pertenece al paciente."
        );
      }

      return {
        ref: document.ref,
        data,
        purchasedAt,
      };
    });

  return sortSessionPackagesFIFO(records);
}

// ==================================================
// CALCULAR RESUMEN DE BONOS
// ==================================================

export function calculateSessionPackageSummary(
  records: readonly SessionPackageRecord[]
): SessionPackageSummary {

  const summary: SessionPackageSummary = {
    totalPackages: records.length,

    activePackages: 0,
    exhaustedPackages: 0,
    cancelledPackages: 0,

    totalSessions: 0,
    usedSessions: 0,
    remainingSessions: 0,
  };

  for (const record of records) {

    const item = record.data;

    if (item.status === "cancelled") {

      summary.cancelledPackages += 1;

      continue;
    }

    if (item.status === "active") {
      summary.activePackages += 1;
    }

    if (item.status === "exhausted") {
      summary.exhaustedPackages += 1;
    }

    summary.totalSessions +=
      item.totalSessions;

    summary.usedSessions +=
      item.usedSessions;

    summary.remainingSessions +=
      item.remainingSessions;
  }

  return summary;
}

// ==================================================
// SELECCIONAR BONO DISPONIBLE MEDIANTE FIFO
// ==================================================

export function selectNextSessionPackage(
  records: readonly SessionPackageRecord[]
): SessionPackageRecord | null {

  const orderedRecords =
    sortSessionPackagesFIFO(records);

  return (
    orderedRecords.find(
      (record) =>
        record.data.status === "active" &&
        record.data.remainingSessions > 0
    ) ?? null
  );
}

// ==================================================
// EXIGIR UN BONO DISPONIBLE
// ==================================================

export function requireAvailableSessionPackage(
  records: readonly SessionPackageRecord[]
): SessionPackageRecord {

  const selected =
    selectNextSessionPackage(records);

  if (selected === null) {
    throw new HttpsError(
      "failed-precondition",
      "El paciente no tiene sesiones de bono disponibles."
    );
  }

  return selected;
}

// ==================================================
// RECUPERAR MOVIMIENTOS DEL PACIENTE
// ==================================================

/**
 * El acceso al paciente debe comprobarse
 * antes de invocar esta función.
 */
export async function readPatientSessionPackageMovements(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  clientId: string
): Promise<SerializedSessionPackageMovement[]> {

  const validatedClientId =
    validateAppointmentDocumentId(clientId);

  const query = centerRef
    .collection(
      SESSION_PACKAGE_MOVEMENTS_COLLECTION
    )
    .where(
      "clientId",
      "==",
      validatedClientId
    );

  const snapshot =
    await transaction.get(query);

  const records: SessionPackageMovementRecord[] =
    snapshot.docs.map((document) => {

      const data =
        serializeSessionPackageMovement(
          document
        );

      const createdAt =
        document.data().createdAt;

      if (
        data.clientId !== validatedClientId ||
        !(createdAt instanceof Timestamp)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existe un movimiento que no pertenece al paciente."
        );
      }

      return {
        data,
        createdAt,
      };
    });

  records.sort((first, second) => {

    const dateComparison =
      compareTimestamps(
        second.createdAt,
        first.createdAt
      );

    if (dateComparison !== 0) {
      return dateComparison;
    }

    return compareIds(
      first.data.id,
      second.data.id
    );
  });

  return records.map(
    (record) => record.data
  );
}
