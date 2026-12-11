import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldPath,
} from "firebase-admin/firestore";

import {
  resolveAppointmentAccessLevel,
  type AppointmentManagementRole,
} from "../appointments/appointmentAccess";

import {
  getAppointmentCurrentDateTime,
  type AvailabilityAppointment,
} from "../appointments/appointmentAvailability";

import {
  serializeAvailabilityAppointment,
} from "../appointments/appointmentSerializers";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

import {
  addAppointmentDays,
} from "../appointments/appointmentRecurrence";

import {
  ADMIN_HOME_UPCOMING_LIMIT,
  ADMIN_HOME_UPCOMING_DAYS,
  ADMIN_HOME_APPOINTMENT_DURATION_MINUTES,
  ADMIN_HOME_TIMEZONE,
  type AdminHomeAppointment,
  type AdminHomeUpcomingAppointments,
  type AdminHomeUpcomingStatus,
} from "./adminHomeTypes";

import {
  readCenterAvailabilityData,
  calculateCenterAvailabilityRange,
} from "../appointments/appointmentRepository";

import {
  readCenterAppointmentDocuments,
  serializeCenterAppointmentDocuments,
  type AppointmentClientAccessCache,
} from "../appointments/appointmentDetailsRepository";

import type {
  FullCenterAppointment,
} from "../appointments/appointmentDetailsSerializer";

import {
  calculateAdminHomeMetrics,
  createRestrictedMetrics,
  resolveAdminHomePermissions,
} from "./adminHomeMetrics";

import {
  type AdminHomeMetrics,
  type GetAdminHomeResponse,
  type GetAdminHomeV2Response,
} from "./adminHomeTypes";

// ==================================================
// CONSTANTES DEL REPOSITORIO
// ==================================================

export const ADMIN_HOME_QUERY_BATCH_SIZE = 25;

export const ADMIN_HOME_MAX_SCANNED_DOCUMENTS = 2000;

export const ADMIN_HOME_MAX_DAILY_APPOINTMENT_DOCUMENTS = 2000;

// ==================================================
// TIPOS INTERNOS
// ==================================================

interface UpcomingAppointmentCandidate {
  document: FirebaseFirestore.DocumentSnapshot;

  occupancy: AvailabilityAppointment;

  clientId: string;

  status: AdminHomeUpcomingStatus;
}

interface AdminHomeClientAccess {
  exists: boolean;

  data: unknown;
}

export interface AdminHomeDailyMetricsOptions {

  appointmentDocuments?:
    readonly FirebaseFirestore.DocumentSnapshot[];

  clientAccessCache?:
    AppointmentClientAccessCache;
}

// ==================================================
// VALIDAR ESTADO DE PROXIMA CITA
// ==================================================

function isUpcomingStatus(
  status: unknown
): status is AdminHomeUpcomingStatus {

  return (
    status === "pending" ||
    status === "confirmed"
  );
}

// ==================================================
// VALIDAR TEXTO DE LA TARJETA
// ==================================================

function validateHomeAppointmentText(
  value: unknown
): string {

  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > 300
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Existe una cita con informacion no valida."
    );
  }

  return value.trim();
}

// ==================================================
// RECUPERAR IDENTIFICADOR DEL PACIENTE
// ==================================================

function getCandidateClientId(
  value: unknown
): string | null {

  try {
    return validateAppointmentDocumentId(
      value
    );
  } catch {
    return null;
  }
}

// ==================================================
// PREPARAR CANDIDATO
// ==================================================

function createUpcomingCandidate(
  document: FirebaseFirestore.DocumentSnapshot,
  fromDateISO: string,
  toDateISO: string
): UpcomingAppointmentCandidate | null {

  const occupancy =
    serializeAvailabilityAppointment(
      document
    );

  if (
    occupancy.deleted ||
    !isUpcomingStatus(occupancy.status)
  ) {
    return null;
  }

  if (
    occupancy.dateISO < fromDateISO ||
    occupancy.dateISO > toDateISO
  ) {
    return null;
  }

  const data = document.data();

  const clientId =
    getCandidateClientId(
      data?.clientId
    );

  if (clientId === null) {
    return null;
  }

  return {
    document,
    occupancy,
    clientId,
    status: occupancy.status,
  };
}

