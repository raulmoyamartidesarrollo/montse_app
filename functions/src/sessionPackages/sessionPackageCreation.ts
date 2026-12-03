import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  createHash,
} from "node:crypto";

import {
  readSessionPackageAccess,
  assertSessionPackagePurchaseAllowed,
} from "./sessionPackageAccess";

import {
  validateEnabledPackageSettings,
  validateCreateSessionPackageInput,
} from "./sessionPackageValidation";

import {
  serializeSessionPackage,
} from "./sessionPackageSerializer";

import {
  SESSION_PACKAGES_COLLECTION,
} from "./sessionPackageRepository";

import {
  SESSION_PACKAGE_CURRENCY,
  type CreateSessionPackageInput,
  type CreateSessionPackageResult,
} from "./sessionPackageTypes";

// ==================================================
// CONSTANTES
// ==================================================

export const SESSION_PACKAGE_OPERATIONS_COLLECTION =
  "sessionPackageOperations";

// ==================================================
// IDENTIFICADOR DE OPERACIÓN
// ==================================================

function buildOperationId(
  uid: string,
  requestId: string
): string {

  return createHash("sha256")
    .update(
      JSON.stringify([
        "session-package-purchase",
        uid,
        requestId,
      ])
    )
    .digest("hex");
}

// ==================================================
// HUELLA DE LA PETICIÓN
// ==================================================

function buildRequestFingerprint(
  input: CreateSessionPackageInput
): string {

  return createHash("sha256")
    .update(
      JSON.stringify({
        clientId: input.clientId,

        expectedSessions:
          input.expectedSessions,

        expectedPriceCents:
          input.expectedPriceCents,
      })
    )
    .digest("hex");
}

// ==================================================
// CREAR BONO PAGADO
// ==================================================

export async function createSessionPackage(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  rawInput: CreateSessionPackageInput
): Promise<CreateSessionPackageResult> {

  const input =
    validateCreateSessionPackageInput(
      rawInput
    );

  // ------------------------------------------------
  // COMPROBAR ACCESO
  // ------------------------------------------------

  const access =
    await readSessionPackageAccess(
      transaction,
      centerRef,
      userRef,
      uid,
      centerId,
      input.clientId
    );

  // ------------------------------------------------
  // PROTECCIÓN CONTRA COMPRAS DUPLICADAS
  // ------------------------------------------------

  const operationId =
    buildOperationId(
      uid,
      input.requestId
    );

  const fingerprint =
    buildRequestFingerprint(input);

  const operationRef = centerRef
    .collection(
      SESSION_PACKAGE_OPERATIONS_COLLECTION
    )
    .doc(operationId);

  const operationSnapshot =
    await transaction.get(operationRef);

  // ------------------------------------------------
  // RECUPERAR OPERACIÓN YA REALIZADA
  // ------------------------------------------------

  if (operationSnapshot.exists) {

    const operation =
      operationSnapshot.data();

    if (
      !operation ||
      operation.type !== "purchase" ||
      operation.clientId !== input.clientId ||
      operation.createdBy !== uid ||
      operation.fingerprint !== fingerprint
    ) {
      throw new HttpsError(
        "already-exists",
        "El identificador ya pertenece a otra operación."
      );
    }

    const packageId = operation.packageId;

    if (
      typeof packageId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(packageId) ||
      /^__.*__$/.test(packageId)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "La operación almacenada no es válida."
      );
    }

    const existingPackageSnapshot =
      await transaction.get(
        centerRef
          .collection(
            SESSION_PACKAGES_COLLECTION
          )
          .doc(packageId)
      );

    const existingPackage =
      serializeSessionPackage(
        existingPackageSnapshot
      );

    if (
      existingPackage.clientId !== input.clientId ||
      existingPackage.totalSessions !==
        input.expectedSessions ||
      existingPackage.priceCents !==
        input.expectedPriceCents
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Los datos de la compra almacenada no son válidos."
      );
    }

    return {
      success: true,

      packageId: existingPackage.id,

      clientId: existingPackage.clientId,

      totalSessions:
        existingPackage.totalSessions,

      remainingSessions:
        existingPackage.remainingSessions,

      priceCents:
        existingPackage.priceCents,

      currency:
        SESSION_PACKAGE_CURRENCY,
    };
  }

  // ------------------------------------------------
  // COMPROBAR SI SE PUEDE COMPRAR
  // ------------------------------------------------

  assertSessionPackagePurchaseAllowed(
    access
  );

  const settings =
    validateEnabledPackageSettings(
      access.centerData.sessionPackageSettings
    );

  // ------------------------------------------------
  // COMPROBAR CONDICIONES DE COMPRA
  // ------------------------------------------------

  if (
    settings.sessionsPerPackage !==
      input.expectedSessions ||
    settings.priceCents !==
      input.expectedPriceCents
  ) {
    throw new HttpsError(
      "aborted",
      "Las condiciones del bono han cambiado. Actualiza la información antes de confirmar la compra."
    );
  }

  // ------------------------------------------------
  // PREPARAR NUEVO BONO
  // ------------------------------------------------

  const packageRef = centerRef
    .collection(
      SESSION_PACKAGES_COLLECTION
    )
    .doc();

  const timestamp =
    FieldValue.serverTimestamp();

  // ------------------------------------------------
  // CREAR BONO
  // ------------------------------------------------

  transaction.create(packageRef, {

    clientId: input.clientId,

    totalSessions:
      settings.sessionsPerPackage,

    usedSessions: 0,

    remainingSessions:
      settings.sessionsPerPackage,

    priceCents:
      settings.priceCents,

    currency:
      SESSION_PACKAGE_CURRENCY,

    status: "active",

    isTest:
      access.isTest,

    purchasedAt: timestamp,

    createdAt: timestamp,
    createdBy: uid,

    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // REGISTRAR OPERACIÓN
  // ------------------------------------------------

  transaction.create(operationRef, {

    type: "purchase",

    clientId: input.clientId,

    packageId: packageRef.id,

    fingerprint,

    requestId: input.requestId,

    isTest: access.isTest,

    createdAt: timestamp,
    createdBy: uid,
  });

  // ------------------------------------------------
  // RESPUESTA
  // ------------------------------------------------

  return {
    success: true,

    packageId: packageRef.id,

    clientId: input.clientId,

    totalSessions:
      settings.sessionsPerPackage,

    remainingSessions:
      settings.sessionsPerPackage,

    priceCents:
      settings.priceCents,

    currency:
      SESSION_PACKAGE_CURRENCY,
  };
}
