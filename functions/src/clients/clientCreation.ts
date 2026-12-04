import { buildClientSearchIndexData } from "./clientSearchData";

import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
  Timestamp,
} from "firebase-admin/firestore";

import {
  generatePatientLinkCode,
  PATIENT_LINK_CODE_EXPIRY_MS,
} from "./clientLinkingCode";

import {
  validateClientCreationInput,
} from "./clientValidation";

import type {
  ClientCreationInput,
  ClientCreationMode,
  ClientCreationResult,
  PatientLinkCode,
} from "./clientTypes";

// ==================================================
// TIPOS
// ==================================================

export interface PreparedClientCreation {
  clientRef: FirebaseFirestore.DocumentReference;
  linkingCodeRef: FirebaseFirestore.DocumentReference;

  input: ClientCreationInput;
  linking: PatientLinkCode;

  expiresAt: Timestamp;

  isTest: boolean;
  createdBy: string;
}

// ==================================================
// PERMISOS
// ==================================================

export function resolveClientCreationIsTest(
  uid: string,
  centerId: string,
  userData: FirebaseFirestore.DocumentData | undefined,
  centerData: FirebaseFirestore.DocumentData | undefined
): boolean {

  if (!userData || !centerData) {
    throw new HttpsError(
      "failed-precondition",
      "No se ha encontrado el usuario o el centro."
    );
  }

  const roles: unknown[] =
    Array.isArray(userData.roles)
      ? userData.roles
      : [];

  const isOwner =
    roles.includes("owner") &&
    centerData.ownerActivated === true &&
    centerData.ownerUid === uid;

  const isDeveloper =
    roles.includes("developer");

  if (
    userData.centerId !== centerId ||
    (!isOwner && !isDeveloper)
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para registrar pacientes."
    );
  }

  return !isOwner && isDeveloper;
}

// ==================================================
// PREPARAR CREACIÓN
// ==================================================

/**
 * Prepara un nuevo paciente y comprueba
 * que su código de vinculación no exista.
 *
 * Esta función realiza lecturas.
 * No escribe ningún documento.
 */

export async function prepareClientCreation(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  userData: FirebaseFirestore.DocumentData | undefined,
  centerData: FirebaseFirestore.DocumentData | undefined,
  rawInput: unknown,
  mode: ClientCreationMode = "manual"
): Promise<PreparedClientCreation> {

  const isTest =
    resolveClientCreationIsTest(
      uid,
      centerId,
      userData,
      centerData
    );

  const input =
    validateClientCreationInput(
      rawInput,
      mode
    );

  const clientRef = centerRef
    .collection("clients")
    .doc();

  const linking =
    generatePatientLinkCode();

  const linkingCodeRef = centerRef
    .collection("patientLinkCodes")
    .doc(linking.codeHash);

  const linkingCodeSnapshot =
    await transaction.get(linkingCodeRef);

  if (linkingCodeSnapshot.exists) {
    throw new HttpsError(
      "already-exists",
      "Se ha producido una coincidencia al generar el código. Inténtalo de nuevo."
    );
  }

  const expiresAt = Timestamp.fromMillis(
    Date.now() + PATIENT_LINK_CODE_EXPIRY_MS
  );

  return {
    clientRef,
    linkingCodeRef,

    input,
    linking,

    expiresAt,

    isTest,
    createdBy: uid,
  };
}

// ==================================================
// ESCRIBIR PACIENTE
// ==================================================

/**
 * Guarda el paciente y su código de vinculación.
 *
 * Esta función solo realiza escrituras.
 *
 * Debe ejecutarse después de completar todas
 * las lecturas de la transacción.
 */

export function writePreparedClient(
  transaction: FirebaseFirestore.Transaction,
  prepared: PreparedClientCreation
): ClientCreationResult {

  const {
    clientRef,
    linkingCodeRef,
    input,
    linking,
    expiresAt,
    isTest,
    createdBy,
  } = prepared;

  const timestamp =
    FieldValue.serverTimestamp();

  transaction.create(clientRef, {
    name: input.name,
    surname: input.surname,
    phone: input.phone,
    email: input.email,

    search: buildClientSearchIndexData(input),

    status: "active",
    source: "manual",
    isTest,

    userId: null,

    linking: {
      status: "pending",
      codeHash: linking.codeHash,

      createdAt: timestamp,
      expiresAt,

      usedAt: null,
      usedBy: null,
    },

    createdBy,
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  transaction.create(linkingCodeRef, {
    clientId: clientRef.id,
    status: "pending",

    createdAt: timestamp,
    expiresAt,
  });

  return {
    success: true,
    clientId: clientRef.id,
    linkingCode: linking.code,
  };
}

// ==================================================
// CREACIÓN CONVENCIONAL
// ==================================================

export async function createPatient(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: unknown,
  mode: ClientCreationMode = "manual"
): Promise<ClientCreationResult> {

  const [
    userSnapshot,
    centerSnapshot,
  ] = await Promise.all([
    transaction.get(userRef),
    transaction.get(centerRef),
  ]);

  const prepared =
    await prepareClientCreation(
      transaction,
      centerRef,
      uid,
      centerId,
      userSnapshot.data(),
      centerSnapshot.data(),
      input,
      mode
    );

  return writePreparedClient(
    transaction,
    prepared
  );
}
