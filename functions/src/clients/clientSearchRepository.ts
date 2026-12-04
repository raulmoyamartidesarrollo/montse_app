import {
  FieldPath,
} from "firebase-admin/firestore";

import {
  HttpsError,
} from "firebase-functions/v2/https";

import {
  resolveAppointmentAccessLevel,
  type AppointmentManagementRole,
} from "../appointments/appointmentAccess";

import {
  normalizeClientSearchText,
  getClientSearchTokens,
  MAX_CLIENT_SEARCH_PAGE_SIZE,
} from "./clientSearchNormalization";

import {
  getClientPhoneVariants,
} from "./clientSearchPrefixes";

import type {
  ClientSearchPlan,
} from "./clientSearchValidation";

import {
  serializeCenterClient,
  type SerializedCenterClient,
} from "./clientSerializer";

// ==================================================
// CONSTANTES
// ==================================================

export const CLIENT_SEARCH_BATCH_SIZE = 50;

export const MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS = 250;

// ==================================================
// TIPOS
// ==================================================

export interface ClientSearchRepositoryInput {

  plan: ClientSearchPlan;

  role: AppointmentManagementRole;

  pageSize: number;

  afterDocumentId: string | null;
}

export interface ClientSearchRepositoryResult {

  clients: SerializedCenterClient[];

  lastDocumentId: string | null;

  hasMore: boolean;

  scanLimitReached: boolean;

  scannedDocuments: number;

  fetchedDocuments: number;
}

// ==================================================
// UTILIDADES
// ==================================================

function isRecord(
  value: unknown
): value is Record<string, unknown> {

  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function readString(
  value: unknown
): string {

  return typeof value === "string"
    ? value
    : "";
}

// ==================================================
// COMPROBAR COINCIDENCIAS REALES
// ==================================================

/**
 * Comprueba las coincidencias utilizando los datos
 * originales del paciente.
 *
 * No confia exclusivamente en el indice almacenado,
 * ya que podria estar desactualizado.
 */

export function matchesClientSearch(
  value: unknown,
  plan: ClientSearchPlan
): boolean {

  if (!isRecord(value)) {

    return false;
  }

  // ------------------------------------------------
  // TELEFONO
  // ------------------------------------------------

  if (plan.type === "phone") {

    const phone =
      readString(value.phone);

    const variants =
      getClientPhoneVariants(phone);

    return variants.some(
      variant =>
        variant.startsWith(
          plan.normalizedQuery
        )
    );
  }

  // ------------------------------------------------
  // NOMBRE Y APELLIDOS
  // ------------------------------------------------

  const name =
    readString(value.name);

  const surname =
    readString(value.surname);

  const fullName =
    normalizeClientSearchText(
      `${name} ${surname}`
    );

  const patientTokens =
    getClientSearchTokens(fullName);

  if (patientTokens.length === 0) {

    return false;
  }

  // Todos los terminos deben coincidir con
  // el inicio de algun token del paciente.
  //
  // No se exige el mismo orden.

  return plan.tokens.every(
    searchToken =>

      patientTokens.some(
        patientToken =>

          patientToken.startsWith(
            searchToken
          )
      )
  );
}

// ==================================================
// COMPROBAR VISIBILIDAD
// ==================================================

export function canIncludeClientInSearch(
  role: AppointmentManagementRole,
  value: unknown
): boolean {

  if (!isRecord(value)) {

    return false;
  }

  // Reutilizar el control de acceso de la agenda.
  //
  // Excluye pacientes eliminados y estados de
  // eliminacion inconsistentes.
  //
  // Developer solo puede acceder a pacientes test.

  const accessLevel =
    resolveAppointmentAccessLevel(
      role,
      true,
      value
    );

  if (accessLevel !== "full") {

    return false;
  }

  // Un paciente necesita un nombre utilizable.
  // Los pacientes de alta rapida pueden carecer
  // de apellidos, telefono o email.

  if (
    typeof value.name !== "string" ||
    normalizeClientSearchText(
      value.name
    ).length === 0
  ) {

    return false;
  }

  return true;
}

// ==================================================
// VALIDAR PARAMETROS INTERNOS
// ==================================================

function validateRepositoryInput(
  input: ClientSearchRepositoryInput
): void {

  if (
    input.role !== "owner" &&
    input.role !== "developer"
  ) {

    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar pacientes."
    );
  }

  if (
    !Number.isSafeInteger(input.pageSize) ||
    input.pageSize < 1 ||
    input.pageSize > MAX_CLIENT_SEARCH_PAGE_SIZE
  ) {

    throw new HttpsError(
      "invalid-argument",
      "El tamaño de página no es válido."
    );
  }

  const plan = input.plan;

  if (
    !plan ||
    typeof plan.anchor !== "string" ||
    Array.from(plan.anchor).length < 2 ||
    !Array.isArray(plan.tokens) ||
    plan.tokens.length === 0 ||
    typeof plan.normalizedQuery !== "string" ||
    plan.normalizedQuery.length === 0
  ) {

    throw new HttpsError(
      "invalid-argument",
      "El plan de búsqueda no es válido."
    );
  }

  if (
    !(
      (
        plan.type === "name" &&
        plan.fieldPath === "search.prefixes"
      ) ||
      (
        plan.type === "phone" &&
        plan.fieldPath === "search.phonePrefixes"
      )
    )
  ) {

    throw new HttpsError(
      "invalid-argument",
      "El índice de búsqueda no es válido."
    );
  }

  const afterDocumentId =
    input.afterDocumentId;

  if (
    afterDocumentId !== null &&
    (
      typeof afterDocumentId !== "string" ||
      afterDocumentId.length === 0 ||
      Buffer.byteLength(
        afterDocumentId,
        "utf8"
      ) > 1500 ||
      afterDocumentId.includes("/") ||
      afterDocumentId === "." ||
      afterDocumentId === ".."
    )
  ) {

    throw new HttpsError(
      "invalid-argument",
      "El identificador de continuación no es válido."
    );
  }
}

