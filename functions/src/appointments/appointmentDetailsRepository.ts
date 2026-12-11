import { HttpsError } from "firebase-functions/v2/https";

import {
  type AppointmentDateQuery,
  validateAppointmentDateQuery,
} from "./appointmentQuery";

import {
  type AppointmentManagementRole,
  resolveAppointmentAccessLevel,
} from "./appointmentAccess";

import {
  serializeAvailabilityAppointment,
} from "./appointmentSerializers";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
  serializeRestrictedCenterAppointment,
  type CenterAgendaAppointment,
} from "./appointmentDetailsSerializer";

// ==================================================
// CONSTANTES
// ==================================================

export const MAX_APPOINTMENT_QUERY_DOCUMENTS = 2000;

export const APPOINTMENT_CLIENT_READ_BATCH_SIZE = 100;

// ==================================================
// TIPOS INTERNOS
// ==================================================

interface AppointmentCandidate {
  document: FirebaseFirestore.DocumentSnapshot;
  clientId: string | null;
}

export interface AppointmentClientAccessData {
  exists: boolean;
  data: unknown;
}

export type AppointmentClientAccessCache =
  Map<string, AppointmentClientAccessData>;

// ==================================================
// RECUPERAR IDENTIFICADOR DEL PACIENTE
// ==================================================

/**
 * Una referencia de paciente inválida no debe
 * provocar la desaparición de un horario ocupado.
 *
 * En ese caso, la cita se mostrará restringida.
 */
function getAppointmentClientId(
  value: unknown
): string | null {
  try {
    return validateAppointmentDocumentId(value);
  } catch {
    return null;
  }
}

// ==================================================
// RECUPERAR PACIENTES
// ==================================================

/**
 * Recupera una sola vez cada paciente asociado
 * a las citas del intervalo solicitado.
 *
 * Todas las lecturas pertenecen a la misma
 * transacción utilizada para consultar las citas.
 */
async function readAppointmentClients(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  clientIds: string[],
  cache: AppointmentClientAccessCache = new Map()
): Promise<AppointmentClientAccessCache> {

  const result = cache;

  const uniqueClientIds =
    [...new Set(clientIds)].filter(
      (clientId) => !result.has(clientId)
    );

  const clientsRef =
    centerRef.collection("clients");

  for (
    let offset = 0;
    offset < uniqueClientIds.length;
    offset += APPOINTMENT_CLIENT_READ_BATCH_SIZE
  ) {
    const batch = uniqueClientIds.slice(
      offset,
      offset + APPOINTMENT_CLIENT_READ_BATCH_SIZE
    );

    const references = batch.map(
      (clientId) => clientsRef.doc(clientId)
    );

    const snapshots = await transaction.getAll(
      ...references,
      {
        fieldMask: [
          "isTest",
          "deleted",
        ],
      }
    );

    if (snapshots.length !== references.length) {
      throw new HttpsError(
        "failed-precondition",
        "No se han podido recuperar los pacientes de la agenda."
      );
    }

    for (
      let index = 0;
      index < snapshots.length;
      index++
    ) {
      const snapshot = snapshots[index];

      const expectedRef = references[index];

      if (
        snapshot.ref.path !== expectedRef.path
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existe una referencia de paciente inconsistente."
        );
      }

      result.set(
        batch[index],
        {
          exists: snapshot.exists,
          data: snapshot.data(),
        }
      );
    }
  }

  return result;
}

// ==================================================
// ORDENAR CITAS
// ==================================================

function compareAgendaAppointments(
  first: CenterAgendaAppointment,
  second: CenterAgendaAppointment
): number {

  if (first.dateISO !== second.dateISO) {
    return first.dateISO < second.dateISO
      ? -1
      : 1;
  }

  if (first.startTime !== second.startTime) {
    return first.startTime < second.startTime
      ? -1
      : 1;
  }

  if (first.endTime !== second.endTime) {
    return first.endTime < second.endTime
      ? -1
      : 1;
  }

  return 0;
}

// ==================================================
// RECUPERAR CITAS DEL CENTRO
// ==================================================

/**
 * Recupera las citas de la agenda aplicando
 * los permisos efectivos del usuario.
 *
 * El rol debe haberse resuelto previamente
 * utilizando los documentos del usuario y centro
 * leídos dentro de esta misma transacción.
 *
 * No realiza escrituras en Firestore.
 */
// ==================================================
// RECUPERAR DOCUMENTOS COMPARTIDOS DE CITAS
// ==================================================

