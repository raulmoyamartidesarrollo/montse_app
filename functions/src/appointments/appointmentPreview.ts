import { HttpsError } from "firebase-functions/v2/https";

import {
  APPOINTMENT_DURATION_MINUTES,
  APPOINTMENT_TIMEZONE,
  calculateAppointmentEndTime,
} from "./appointmentValidation";

import {
  validateAppointmentRecurrence,
  generateAppointmentDates,
  type AppointmentRecurrence,
} from "./appointmentRecurrence";

import {
  calculateDayAvailability,
  getAppointmentCurrentDateTime,
} from "./appointmentAvailability";

import {
  readCenterAvailabilityData,
} from "./appointmentRepository";

import {
  assertFullAppointmentAccess,
  type AppointmentManagementRole,
} from "./appointmentAccess";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentPreviewInput {
  clientId: string;
  serviceId: string;
  dateISO: string;
  startTime: string;
  recurrence?: AppointmentRecurrence;
}

export type AppointmentPreviewStatus =
  | "available"
  | "occupied"
  | "past"
  | "closed"
  | "vacation"
  | "outside_schedule"
  | "unconfigured";

export interface AppointmentPreviewOccurrence {
  dateISO: string;
  startTime: string;
  endTime: string;
  status: AppointmentPreviewStatus;
  available: boolean;
}

// ==================================================
// VALIDAR IDENTIFICADORES
// ==================================================

function isValidDocumentId(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentPreviewInput(
  value: unknown
): AppointmentPreviewInput {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de la cita no son válidos."
    );
  }

  const input = value as Record<string, unknown>;

  const requiredKeys = [
    "clientId",
    "serviceId",
    "dateISO",
    "startTime",
  ];

  const allowedKeys = [
    ...requiredKeys,
    "recurrence",
  ];

  if (
    Object.keys(input).some(
      (key) => !allowedKeys.includes(key)
    ) ||
    requiredKeys.some(
      (key) =>
        !Object.prototype.hasOwnProperty.call(
          input,
          key
        )
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los campos de la cita no son válidos."
    );
  }

  if (
    !isValidDocumentId(input.clientId) ||
    !isValidDocumentId(input.serviceId) ||
    typeof input.dateISO !== "string" ||
    typeof input.startTime !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El paciente, servicio, fecha u hora no son válidos."
    );
  }

  calculateAppointmentEndTime(input.startTime);

  const recurrence =
    input.recurrence === undefined
      ? undefined
      : validateAppointmentRecurrence(
          input.recurrence
        );

  return {
    clientId: input.clientId,
    serviceId: input.serviceId,
    dateISO: input.dateISO,
    startTime: input.startTime,

    ...(recurrence !== undefined
      ? { recurrence }
      : {}),
  };
}

// ==================================================
// PREVISUALIZAR CITA
// ==================================================

/**
 * Valida las fechas y horas antes de consultar Firestore.
 */
function validatePreviewTiming(
  input: Omit<AppointmentPreviewInput, "clientId">,
  now: Date
) {
  const current =
    getAppointmentCurrentDateTime(now);

  const dates = generateAppointmentDates(
    input.dateISO,
    input.recurrence,
    current.dateISO
  );

  const endTime =
    calculateAppointmentEndTime(input.startTime);

  return {
    dates,
    endTime,
  };
}

export async function previewAppointment(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  input: AppointmentPreviewInput,
  now: Date = new Date()
) {
  // Validar antes de realizar lecturas de Firestore.
  validatePreviewTiming(input, now);

  const clientRef = centerRef
    .collection("clients")
    .doc(input.clientId);

  const clientSnapshot =
    await transaction.get(clientRef);

  const client = clientSnapshot.data();

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    client
  );

  if (client?.status === "inactive") {
    throw new HttpsError(
      "failed-precondition",
      "El paciente está inactivo."
    );
  }

  const availability =
    await previewAppointmentAvailability(
      transaction,
      centerRef,
      centerSnapshot,
      input,
      now
    );

  return {
    ...availability,
    clientId: input.clientId,
  };
}

// ==================================================
// PREVISUALIZAR SERVICIO Y DISPONIBILIDAD
// ==================================================

/**
 * Comprueba el servicio y la disponibilidad.
 *
 * No consulta ni crea pacientes.
 *
 * El llamador debe comprobar previamente
 * los permisos correspondientes.
 */

export async function previewAppointmentAvailability(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  input: Omit<AppointmentPreviewInput, "clientId">,
  now: Date = new Date()
) {
  const {
    dates,
    endTime,
  } = validatePreviewTiming(input, now);

  const serviceRef = centerRef
    .collection("services")
    .doc(input.serviceId);

  const serviceSnapshot =
    await transaction.get(serviceRef);

  const service = serviceSnapshot.data();

  if (
    !serviceSnapshot.exists ||
    !service ||
    service.deleted === true ||
    service.active !== true
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El servicio no está disponible."
    );
  }

  if (
    typeof service.name !== "string" ||
    service.name.trim().length === 0 ||
    service.name.trim().length > 300 ||
    typeof service.priceCents !== "number" ||
    !Number.isSafeInteger(service.priceCents) ||
    service.priceCents < 0 ||
    service.priceCents > 1000000 ||
    service.durationMinutes !==
      APPOINTMENT_DURATION_MINUTES
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La configuración del servicio no es válida para reservar citas."
    );
  }

  // ------------------------------------------------
  // DISPONIBILIDAD DE LAS FECHAS
  // ------------------------------------------------

  const occurrences:
    AppointmentPreviewOccurrence[] = [];

  for (const dateISO of dates) {
    const data =
      await readCenterAvailabilityData(
        transaction,
        centerRef,
        centerSnapshot,
        {
          fromDateISO: dateISO,
          toDateISO: dateISO,
        }
      );

    const availability =
      calculateDayAvailability(
        {
          dateISO,
          ...data,
        },
        now
      );

    let status: AppointmentPreviewStatus;

    if (availability.source === "vacation") {
      status = "vacation";

    } else if (
      availability.source === "unconfigured"
    ) {
      status = "unconfigured";

    } else if (availability.closed) {
      status = "closed";

    } else {
      const slot = availability.slots.find(
        (item) =>
          item.startTime === input.startTime
      );

      status =
        slot?.status ?? "outside_schedule";
    }

    occurrences.push({
      dateISO,
      startTime: input.startTime,
      endTime,
      status,
      available: status === "available",
    });
  }

  // ------------------------------------------------
  // RESUMEN
  // ------------------------------------------------

  const available = occurrences.filter(
    (item) => item.available
  ).length;

  return {
    success: true,

    timezone: APPOINTMENT_TIMEZONE,

    durationMinutes:
      APPOINTMENT_DURATION_MINUTES,

    calculatedAt: now.toISOString(),

    serviceId: input.serviceId,

    serviceName: service.name.trim(),
    priceCents: service.priceCents,
    currency: "EUR" as const,

    occurrences,

    summary: {
      total: occurrences.length,
      available,
      conflicts:
        occurrences.length - available,
      allAvailable:
        available === occurrences.length,
    },
  };
}