// ==================================================
// REPOSITORIO FIRESTORE
// ==================================================

/**
 * Recupera una pagina de pacientes.
 *
 * El rol debe proceder de una comprobacion de
 * permisos realizada previamente en el backend.
 *
 * El cursor interno contiene el ultimo documento
 * examinado, no necesariamente el ultimo paciente
 * devuelto.
 */

export async function searchClientsPage(
  centerRef: FirebaseFirestore.DocumentReference,
  input: ClientSearchRepositoryInput
): Promise<ClientSearchRepositoryResult> {

  validateRepositoryInput(input);

  const clientsRef =
    centerRef.collection("clients");

  let baseQuery: FirebaseFirestore.Query =
    clientsRef;

  // ------------------------------------------------
  // RESTRICCION DE DESARROLLADOR
  // ------------------------------------------------

  if (input.role === "developer") {

    baseQuery = baseQuery.where(
      "isTest",
      "==",
      true
    );
  }

  // ------------------------------------------------
  // CONSULTA INDEXADA
  // ------------------------------------------------

  baseQuery = baseQuery

    .where(
      input.plan.fieldPath,
      "array-contains",
      input.plan.anchor
    )

    .orderBy(
      FieldPath.documentId(),
      "asc"
    );

  // ------------------------------------------------
  // ESTADO DE PAGINACION
  // ------------------------------------------------

  const clients: SerializedCenterClient[] = [];

  let lastDocumentId =
    input.afterDocumentId;

  let scannedDocuments = 0;

  let fetchedDocuments = 0;

  let hasMore = true;

  let scanLimitReached = false;

  // ------------------------------------------------
  // RECUPERAR BLOQUES DE DOCUMENTOS
  // ------------------------------------------------

  while (
    clients.length < input.pageSize &&
    fetchedDocuments <
      MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS
  ) {

    const remainingBudget =
      MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS -
      fetchedDocuments;

    const batchSize = Math.min(
      CLIENT_SEARCH_BATCH_SIZE,
      remainingBudget
    );

    let query =
      baseQuery.limit(batchSize);

    if (lastDocumentId !== null) {

      query = query.startAfter(
        lastDocumentId
      );
    }

    const snapshot =
      await query.get();

    fetchedDocuments +=
      snapshot.docs.length;

    // No existen mas documentos candidatos.

    if (snapshot.empty) {

      hasMore = false;

      break;
    }

    // ------------------------------------------------
    // EXAMINAR DOCUMENTOS
    // ------------------------------------------------

    for (
      let index = 0;
      index < snapshot.docs.length;
      index++
    ) {

      const document =
        snapshot.docs[index];

      const data =
        document.data();

      scannedDocuments++;

      lastDocumentId =
        document.id;

      // Comprobar nuevamente los permisos
      // sobre el documento recuperado.

      if (
        canIncludeClientInSearch(
          input.role,
          data
        ) &&
        matchesClientSearch(
          data,
          input.plan
        )
      ) {

        clients.push(
          serializeCenterClient(
            document.id,
            data
          )
        );
      }

      // ----------------------------------------------
      // PAGINA COMPLETA
      // ----------------------------------------------

      if (
        clients.length >= input.pageSize
      ) {

        const unprocessedDocuments =
          index < snapshot.docs.length - 1;

        hasMore =
          unprocessedDocuments ||
          snapshot.docs.length === batchSize;

        return {

          clients,

          lastDocumentId,

          hasMore,

          scanLimitReached: false,

          scannedDocuments,

          fetchedDocuments,
        };
      }
    }

    // Firestore ha devuelto menos documentos
    // que el limite solicitado.

    if (
      snapshot.docs.length < batchSize
    ) {

      hasMore = false;

      break;
    }
  }

  // ------------------------------------------------
  // LIMITE DE TRABAJO ALCANZADO
  // ------------------------------------------------

  if (
    hasMore &&
    fetchedDocuments >=
      MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS
  ) {

    scanLimitReached = true;
  }

  return {

    clients,

    lastDocumentId,

    hasMore,

    scanLimitReached,

    scannedDocuments,

    fetchedDocuments,
  };
}