export async function readCenterAppointmentDocuments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  input: AppointmentDateQuery
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {

  const {
    fromDateISO,
    toDateISO,
  } = validateAppointmentDateQuery(input);

  // ------------------------------------------------
  // CONSULTAR CITAS
  // ------------------------------------------------

  const appointmentsQuery = centerRef
    .collection("appointments")
    .where(
      "dateISO",
      ">=",
      fromDateISO
    )
    .where(
      "dateISO",
      "<=",
      toDateISO
    )
    .orderBy(
      "dateISO",
      "asc"
    )
    .limit(
      MAX_APPOINTMENT_QUERY_DOCUMENTS + 1
    );

  const appointmentsSnapshot =
    await transaction.get(appointmentsQuery);

  // ------------------------------------------------
  // COMPROBAR LÍMITE
  // ------------------------------------------------

  if (
    appointmentsSnapshot.docs.length >
    MAX_APPOINTMENT_QUERY_DOCUMENTS
  ) {
    throw new HttpsError(
      "resource-exhausted",
      "El intervalo contiene demasiadas citas. Selecciona un periodo más corto."
    );
  }

  return appointmentsSnapshot.docs;
}

export async function readCenterAppointments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  role: AppointmentManagementRole,
  input: AppointmentDateQuery
): Promise<CenterAgendaAppointment[]> {

  // ------------------------------------------------
  // VALIDAR ROL
  // ------------------------------------------------

  if (
    role !== "owner" &&
    role !== "developer"
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar la agenda."
    );
  }

  // ------------------------------------------------
  // VALIDAR INTERVALO
  // ------------------------------------------------

  const query =
    validateAppointmentDateQuery(input);

  const documents =
    await readCenterAppointmentDocuments(
      transaction,
      centerRef,
      query
    );

  return serializeCenterAppointmentDocuments(
    transaction,
    centerRef,
    role,
    documents
  );
}

// ==================================================
// PROCESAR DOCUMENTOS COMPARTIDOS
// ==================================================

export async function serializeCenterAppointmentDocuments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  role: AppointmentManagementRole,
  documents: readonly FirebaseFirestore.DocumentSnapshot[],
  clientAccessCache?: AppointmentClientAccessCache
): Promise<CenterAgendaAppointment[]> {

  if (
    role !== "owner" &&
    role !== "developer"
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar la agenda."
    );
  }

  if (
    documents.length >
    MAX_APPOINTMENT_QUERY_DOCUMENTS
  ) {
    throw new HttpsError(
      "resource-exhausted",
      "El intervalo contiene demasiadas citas."
    );
  }

  // ------------------------------------------------
  // PREPARAR CITAS Y REFERENCIAS
  // ------------------------------------------------

  const candidates: AppointmentCandidate[] = [];

  const clientIds = new Set<string>();

  for (
    const document of documents
  ) {
    const occupancy =
      serializeAvailabilityAppointment(document);

    // Las citas eliminadas no aparecen
    // en ninguna de las vistas de agenda.
    if (occupancy.deleted) {
      continue;
    }

    const data = document.data();

    const clientId =
      getAppointmentClientId(
        data?.clientId
      );

    candidates.push({
      document,
      clientId,
    });

    if (clientId !== null) {
      clientIds.add(clientId);
    }
  }

  // ------------------------------------------------
  // RECUPERAR PACIENTES ACTUALES
  // ------------------------------------------------

  const clients = await readAppointmentClients(
    transaction,
    centerRef,
    [...clientIds],
    clientAccessCache
  );

  // ------------------------------------------------
  // APLICAR PERMISOS Y SERIALIZAR
  // ------------------------------------------------

  const appointments: CenterAgendaAppointment[] = [];

  for (const candidate of candidates) {

    const client =
      candidate.clientId !== null
        ? clients.get(candidate.clientId)
        : undefined;

    const accessLevel =
      resolveAppointmentAccessLevel(
        role,
        client?.exists ?? false,
        client?.data
      );

    // ----------------------------------------------
    // CITA COMPLETA
    // ----------------------------------------------

    if (accessLevel === "full") {
      appointments.push(
        serializeFullCenterAppointment(
          candidate.document
        )
      );

      continue;
    }

    // ----------------------------------------------
    // CITA RESTRINGIDA
    // ----------------------------------------------

    const restrictedAppointment =
      serializeRestrictedCenterAppointment(
        candidate.document
      );

    if (restrictedAppointment !== null) {
      appointments.push(
        restrictedAppointment
      );
    }
  }

  // ------------------------------------------------
  // ORDENAR Y DEVOLVER
  // ------------------------------------------------

  return appointments.sort(
    compareAgendaAppointments
  );
}
