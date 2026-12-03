import { HttpsError } from "firebase-functions/v2/https";

import {
  Timestamp,
} from "firebase-admin/firestore";

import {
  APPOINTMENT_DURATION_MINUTES,
  APPOINTMENT_TIMEZONE,
  appointmentBlocksAvailability,
  validateAppointmentNotes,
  type AppointmentStatus,
} from "./appointmentValidation";

import {
  serializeAvailabilityAppointment,
} from "./appointmentSerializers";

// ==================================================
// TIPOS
// ==================================================

export interface CenterAppointmentDateRange {
  dateISO: string;
  startTime: string;
  endTime: string;
}

export interface SerializedAppointmentSessionPackageRefund {
  movementId: string;

  refundedAt: string;
  refundedBy: string;

  reason: string;
}

export interface SerializedAppointmentSessionPackageUsage {
  packageId: string;
  movementId: string;

  consumedAt: string;
  consumedBy: string;

  refund: SerializedAppointmentSessionPackageRefund | null;
}

export interface FullCenterAppointment
  extends CenterAppointmentDateRange {

  visibility: "full";

  id: string;

  clientId: string;
  patientName: string;

  serviceId: string;
  serviceName: string;

  priceCents: number;
  currency: "EUR";

  durationMinutes: number;
  timezone: typeof APPOINTMENT_TIMEZONE;

  status: AppointmentStatus;
  source: "admin" | "patient";

  notes: string;

  recurrenceId: string | null;

  clinicalEpisodeId: string | null;
  clinicalSessionId: string | null;

  sessionPackageUsage:
    SerializedAppointmentSessionPackageUsage | null;

  deleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;

  cancelledAt: string | null;
  cancelledBy: string | null;

  createdAt: string | null;
  createdBy: string;

  updatedAt: string | null;
  updatedBy: string;

  // Versión precisa para control de concurrencia.
  version: string;
}

export interface RestrictedCenterAppointment
  extends CenterAppointmentDateRange {

  visibility: "restricted";

  durationMinutes: typeof APPOINTMENT_DURATION_MINUTES;
}

export type CenterAgendaAppointment =
  | FullCenterAppointment
  | RestrictedCenterAppointment;

// ==================================================
// VALIDAR IDENTIFICADORES
// ==================================================

export function validateAppointmentDocumentId(
  value: unknown
): string {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(value) ||
    /^__.*__$/.test(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El identificador no es válido."
    );
  }

  return value;
}

// ==================================================
// VALIDAR REFERENCIAS OPCIONALES
// ==================================================

export function validateNullableAppointmentId(
  value: unknown
): string | null {
  if (value === null) {
    return null;
  }

  return validateAppointmentDocumentId(value);
}

// ==================================================
// VALIDAR TEXTO OBLIGATORIO
// ==================================================

function validateRequiredText(
  value: unknown,
  maxLength: number
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maxLength
  ) {
    throw new Error(
      "Existe un campo de texto no válido."
    );
  }

  return value.trim();
}

// ==================================================
// VALIDAR IDENTIFICADORES DE AUDITORÍA
// ==================================================

function validateAuditUserId(
  value: unknown
): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value
  ) {
    throw new Error(
      "El usuario de auditoría no es válido."
    );
  }

  return value;
}

function validateNullableAuditUserId(
  value: unknown
): string | null {
  if (value === null) {
    return null;
  }

  return validateAuditUserId(value);
}

// ==================================================
// SERIALIZAR TIMESTAMP
// ==================================================

export function serializeAppointmentTimestamp(
  value: unknown
): string | null {
  if (value === null) {
    return null;
  }

  if (!(value instanceof Timestamp)) {
    throw new HttpsError(
      "failed-precondition",
      "La fecha de auditoría almacenada no es válida."
    );
  }

  return value.toDate().toISOString();
}

// ==================================================
// SERIALIZAR DEVOLUCIÓN DE BONO
// ==================================================

export function serializeAppointmentSessionPackageRefund(
  value: unknown,
  originalMovementId: string,
  consumedAt: Timestamp
): SerializedAppointmentSessionPackageRefund | null {

  if (value === undefined || value === null) {
    return null;
  }

  if (
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La devolución del bono no es válida."
    );
  }

  const refund =
    value as Record<string, unknown>;

  const movementId =
    validateAppointmentDocumentId(
      refund.movementId
    );

  const refundedAt =
    serializeAppointmentTimestamp(
      refund.refundedAt
    );

  const refundedBy =
    validateAuditUserId(
      refund.refundedBy
    );

  const reason =
    validateRequiredText(
      refund.reason,
      300
    );

  const refundTimestamp =
    refund.refundedAt;

  if (
    movementId === originalMovementId ||
    refundedAt === null ||
    !(refundTimestamp instanceof Timestamp) ||
    refundTimestamp.seconds < consumedAt.seconds ||
    (
      refundTimestamp.seconds === consumedAt.seconds &&
      refundTimestamp.nanoseconds < consumedAt.nanoseconds
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La devolución del bono es inconsistente."
    );
  }

  return {
    movementId,
    refundedAt,
    refundedBy,
    reason,
  };
}

