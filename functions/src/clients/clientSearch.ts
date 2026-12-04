import {
  HttpsError,
} from "firebase-functions/v2/https";

import {
  resolveAppointmentManagementRole,
} from "../appointments/appointmentAccess";

import {
  validateClientSearchInput,
  buildClientSearchPlan,
} from "./clientSearchValidation";

import {
  encodeClientSearchCursor,
  decodeClientSearchCursor,
  CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES,
  type ClientSearchCursorContext,
} from "./clientSearchCursor";

import {
  searchClientsPage,
} from "./clientSearchRepository";

import type {
  SerializedCenterClient,
} from "./clientSerializer";

// ==================================================
// TIPOS
// ==================================================

export interface ClientSearchPagination {

  hasMore: boolean;

  nextCursor: string | null;

  scanLimitReached: boolean;
}

export interface ClientSearchResult {

  success: true;

  clients: SerializedCenterClient[];

  pagination: ClientSearchPagination;
}

// ==================================================
// VALIDACIONES INTERNAS
// ==================================================

function validateSearchConfiguration(
  secret: string
): void {

  if (
    typeof secret !== "string" ||
    Buffer.byteLength(
      secret,
      "utf8"
    ) < CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES
  ) {

    throw new HttpsError(

      "internal",

      "La configuración del buscador no es válida."
    );
  }
}

function validateSearchIdentity(
  uid: string,
  centerId: string
): void {

  if (
    typeof uid !== "string" ||
    uid.trim().length === 0
  ) {

    throw new HttpsError(

      "unauthenticated",

      "Debes iniciar sesión."
    );
  }

  if (
    typeof centerId !== "string" ||
    centerId.trim().length === 0
  ) {

    throw new HttpsError(

      "internal",

      "La configuración del centro no es válida."
    );
  }
}

// ==================================================
// SERVICIO PRINCIPAL
// ==================================================

/**
 * Busca pacientes del centro utilizando consultas
 * indexadas y cursores firmados.
 *
 * La autenticacion y el estado de la cuenta
 * deben comprobarse previamente en la Cloud Function.
 *
 * El usuario, el centro y el rol efectivo se
 * comprueban nuevamente en cada peticion.
 *
 * No realiza escrituras en Firestore.
 */

export async function searchCenterClientsService(

  centerRef: FirebaseFirestore.DocumentReference,

  userRef: FirebaseFirestore.DocumentReference,

  uid: string,

  centerId: string,

  rawInput: unknown,

  secret: string

): Promise<ClientSearchResult> {

  // ------------------------------------------------
  // IDENTIDAD Y CONFIGURACION
  // ------------------------------------------------

  validateSearchIdentity(
    uid,
    centerId
  );

  validateSearchConfiguration(
    secret
  );

  // Las referencias deben corresponder al contexto
  // construido por el backend.

  if (
    centerRef.path !== `centers/${centerId}` ||
    userRef.path !== `users/${uid}`
  ) {

    throw new HttpsError(

      "internal",

      "El contexto de búsqueda no es válido."
    );
  }

  // ------------------------------------------------
  // VALIDAR PETICION
  // ------------------------------------------------

  const input =
    validateClientSearchInput(
      rawInput
    );

  const plan =
    buildClientSearchPlan(
      input.query
    );

  // ------------------------------------------------
  // RECUPERAR USUARIO Y CENTRO
  // ------------------------------------------------

  const [
    userSnapshot,
    centerSnapshot,
  ] = await Promise.all([

    userRef.get(),

    centerRef.get(),
  ]);

  if (!userSnapshot.exists) {

    throw new HttpsError(

      "permission-denied",

      "No existe el perfil de usuario."
    );
  }

  if (!centerSnapshot.exists) {

    throw new HttpsError(

      "not-found",

      "El centro no existe."
    );
  }

  const userData =
    userSnapshot.data();

  const centerData =
    centerSnapshot.data();

  // ------------------------------------------------
  // RESOLVER PERMISOS
  // ------------------------------------------------

  const role =
    resolveAppointmentManagementRole(

      uid,

      centerId,

      userData,

      centerData
    );

  // ------------------------------------------------
  // CONTEXTO DEL CURSOR
  // ------------------------------------------------

  const cursorContext: ClientSearchCursorContext = {

    uid,

    centerId,

    role,

    plan,
  };

  let afterDocumentId:
    string | null = null;

  // ------------------------------------------------
  // VALIDAR CURSOR RECIBIDO
  // ------------------------------------------------

  if (input.cursor !== null) {

    afterDocumentId =
      decodeClientSearchCursor(

        input.cursor,

        cursorContext,

        secret
      );
  }

  // ------------------------------------------------
  // CONSULTAR PACIENTES
  // ------------------------------------------------

  const result =
    await searchClientsPage(

      centerRef,

      {

        plan,

        role,

        pageSize: input.pageSize,

        afterDocumentId,
      }
    );

  // ------------------------------------------------
  // GENERAR SIGUIENTE CURSOR
  // ------------------------------------------------

  let nextCursor:
    string | null = null;

  if (result.hasMore) {

    if (
      result.lastDocumentId === null ||
      result.lastDocumentId === afterDocumentId
    ) {

      throw new HttpsError(

        "internal",

        "No se ha podido continuar la búsqueda."
      );
    }

    nextCursor =
      encodeClientSearchCursor(

        result.lastDocumentId,

        cursorContext,

        secret
      );
  }

  // ------------------------------------------------
  // RESPUESTA PUBLICA
  // ------------------------------------------------

  return {

    success: true,

    clients: result.clients,

    pagination: {

      hasMore: result.hasMore,

      nextCursor,

      scanLimitReached:
        result.scanLimitReached,
    },
  };
}