// ==================================================
// RECUPERAR PERMISOS DE PACIENTES
// ==================================================

/**
 * Recupera exclusivamente los campos necesarios
 * para comprobar el acceso a cada paciente.
 *
 * La cache pertenece a una unica transaccion.
 * No se comparte entre usuarios ni peticiones.
 */
async function readUpcomingClientAccess(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  candidates: readonly { clientId: string }[],
  cache: Map<string, AdminHomeClientAccess>
): Promise<void> {

  const clientIds = [
    ...new Set(
      candidates.map(
        (candidate) => candidate.clientId
      )
    ),
  ].filter(
    (clientId) => !cache.has(clientId)
  );

  if (clientIds.length === 0) {
    return;
  }

  const clientsRef =
    centerRef.collection("clients");

  const references = clientIds.map(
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
      "No se han podido comprobar los pacientes."
    );
  }

  const expectedPaths = new Map(
    references.map(
      (reference, index) => [
        reference.path,
        clientIds[index],
      ]
    )
  );

  const receivedPaths = new Set<string>();

  for (const snapshot of snapshots) {

    const path = snapshot.ref.path;

    const clientId =
      expectedPaths.get(path);

    if (
      clientId === undefined ||
      receivedPaths.has(path)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Existe una referencia de paciente inconsistente."
      );
    }

    receivedPaths.add(path);

    cache.set(
      clientId,
      {
        exists: snapshot.exists,
        data: snapshot.data(),
      }
    );
  }
}

// ==================================================
// SERIALIZAR PROXIMA CITA AUTORIZADA
// ==================================================

/**
 * Solo debe ejecutarse despues de comprobar
 * los permisos efectivos del paciente.
 *
 * Devuelve exclusivamente los campos de Inicio.
 */
function serializeUpcomingAppointment(
  candidate: UpcomingAppointmentCandidate,
  details: FirebaseFirestore.DocumentSnapshot
): AdminHomeAppointment {

  const data = details.data();

  if (!data) {
    throw new HttpsError(
      "failed-precondition",
      "La cita no esta disponible."
    );
  }

  if (
    data.durationMinutes !==
      ADMIN_HOME_APPOINTMENT_DURATION_MINUTES ||
    data.timezone !== ADMIN_HOME_TIMEZONE
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La configuracion de la cita no es valida."
    );
  }

  return {
    appointmentId:
      validateAppointmentDocumentId(
        candidate.document.id
      ),

    patientName:
      validateHomeAppointmentText(
        data.patientName
      ),

    serviceName:
      validateHomeAppointmentText(
        data.serviceName
      ),

    dateISO:
      candidate.occupancy.dateISO,

    startTime:
      candidate.occupancy.startTime,

    endTime:
      candidate.occupancy.endTime,

    durationMinutes:
      ADMIN_HOME_APPOINTMENT_DURATION_MINUTES,

    status:
      candidate.status,
  };
}

// ==================================================
// RECUPERAR DATOS DE CITAS AUTORIZADAS
// ==================================================

/**
 * Recupera los datos de las tarjetas exclusivamente
 * despues de comprobar los permisos del paciente.
 *
 * Mantiene el orden de los candidatos autorizados.
 * No recupera datos clinicos ni de contacto.
 */
