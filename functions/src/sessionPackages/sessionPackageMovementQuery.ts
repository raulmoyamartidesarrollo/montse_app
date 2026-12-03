import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldPath,
  Timestamp,
} from "firebase-admin/firestore";

import {
  readSessionPackageAccess,
} from "./sessionPackageAccess";

import {
  SESSION_PACKAGE_MOVEMENTS_COLLECTION,
} from "./sessionPackageRepository";

import {
  serializeSessionPackageMovement,
  type SerializedSessionPackageMovement,
} from "./sessionPackageSerializer";

import {
  validateGetSessionPackageMovementsInput,
} from "./sessionPackageValidation";

import type {
  SessionPackageMovementCursor,
} from "./sessionPackageTypes";

// ==================================================
// RESPUESTA DEL HISTORIAL
// ==================================================

export interface GetPatientSessionPackageMovementsResult {
  success: true;

  clientId: string;

  movements: SerializedSessionPackageMovement[];

  hasMore: boolean;

  nextCursor: SessionPackageMovementCursor | null;
}

// ==================================================
// CONSULTAR HISTORIAL PAGINADO
// ==================================================

export async function getPatientSessionPackageMovements(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  rawInput: unknown
): Promise<GetPatientSessionPackageMovementsResult> {

  const input =
    validateGetSessionPackageMovementsInput(
      rawInput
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
    input.clientId
  );

  const collection =
    centerRef.collection(
      SESSION_PACKAGE_MOVEMENTS_COLLECTION
    );

  // ------------------------------------------------
  // PREPARAR CONSULTA
  // ------------------------------------------------

  let query = collection
    .where(
      "clientId",
      "==",
      input.clientId
    )
    .orderBy(
      "createdAt",
      "desc"
    )
    .orderBy(
      FieldPath.documentId(),
      "asc"
    );

  // ------------------------------------------------
  // VALIDAR CURSOR CONTRA FIRESTORE
  // ------------------------------------------------

  if (input.cursor !== undefined) {

    const cursor = input.cursor;

    const cursorSnapshot =
      await transaction.get(
        collection.doc(
          cursor.movementId
        )
      );

    const cursorData =
      cursorSnapshot.data();

    const cursorTimestamp =
      cursorData?.createdAt;

    if (
      !cursorSnapshot.exists ||
      !cursorData ||
      cursorData.clientId !== input.clientId ||
      !(cursorTimestamp instanceof Timestamp) ||
      cursorTimestamp.seconds !== cursor.seconds ||
      cursorTimestamp.nanoseconds !== cursor.nanoseconds
    ) {
      throw new HttpsError(
        "invalid-argument",
        "El cursor del historial no es válido."
      );
    }

    query = query.startAfter(
      cursorTimestamp,
      cursor.movementId
    );
  }

  // ------------------------------------------------
  // RECUPERAR UNA PÁGINA
  // ------------------------------------------------

  const snapshot =
    await transaction.get(
      query.limit(
        input.pageSize + 1
      )
    );

  const hasMore =
    snapshot.docs.length > input.pageSize;

  const pageDocuments =
    snapshot.docs.slice(
      0,
      input.pageSize
    );

  const movements =
    pageDocuments.map((document) => {

      const movement =
        serializeSessionPackageMovement(
          document
        );

      if (
        movement.clientId !== input.clientId
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existe un movimiento que no pertenece al paciente."
        );
      }

      return movement;
    });

  // ------------------------------------------------
  // GENERAR SIGUIENTE CURSOR
  // ------------------------------------------------

  let nextCursor:
    SessionPackageMovementCursor | null = null;

  if (hasMore) {

    const lastDocument =
      pageDocuments[
        pageDocuments.length - 1
      ];

    const timestamp =
      lastDocument.data().createdAt;

    if (!(timestamp instanceof Timestamp)) {
      throw new HttpsError(
        "failed-precondition",
        "La fecha del movimiento no es válida."
      );
    }

    nextCursor = {
      movementId:
        lastDocument.id,

      seconds:
        timestamp.seconds,

      nanoseconds:
        timestamp.nanoseconds,
    };
  }

  return {
    success: true,

    clientId:
      input.clientId,

    movements,

    hasMore,

    nextCursor,
  };
}
