import { HttpsError } from "firebase-functions/v2/https";

// ==================================================
// TIPOS
// ==================================================

export type AppointmentManagementRole =
  | "owner"
  | "developer";

export type AppointmentAccessLevel =
  | "full"
  | "restricted";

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

// ==================================================
// RESOLVER PERMISOS DE GESTIÓN
// ==================================================

/**
 * Determina el rol efectivo del usuario
 * para gestionar la agenda del centro.
 *
 * El usuario y el centro deben haberse leído
 * previamente desde Firestore.
 *
 * La autenticación y el estado de la cuenta
 * deben comprobarse antes de invocar esta función.
 */
export function resolveAppointmentManagementRole(
  uid: string,
  centerId: string,
  userData: unknown,
  centerData: unknown
): AppointmentManagementRole {

  if (
    typeof uid !== "string" ||
    uid.trim().length === 0 ||
    typeof centerId !== "string" ||
    centerId.trim().length === 0
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para gestionar la agenda."
    );
  }

  if (
    !isRecord(userData) ||
    !isRecord(centerData)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se ha encontrado el usuario o el centro."
    );
  }

  if (userData.centerId !== centerId) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para gestionar este centro."
    );
  }

  const roles: unknown[] =
    Array.isArray(userData.roles)
      ? userData.roles
      : [];

  // ------------------------------------------------
  // OWNER
  // ------------------------------------------------

  const isOwner =
    roles.includes("owner") &&
    centerData.ownerActivated === true &&
    centerData.ownerUid === uid;

  if (isOwner) {
    return "owner";
  }

  // ------------------------------------------------
  // DEVELOPER
  // ------------------------------------------------

  const isDeveloper =
    roles.includes("developer");

  if (isDeveloper) {
    return "developer";
  }

  // ------------------------------------------------
  // ACCESO DENEGADO
  // ------------------------------------------------

  throw new HttpsError(
    "permission-denied",
    "No tienes permisos para gestionar la agenda."
  );
}

// ==================================================
// RESOLVER VISIBILIDAD DE UNA CITA
// ==================================================

/**
 * Determina si pueden mostrarse los datos
 * completos de una cita.
 *
 * La información del paciente debe proceder
 * de su documento actual en Firestore.
 *
 * No se utilizan indicadores de paciente de prueba
 * almacenados dentro de la propia cita.
 */
export function resolveAppointmentAccessLevel(
  role: AppointmentManagementRole,
  clientExists: boolean,
  clientData: unknown
): AppointmentAccessLevel {

  // ------------------------------------------------
  // VALIDAR ROL
  // ------------------------------------------------

  if (
    role !== "owner" &&
    role !== "developer"
  ) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para consultar esta cita."
    );
  }

  // ------------------------------------------------
  // PACIENTE INEXISTENTE
  // ------------------------------------------------

  if (
    clientExists !== true ||
    !isRecord(clientData)
  ) {
    return "restricted";
  }

  // ------------------------------------------------
  // PACIENTE ELIMINADO O ESTADO INCONSISTENTE
  // ------------------------------------------------

  if (
    clientData.deleted !== undefined &&
    clientData.deleted !== false
  ) {
    return "restricted";
  }

  // ------------------------------------------------
  // OWNER
  // ------------------------------------------------

  if (role === "owner") {
    return "full";
  }

  // ------------------------------------------------
  // DEVELOPER
  // ------------------------------------------------

  if (clientData.isTest === true) {
    return "full";
  }

  return "restricted";
}

// ==================================================
// COMPROBAR ACCESO COMPLETO
// ==================================================

/**
 * Impide acceder a información completa
 * de pacientes no autorizados.
 *
 * También podrá reutilizarse como una de las
 * comprobaciones de las futuras operaciones
 * de creación y modificación de citas.
 */
export function assertFullAppointmentAccess(
  role: AppointmentManagementRole,
  clientExists: boolean,
  clientData: unknown
): void {

  const accessLevel =
    resolveAppointmentAccessLevel(
      role,
      clientExists,
      clientData
    );

  if (accessLevel !== "full") {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para acceder a esta cita."
    );
  }
}
