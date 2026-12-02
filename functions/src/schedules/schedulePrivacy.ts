import { HttpsError } from "firebase-functions/v2/https";

import {
  resolveAppointmentManagementRole,
  type AppointmentManagementRole,
} from "../appointments/appointmentAccess";

// ==================================================
// TIPOS
// ==================================================

export interface SchedulePermissions {
  role: AppointmentManagementRole;
  ownerActivated: boolean;
  canWriteSchedules: boolean;
  canReadPrivateReasons: boolean;
}

export type ScheduleReasonSource =
  | "weekly"
  | "special"
  | "vacation"
  | "unconfigured";

// ==================================================
// MOTIVOS PÚBLICOS
// ==================================================

export const PUBLIC_SPECIAL_SCHEDULE_REASON =
  "Horario especial";

export const PUBLIC_VACATION_REASON =
  "Vacaciones";

export const PUBLIC_UNCONFIGURED_REASON =
  "Horario semanal no configurado.";

// ==================================================
// RESOLVER PERMISOS DE HORARIOS
// ==================================================

/**
 * Resuelve los permisos efectivos del usuario.
 *
 * Owner:
 * - Debe estar activado y vinculado al centro.
 * - Puede consultar y modificar los horarios.
 *
 * Developer:
 * - Antes de la activación puede gestionar horarios.
 * - Después de la activación solo puede consultarlos.
 * - Después de la activación no puede consultar
 *   los motivos privados.
 *
 * Los documentos del usuario y centro deben
 * recuperarse dentro de la misma transacción.
 */
export function resolveSchedulePermissions(
  uid: string,
  centerId: string,
  userData: unknown,
  centerData: unknown
): SchedulePermissions {

  const role =
    resolveAppointmentManagementRole(
      uid,
      centerId,
      userData,
      centerData
    );

  const center =
    centerData as Record<string, unknown>;

  // No interpretar valores ausentes o incorrectos
  // como autorización para modificar el centro.

  if (
    typeof center.ownerActivated !== "boolean"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El estado de activación del centro no es válido."
    );
  }

  const ownerActivated =
    center.ownerActivated;

  const hasFullScheduleAccess =
    role === "owner" ||
    (
      role === "developer" &&
      ownerActivated === false
    );

  return {
    role,
    ownerActivated,

    canWriteSchedules:
      hasFullScheduleAccess,

    canReadPrivateReasons:
      hasFullScheduleAccess,
  };
}

// ==================================================
// COMPROBAR PERMISOS DE ESCRITURA
// ==================================================

/**
 * Impide modificar los horarios operativos
 * cuando el developer ya no tiene autorización.
 *
 * Debe ejecutarse dentro de la transacción
 * que realiza la escritura.
 */
export function assertScheduleWriteAccess(
  permissions: SchedulePermissions
): void {

  const allowed =
    permissions?.canWriteSchedules === true &&
    (
      (
        permissions.role === "owner" &&
        permissions.ownerActivated === true
      ) ||
      (
        permissions.role === "developer" &&
        permissions.ownerActivated === false
      )
    );

  if (!allowed) {
    throw new HttpsError(
      "permission-denied",
      "No tienes permisos para modificar los horarios del centro."
    );
  }
}

// ==================================================
// SERIALIZAR MOTIVOS SEGÚN PERMISOS
// ==================================================

/**
 * Conserva el motivo original para los usuarios
 * autorizados.
 *
 * Para el developer, después de la activación,
 * devuelve exclusivamente etiquetas genéricas.
 *
 * No modifica los datos almacenados.
 */
export function serializeScheduleReason(
  source: ScheduleReasonSource,
  reason: string,
  permissions: SchedulePermissions
): string {

  if (
    source !== "weekly" &&
    source !== "special" &&
    source !== "vacation" &&
    source !== "unconfigured"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El origen del horario no es válido."
    );
  }

  if (typeof reason !== "string") {
    throw new HttpsError(
      "failed-precondition",
      "El motivo del horario no es válido."
    );
  }

  if (source === "weekly") {
    return "";
  }

  if (source === "unconfigured") {
    return PUBLIC_UNCONFIGURED_REASON;
  }

  const canReadPrivateReasons =
    permissions?.canReadPrivateReasons === true &&
    (
      (
        permissions.role === "owner" &&
        permissions.ownerActivated === true
      ) ||
      (
        permissions.role === "developer" &&
        permissions.ownerActivated === false
      )
    );

  if (canReadPrivateReasons) {
    return reason;
  }

  if (source === "special") {
    return PUBLIC_SPECIAL_SCHEDULE_REASON;
  }

  return PUBLIC_VACATION_REASON;
}