async function readAuthorizedUpcomingAppointments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  candidates: readonly UpcomingAppointmentCandidate[]
): Promise<AdminHomeAppointment[]> {

  if (candidates.length === 0) {
    return [];
  }

  if (
    candidates.length >
      ADMIN_HOME_UPCOMING_LIMIT
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El numero de citas autorizadas no es valido."
    );
  }

  const appointmentsRef =
    centerRef.collection("appointments");

  const references = candidates.map(
    (candidate) =>
      appointmentsRef.doc(
        validateAppointmentDocumentId(
          candidate.document.id
        )
      )
  );

  const expectedPaths = new Set(
    references.map(
      (reference) => reference.path
    )
  );

  if (expectedPaths.size !== references.length) {
    throw new HttpsError(
      "failed-precondition",
      "Existen citas duplicadas."
    );
  }

  const snapshots = await transaction.getAll(
    ...references,
    {
      fieldMask: [
        "patientName",
        "serviceName",
        "durationMinutes",
        "timezone",
      ],
    }
  );

  if (snapshots.length !== references.length) {
    throw new HttpsError(
      "failed-precondition",
      "No se han podido recuperar las citas autorizadas."
    );
  }

  const detailsByPath =
    new Map<string, FirebaseFirestore.DocumentSnapshot>();

  for (const snapshot of snapshots) {

    const path = snapshot.ref.path;

    if (
      !expectedPaths.has(path) ||
      detailsByPath.has(path) ||
      !snapshot.exists ||
      !snapshot.data()
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Existe una referencia de cita inconsistente."
      );
    }

    detailsByPath.set(path, snapshot);
  }

  return candidates.map(
    (candidate, index) => {

      const details = detailsByPath.get(
        references[index].path
      );

      if (!details) {
        throw new HttpsError(
          "failed-precondition",
          "La cita autorizada no esta disponible."
        );
      }

      return serializeUpcomingAppointment(
        candidate,
        details
      );
    }
  );
}

// ==================================================
// RECUPERAR PROXIMAS CITAS
// ==================================================

/**
 * Recupera las primeras citas autorizadas
 * dentro del intervalo de Inicio.
 *
 * El rol debe haber sido resuelto previamente
 * dentro de la misma transaccion.
 *
 * No realiza escrituras en Firestore.
 */
export async function readAdminHomeUpcomingAppointments(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  role: AppointmentManagementRole,
  now: Date = new Date(),
  sharedClientAccessCache?: AppointmentClientAccessCache
): Promise<AdminHomeUpcomingAppointments> {

  if (
    role !== "owner" &&
    role !== "developer"
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar el inicio."
    );
  }

  const current =
    getAppointmentCurrentDateTime(now);

  const fromDateISO =
    addAppointmentDays(
      current.dateISO,
      1
    );

  const toDateISO =
    addAppointmentDays(
      fromDateISO,
      ADMIN_HOME_UPCOMING_DAYS - 1
    );

  const authorizedCandidates: UpcomingAppointmentCandidate[] = [];

  const clientAccessCache =
    sharedClientAccessCache ??
    new Map<string, AdminHomeClientAccess>();

  let cursor:
    FirebaseFirestore.QueryDocumentSnapshot |
    undefined;

  let scannedDocuments = 0;

  // ------------------------------------------------
  // CONSULTA BASE
  // ------------------------------------------------

  const baseQuery = centerRef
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
    .orderBy(
      "startTime",
      "asc"
    )
    .orderBy(
      FieldPath.documentId(),
      "asc"
    )
    .select(
      "dateISO",
      "startTime",
      "endTime",
      "status",
      "deleted",
      "clientId"
    );

  // ------------------------------------------------
  // RECUPERAR LOTES
  // ------------------------------------------------

  while (
    authorizedCandidates.length <
      ADMIN_HOME_UPCOMING_LIMIT
  ) {

    const remainingDocuments =
      ADMIN_HOME_MAX_SCANNED_DOCUMENTS -
      scannedDocuments;

    const batchLimit = Math.min(
      ADMIN_HOME_QUERY_BATCH_SIZE,
      remainingDocuments + 1
    );

    let query =
      baseQuery.limit(batchLimit);

    if (cursor !== undefined) {
      query = query.startAfter(cursor);
    }

    const snapshot =
      await transaction.get(query);

    if (snapshot.empty) {
      break;
    }

    scannedDocuments +=
      snapshot.docs.length;

    if (
      scannedDocuments >
        ADMIN_HOME_MAX_SCANNED_DOCUMENTS
    ) {
      throw new HttpsError(
        "resource-exhausted",
        "No se ha podido completar la consulta de proximas citas."
      );
    }

    const candidates: UpcomingAppointmentCandidate[] = [];

    for (const document of snapshot.docs) {

      const candidate =
        createUpcomingCandidate(
          document,
          fromDateISO,
          toDateISO
        );

      if (candidate !== null) {
        candidates.push(candidate);
      }
    }

    // ----------------------------------------------
    // COMPROBAR PACIENTES DEL LOTE
    // ----------------------------------------------

    await readUpcomingClientAccess(
      transaction,
      centerRef,
      candidates,
      clientAccessCache
    );

    // ----------------------------------------------
    // APLICAR PERMISOS EFECTIVOS
    // ----------------------------------------------

    for (const candidate of candidates) {

      const client =
        clientAccessCache.get(
          candidate.clientId
        );

      const access =
        resolveAppointmentAccessLevel(
          role,
          client?.exists ?? false,
          client?.data
        );

      if (access !== "full") {
        continue;
      }

      authorizedCandidates.push(candidate);

      if (
        authorizedCandidates.length >=
          ADMIN_HOME_UPCOMING_LIMIT
      ) {
        break;
      }
    }

    // ----------------------------------------------
    // COMPROBAR FIN DEL INTERVALO
    // ----------------------------------------------

    if (
      authorizedCandidates.length >=
        ADMIN_HOME_UPCOMING_LIMIT ||
      snapshot.docs.length < batchLimit
    ) {
      break;
    }

    cursor =
      snapshot.docs[
        snapshot.docs.length - 1
      ];
  }

  const appointments =
    await readAuthorizedUpcomingAppointments(
      transaction,
      centerRef,
      authorizedCandidates
    );

  return {
    fromDateISO,
    toDateISO,
    appointments,
  };
}