// ==================================================
// SERIALIZAR CONSUMO DE BONO
// ==================================================

export function serializeAppointmentSessionPackageUsage(
  value: unknown
): SerializedAppointmentSessionPackageUsage | null {

  // Compatibilidad con citas anteriores.

  if (value === undefined || value === null) {
    return null;
  }

  try {

    if (
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      throw new Error(
        "El consumo del bono no es válido."
      );
    }

    const usage =
      value as Record<string, unknown>;

    const packageId =
      validateAppointmentDocumentId(
        usage.packageId
      );

    const movementId =
      validateAppointmentDocumentId(
        usage.movementId
      );

    const consumedAt =
      serializeAppointmentTimestamp(
        usage.consumedAt
      );

    const consumedBy =
      validateAuditUserId(
        usage.consumedBy
      );

    if (consumedAt === null) {
      throw new Error(
        "Falta la fecha del consumo."
      );
    }

    const consumedTimestamp =
      usage.consumedAt;

    if (!(consumedTimestamp instanceof Timestamp)) {
      throw new Error(
        "La fecha del consumo no es válida."
      );
    }

    const refund =
      serializeAppointmentSessionPackageRefund(
        usage.refund,
        movementId,
        consumedTimestamp
      );

    return {
      packageId,
      movementId,
      consumedAt,
      consumedBy,
      refund,
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "El consumo del bono asociado a la cita no es válido."
    );
  }
}

// ==================================================
// VERSION DE CONCURRENCIA
// ==================================================

export function serializeAppointmentVersion(
  value: unknown
): string {

  if (!(value instanceof Timestamp)) {
    throw new HttpsError(
      "failed-precondition",
      "La versión de la cita no es válida."
    );
  }

  return (
    String(value.seconds) +
    ":" +
    String(value.nanoseconds).padStart(9, "0")
  );
}

// ==================================================
// SERIALIZAR CITA COMPLETA
// ==================================================

/**
 * Serializa todos los campos autorizados de una cita.
 *
 * El control de acceso debe realizarse antes
 * de invocar esta función.
 *
 * No devuelve campos adicionales del documento.
 */
