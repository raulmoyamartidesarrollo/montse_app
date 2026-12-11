import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

// ==================================================
// CONSTANTES
// ==================================================

export const AVAILABILITY_LOCK_COLLECTION =
  "scheduleLocks";

export const AVAILABILITY_LOCK_DOCUMENT =
  "availability";

export const AVAILABILITY_SYNC_COLLECTION =
  "synchronization";

export const AVAILABILITY_SYNC_DOCUMENT =
  "availability";

// ==================================================
// TIPOS
// ==================================================

export interface CenterAvailabilityLock {
  ref: FirebaseFirestore.DocumentReference;

  synchronizationRef:
    FirebaseFirestore.DocumentReference;

  revision: number;
}

// ==================================================
// REFERENCIA AL DOCUMENTO DE CONTROL
// ==================================================

export function getCenterAvailabilityLockRef(
  centerRef: FirebaseFirestore.DocumentReference
): FirebaseFirestore.DocumentReference {
  return centerRef
    .collection(AVAILABILITY_LOCK_COLLECTION)
    .doc(AVAILABILITY_LOCK_DOCUMENT);
}

// ==================================================
// REFERENCIA DE SINCRONIZACION
// ==================================================

export function getCenterAvailabilitySyncRef(
  centerRef: FirebaseFirestore.DocumentReference
): FirebaseFirestore.DocumentReference {

  return centerRef
    .collection(AVAILABILITY_SYNC_COLLECTION)
    .doc(AVAILABILITY_SYNC_DOCUMENT);
}

// ==================================================
// VALIDAR REVISIÓN ALMACENADA
// ==================================================

export function validateAvailabilityLockRevision(
  exists: boolean,
  data: unknown
): number {
  // El documento todavía no existe.
  // Se creará con revisión 1 en la primera escritura.

  if (!exists) {
    return 0;
  }

  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El control de disponibilidad del centro no es válido."
    );
  }

  const revision = (
    data as Record<string, unknown>
  ).revision;

  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    revision >= Number.MAX_SAFE_INTEGER
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La revisión de disponibilidad del centro no es válida."
    );
  }

  return revision;
}

// ==================================================
// LEER BLOQUEO COMPARTIDO
// ==================================================

/**
 * Debe ejecutarse dentro de la transacción y antes
 * de cualquier escritura.
 *
 * Todas las operaciones que modifican disponibilidad
 * deben leer el mismo documento.
 */
export async function readCenterAvailabilityLock(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference
): Promise<CenterAvailabilityLock> {
  const ref =
    getCenterAvailabilityLockRef(centerRef);

  const snapshot =
    await transaction.get(ref);

  const revision =
    validateAvailabilityLockRevision(
      snapshot.exists,
      snapshot.data()
    );

  return {
    ref,

    synchronizationRef:
      getCenterAvailabilitySyncRef(centerRef),

    revision,
  };
}

// ==================================================
// ACTUALIZAR BLOQUEO COMPARTIDO
// ==================================================

/**
 * Actualiza la revisión dentro de la misma
 * transacción que modifica la disponibilidad.
 *
 * Debe ejecutarse después de todas las lecturas.
 */
export function updateCenterAvailabilityLock(
  transaction: FirebaseFirestore.Transaction,
  lock: CenterAvailabilityLock,
  uid: string
): void {
  if (
    !Number.isSafeInteger(lock.revision) ||
    lock.revision < 0 ||
    lock.revision >= Number.MAX_SAFE_INTEGER
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede actualizar el control de disponibilidad."
    );
  }

  if (
    typeof uid !== "string" ||
    uid.trim().length === 0
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El usuario responsable no es válido."
    );
  }

  const nextRevision =
    lock.revision + 1;

  const timestamp =
    FieldValue.serverTimestamp();

  // Documento interno de control de concurrencia.

  transaction.set(
    lock.ref,
    {
      revision: nextRevision,

      updatedAt: timestamp,

      updatedBy: uid,
    },
    {
      merge: true,
    }
  );

  // Documento ligero para sincronizar aplicaciones.
  // No contiene identificadores de usuarios,
  // pacientes, citas ni datos clinicos.

  transaction.set(
    lock.synchronizationRef,
    {
      revision: nextRevision,

      updatedAt: timestamp,
    }
  );
}