// ==================================================
// RECUPERAR INDICADORES DIARIOS
// ==================================================

/**
 * Recupera los indicadores de la jornada actual.
 *
 * El documento del centro y el rol efectivo deben
 * proceder de la misma transaccion.
 *
 * Los desarrolladores no realizan consultas
 * adicionales de horarios ni citas para indicadores.
 *
 * No realiza escrituras en Firestore.
 */
export async function readAdminHomeDailyMetrics(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  now: Date = new Date(),
  options: AdminHomeDailyMetricsOptions = {}
): Promise<AdminHomeMetrics> {

  // ------------------------------------------------
  // COMPROBAR PERMISOS
  // ------------------------------------------------

  const permissions =
    resolveAdminHomePermissions(role);

  // ------------------------------------------------
  // VALIDAR DOCUMENTO DEL CENTRO
  // ------------------------------------------------

  if (
    !centerSnapshot.exists ||
    !centerSnapshot.data() ||
    centerSnapshot.ref.path !== centerRef.path
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El centro no esta disponible."
    );
  }

  // ------------------------------------------------
  // INDICADORES RESTRINGIDOS
  // ------------------------------------------------

  if (
    !permissions.canViewCenterMetrics &&
    !permissions.canViewTestMetrics
  ) {
    return createRestrictedMetrics();
  }

  // ------------------------------------------------
  // FECHA ACTUAL DEL CENTRO
  // ------------------------------------------------

  const {
    dateISO,
  } = getAppointmentCurrentDateTime(now);

  const query = {
    fromDateISO: dateISO,
    toDateISO: dateISO,
  };

  // ------------------------------------------------
  // RECUPERAR DISPONIBILIDAD DE HOY
  // ------------------------------------------------

  const availabilityData =
    await readCenterAvailabilityData(
      transaction,
      centerRef,
      centerSnapshot,
      query,
      {
        maxAppointmentDocuments:
          ADMIN_HOME_MAX_DAILY_APPOINTMENT_DOCUMENTS,

        includeAppointmentClientIds:
          !permissions.canViewCenterMetrics,

        appointmentDocuments:
          options.appointmentDocuments,
      }
    );

  // ------------------------------------------------
  // CALCULAR DISPONIBILIDAD EFECTIVA
  // ------------------------------------------------

  let authorizedTestAppointments:
    AvailabilityAppointment[] | undefined;

  if (!permissions.canViewCenterMetrics) {

    const appointmentClientIds =
      availabilityData.appointmentClientIds;

    if (!appointmentClientIds) {
      throw new HttpsError(
        "failed-precondition",
        "No se han podido comprobar las citas de prueba."
      );
    }

    const candidates: {
      appointment: AvailabilityAppointment;
      clientId: string;
    }[] = [];

    for (const appointment of availabilityData.appointments) {

      if (
        appointment.deleted ||
        appointment.status === "cancelled" ||
        appointment.dateISO !== dateISO
      ) {
        continue;
      }

      const clientId = getCandidateClientId(
        appointmentClientIds.get(appointment.id)
      );

      if (clientId === null) {
        continue;
      }

      candidates.push({
        appointment,
        clientId,
      });
    }

    const clientAccess =
      options.clientAccessCache ??
      new Map<string, AdminHomeClientAccess>();

    await readUpcomingClientAccess(
      transaction,
      centerRef,
      candidates,
      clientAccess
    );

    authorizedTestAppointments = candidates
      .filter((candidate) => {

        const client = clientAccess.get(
          candidate.clientId
        );

        if (!client) {
          return false;
        }

        return resolveAppointmentAccessLevel(
          role,
          client.exists,
          client.data
        ) === "full";
      })
      .map((candidate) => candidate.appointment);
  }

  const days =
    calculateCenterAvailabilityRange(
      {
        ...availabilityData,

        appointments:
          authorizedTestAppointments ??
          availabilityData.appointments,
      },
      query,
      now
    );

  if (
    days.length !== 1 ||
    days[0].dateISO !== dateISO
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se ha podido calcular la jornada actual."
    );
  }

  // ------------------------------------------------
  // CALCULAR INDICADORES
  // ------------------------------------------------

  return calculateAdminHomeMetrics({
    role,

    dateISO,

    availability: days[0],

    appointments:
      availabilityData.appointments,

    authorizedTestAppointments,
  });
}