export function serializeFullCenterAppointment(
  document: FirebaseFirestore.DocumentSnapshot
): FullCenterAppointment {

  try {
    const data = document.data();

    if (!document.exists || !data) {
      throw new Error(
        "La cita no existe."
      );
    }

    // ------------------------------------------------
    // VALIDAR OCUPACIÓN
    // ------------------------------------------------

    const occupancy =
      serializeAvailabilityAppointment(document);

    // ------------------------------------------------
    // IDENTIFICADORES
    // ------------------------------------------------

    const id =
      validateAppointmentDocumentId(document.id);

    const clientId =
      validateAppointmentDocumentId(data.clientId);

    const serviceId =
      validateAppointmentDocumentId(data.serviceId);

    // ------------------------------------------------
    // PACIENTE Y SERVICIO
    // ------------------------------------------------

    const patientName =
      validateRequiredText(
        data.patientName,
        300
      );

    const serviceName =
      validateRequiredText(
        data.serviceName,
        300
      );

    // ------------------------------------------------
    // PRECIO
    // ------------------------------------------------

    const priceCents = data.priceCents;

    if (
      typeof priceCents !== "number" ||
      !Number.isSafeInteger(priceCents) ||
      priceCents < 0 ||
      priceCents > 1000000
    ) {
      throw new Error(
        "El precio de la cita no es válido."
      );
    }

    if (data.currency !== "EUR") {
      throw new Error(
        "La moneda de la cita no es válida."
      );
    }

    // ------------------------------------------------
    // DURACIÓN Y ZONA HORARIA
    // ------------------------------------------------

    if (
      data.durationMinutes !==
      APPOINTMENT_DURATION_MINUTES
    ) {
      throw new Error(
        "La duración de la cita no es válida."
      );
    }

    if (
      data.timezone !== APPOINTMENT_TIMEZONE
    ) {
      throw new Error(
        "La zona horaria no es válida."
      );
    }

    // ------------------------------------------------
    // ORIGEN
    // ------------------------------------------------

    const source = data.source;

    if (
      source !== "admin" &&
      source !== "patient"
    ) {
      throw new Error(
        "El origen de la cita no es válido."
      );
    }

    // ------------------------------------------------
    // OBSERVACIONES
    // ------------------------------------------------

    const notes =
      validateAppointmentNotes(data.notes);

    // ------------------------------------------------
    // REFERENCIAS OPCIONALES
    // ------------------------------------------------

    const recurrenceId =
      validateNullableAppointmentId(
        data.recurrenceId
      );

    const clinicalEpisodeId =
      validateNullableAppointmentId(
        data.clinicalEpisodeId
      );

    const clinicalSessionId =
      validateNullableAppointmentId(
        data.clinicalSessionId
      );

    if (
      clinicalSessionId !== null &&
      clinicalEpisodeId === null
    ) {
      throw new Error(
        "Existe una sesión sin episodio clínico."
      );
    }

    // ------------------------------------------------
    // CONSUMO DE BONO
    // ------------------------------------------------

    const sessionPackageUsage =
      serializeAppointmentSessionPackageUsage(
        data.sessionPackageUsage
      );

    if (
      sessionPackageUsage !== null &&
      occupancy.status !== "completed" &&
      occupancy.status !== "cancelled" &&
      occupancy.status !== "no_show"
    ) {
      throw new Error(
        "El estado de la cita no permite un consumo de bono."
      );
    }

    // ------------------------------------------------
    // ELIMINACIÓN
    // ------------------------------------------------

    const deletedAt =
      serializeAppointmentTimestamp(
        data.deletedAt
      );

    const deletedBy =
      validateNullableAuditUserId(
        data.deletedBy
      );

    if (occupancy.deleted) {
      if (
        deletedAt === null ||
        deletedBy === null
      ) {
        throw new Error(
          "Falta la auditoría de eliminación."
        );
      }
    } else if (
      deletedAt !== null ||
      deletedBy !== null
    ) {
      throw new Error(
        "La auditoría de eliminación es inconsistente."
      );
    }

    // ------------------------------------------------
    // CANCELACIÓN
    // ------------------------------------------------

    const cancelledAt =
      serializeAppointmentTimestamp(
        data.cancelledAt
      );

    const cancelledBy =
      validateNullableAuditUserId(
        data.cancelledBy
      );

    if (occupancy.status === "cancelled") {
      if (
        cancelledAt === null ||
        cancelledBy === null
      ) {
        throw new Error(
          "Falta la auditoría de cancelación."
        );
      }
    } else if (
      cancelledAt !== null ||
      cancelledBy !== null
    ) {
      throw new Error(
        "La auditoría de cancelación es inconsistente."
      );
    }

    // ------------------------------------------------
    // AUDITORÍA
    // ------------------------------------------------

    const createdAt =
      serializeAppointmentTimestamp(
        data.createdAt
      );

    const updatedAt =
      serializeAppointmentTimestamp(
        data.updatedAt
      );

    const createdBy =
      validateAuditUserId(data.createdBy);

    const updatedBy =
      validateAuditUserId(data.updatedBy);

    if (
      createdAt === null ||
      updatedAt === null
    ) {
      throw new Error(
        "Faltan las fechas de auditoría."
      );
    }

    const createdTimestamp = data.createdAt;
    const updatedTimestamp = data.updatedAt;

    if (
      !(createdTimestamp instanceof Timestamp) ||
      !(updatedTimestamp instanceof Timestamp)
    ) {
      throw new Error(
        "Las fechas de auditoría no son válidas."
      );
    }

    if (
      updatedTimestamp.seconds <
        createdTimestamp.seconds ||
      (
        updatedTimestamp.seconds ===
          createdTimestamp.seconds &&
        updatedTimestamp.nanoseconds <
          createdTimestamp.nanoseconds
      )
    ) {
      throw new Error(
        "La fecha de modificación es inconsistente."
      );
    }

    // ------------------------------------------------
    // RESPUESTA COMPLETA
    // ------------------------------------------------

    return {
      visibility: "full",

      id,

      clientId,
      patientName,

      serviceId,
      serviceName,

      priceCents,
      currency: "EUR",

      dateISO: occupancy.dateISO,
      startTime: occupancy.startTime,
      endTime: occupancy.endTime,

      durationMinutes:
        APPOINTMENT_DURATION_MINUTES,

      timezone:
        APPOINTMENT_TIMEZONE,

      status: occupancy.status,
      source,

      notes,

      recurrenceId,

      clinicalEpisodeId,
      clinicalSessionId,

      sessionPackageUsage,

      deleted: occupancy.deleted,
      deletedAt,
      deletedBy,

      cancelledAt,
      cancelledBy,

      createdAt,
      createdBy,

      updatedAt,
      updatedBy,

      version:
        serializeAppointmentVersion(
          updatedTimestamp
        ),
    };

  } catch {
    throw new HttpsError(
      "failed-precondition",
      "Existe una cita almacenada cuyos datos no son válidos."
    );
  }
}

// ==================================================
// SERIALIZAR CITA RESTRINGIDA
// ==================================================

/**
 * Devuelve exclusivamente un bloque de ocupación.
 *
 * No incluye identificadores, datos personales,
 * estado, servicio, precio ni información clínica.
 *
 * Las citas canceladas o eliminadas no se muestran.
 */
export function serializeRestrictedCenterAppointment(
  document: FirebaseFirestore.DocumentSnapshot
): RestrictedCenterAppointment | null {

  const occupancy =
    serializeAvailabilityAppointment(document);

  if (!appointmentBlocksAvailability(occupancy)) {
    return null;
  }

  return {
    visibility: "restricted",

    dateISO: occupancy.dateISO,

    startTime: occupancy.startTime,
    endTime: occupancy.endTime,

    durationMinutes:
      APPOINTMENT_DURATION_MINUTES,
  };
}