// ==================================================
// RECUPERAR RESUMEN COMPLETO DE INICIO
// ==================================================

/**
 * Construye la respuesta completa de Inicio.
 *
 * El rol efectivo y el documento del centro
 * deben proceder de la misma transaccion.
 *
 * Todas las operaciones utilizan la misma
 * referencia temporal.
 *
 * No realiza escrituras en Firestore.
 */
export async function readAdminHomeSummary(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  now: Date = new Date(),
  options: AdminHomeDailyMetricsOptions = {}
): Promise<GetAdminHomeResponse> {

  // ------------------------------------------------
  // PERMISOS
  // ------------------------------------------------

  const permissions =
    resolveAdminHomePermissions(role);

  // ------------------------------------------------
  // VALIDAR REFERENCIA TEMPORAL
  // ------------------------------------------------

  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La fecha del resumen no es valida."
    );
  }

  const referenceNow =
    new Date(now.getTime());

  const calculatedAt =
    referenceNow.toISOString();

  const current =
    getAppointmentCurrentDateTime(
      referenceNow
    );

  // ------------------------------------------------
  // VALIDAR CENTRO
  // ------------------------------------------------

  const centerData =
    centerSnapshot.data();

  if (
    !centerSnapshot.exists ||
    !centerData ||
    centerSnapshot.ref.path !== centerRef.path
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El centro no esta disponible."
    );
  }

  // ------------------------------------------------
  // NOMBRE DEL CENTRO
  // ------------------------------------------------

  const centerName =
    centerData.name;

  if (
    typeof centerName !== "string" ||
    centerName.trim().length === 0 ||
    centerName.length > 300
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El nombre del centro no es valido."
    );
  }

  // ------------------------------------------------
  // RECUPERAR INFORMACION DE INICIO
  // ------------------------------------------------

  const [
    metrics,
    upcoming,
  ] = await Promise.all([
    readAdminHomeDailyMetrics(
      transaction,
      centerRef,
      centerSnapshot,
      role,
      referenceNow,
      options
    ),

    readAdminHomeUpcomingAppointments(
      transaction,
      centerRef,
      role,
      referenceNow,
      options.clientAccessCache
    ),
  ]);

  // ------------------------------------------------
  // COMPROBAR COHERENCIA DE FECHAS
  // ------------------------------------------------

  if (
    upcoming.fromDateISO !==
      addAppointmentDays(
        current.dateISO,
        1
      ) ||

    upcoming.toDateISO !==
      addAppointmentDays(
        current.dateISO,
        ADMIN_HOME_UPCOMING_DAYS
      ) ||

    upcoming.appointments.length >
      ADMIN_HOME_UPCOMING_LIMIT
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El resumen de inicio es inconsistente."
    );
  }

  // ------------------------------------------------
  // RESPUESTA
  // ------------------------------------------------

  return {
    success: true,

    timezone:
      ADMIN_HOME_TIMEZONE,

    calculatedAt,

    dateISO:
      current.dateISO,

    center: {
      name: centerName.trim(),
    },

    permissions,

    metrics,

    upcoming,
  };
}


// ==================================================
// RECUPERAR INICIO UNIFICADO
// ==================================================

/**
 * Recupera toda la informacion de Inicio.
 *
 * Reutiliza los documentos de citas de hoy
 * para indicadores y listado de citas.
 *
 * La cache de pacientes pertenece exclusivamente
 * a esta ejecucion de la transaccion.
 *
 * No realiza escrituras en Firestore.
 */
export async function readAdminHomeSummaryV2(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  now: Date = new Date()
): Promise<GetAdminHomeV2Response> {

  resolveAdminHomePermissions(role);

  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La fecha del resumen no es valida."
    );
  }

  const referenceNow =
    new Date(now.getTime());

  if (
    !centerSnapshot.exists ||
    !centerSnapshot.data() ||
    centerSnapshot.ref.path !== centerRef.path
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El centro no esta disponible."
    );
  }

  // Validar el centro antes de consultar citas.
  const centerName = centerSnapshot.data()?.name;

  if (
    typeof centerName !== "string" ||
    centerName.trim().length === 0 ||
    centerName.trim().length > 300
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El nombre del centro no es valido."
    );
  }

  const { dateISO } =
    getAppointmentCurrentDateTime(referenceNow);

  const query = {
    fromDateISO: dateISO,
    toDateISO: dateISO,
  };

  // ------------------------------------------------
  // RECUPERAR CITAS DE HOY UNA SOLA VEZ
  // ------------------------------------------------

  const documents =
    await readCenterAppointmentDocuments(
      transaction,
      centerRef,
      query
    );

  // ------------------------------------------------
  // CACHE EXCLUSIVA DE LA TRANSACCION
  // ------------------------------------------------

  const clientAccessCache:
    AppointmentClientAccessCache = new Map();

  // ------------------------------------------------
  // SERIALIZAR CITAS Y RECUPERAR PACIENTES
  // ------------------------------------------------

  const appointments =
    await serializeCenterAppointmentDocuments(
      transaction,
      centerRef,
      role,
      documents,
      clientAccessCache
    );

  // ------------------------------------------------
  // CONSERVAR SOLO CITAS AUTORIZADAS DE HOY
  // ------------------------------------------------

  const todayAppointments = appointments
    .filter(
      (appointment): appointment is FullCenterAppointment =>
        appointment.visibility === "full"
    )
    .filter(
      (appointment) =>
        appointment.deleted === false &&
        appointment.status !== "cancelled" &&
        appointment.dateISO === dateISO
    )
    .sort((first, second) => {

      if (first.startTime !== second.startTime) {
        return first.startTime < second.startTime
          ? -1
          : 1;
      }

      if (first.id === second.id) {
        return 0;
      }

      return first.id < second.id
        ? -1
        : 1;
    });

  // ------------------------------------------------
  // REUTILIZAR DOCUMENTOS Y PACIENTES
  // ------------------------------------------------

  const summary =
    await readAdminHomeSummary(
      transaction,
      centerRef,
      centerSnapshot,
      role,
      referenceNow,
      {
        appointmentDocuments: documents,
        clientAccessCache,
      }
    );

  return {
    ...summary,
    todayAppointments,
  };
}
