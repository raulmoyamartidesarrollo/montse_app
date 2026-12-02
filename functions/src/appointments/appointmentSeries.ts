import { createHash } from "node:crypto";

import { HttpsError } from "firebase-functions/v2/https";

import {
  APPOINTMENT_TIMEZONE,
  MAX_APPOINTMENTS_PER_SERIES,
  calculateAppointmentEndTime,
  validateAppointmentNotes,
} from "./appointmentValidation";

import {
  addAppointmentDays,
  validateAppointmentBookingDate,
} from "./appointmentRecurrence";

import {
  calculateDayAvailability,
  getAppointmentCurrentDateTime,
  isAppointmentSlotPast,
} from "./appointmentAvailability";

import {
  readCenterAvailabilityData,
} from "./appointmentRepository";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
  type FullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  assertFullAppointmentAccess,
  type AppointmentManagementRole,
} from "./appointmentAccess";

import {
  type AppointmentPreviewStatus,
} from "./appointmentPreview";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

// ==================================================
// TIPOS
// ==================================================

export type AppointmentSeriesUpdateScope =
  | "following"
  | "all";

export interface AppointmentSeriesPreviewInput {
  appointmentId: string;
  scope: AppointmentSeriesUpdateScope;
  serviceId: string;
  dateISO: string;
  startTime: string;
  notes: string;
}

export interface AppointmentSeriesPreviewOccurrence {
  appointmentId: string;

  originalDateISO: string;
  originalStartTime: string;
  originalEndTime: string;

  dateISO: string;
  startTime: string;
  endTime: string;

  status: AppointmentPreviewStatus;
  available: boolean;
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentSeriesPreviewInput(
  value: unknown
): AppointmentSeriesPreviewInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de la serie no son válidos."
    );
  }

  const input = value as Record<string, unknown>;

  const keys = [
    "appointmentId",
    "scope",
    "serviceId",
    "dateISO",
    "startTime",
    "notes",
  ];

  if (
    Object.keys(input).length !== keys.length ||
    !keys.every((key) =>
      Object.prototype.hasOwnProperty.call(
        input,
        key
      )
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La petición contiene campos no válidos."
    );
  }

  if (
    input.scope !== "following" &&
    input.scope !== "all"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El alcance de modificación no es válido."
    );
  }

  if (
    !isValidSpecialScheduleDate(input.dateISO) ||
    typeof input.startTime !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha o la hora no son válidas."
    );
  }

  calculateAppointmentEndTime(input.startTime);

  return {
    appointmentId:
      validateAppointmentDocumentId(
        input.appointmentId
      ),

    scope: input.scope,

    serviceId:
      validateAppointmentDocumentId(
        input.serviceId
      ),

    dateISO: input.dateISO,
    startTime: input.startTime,

    notes:
      validateAppointmentNotes(input.notes),
  };
}

// ==================================================
// CALCULAR DESPLAZAMIENTO DE FECHAS
// ==================================================

export function calculateSeriesDateOffset(
  originalDateISO: string,
  newDateISO: string
): number {

  if (
    !isValidSpecialScheduleDate(originalDateISO) ||
    !isValidSpecialScheduleDate(newDateISO)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Las fechas de modificación no son válidas."
    );
  }

  const original = Date.parse(
    originalDateISO + "T12:00:00.000Z"
  );

  const target = Date.parse(
    newDateISO + "T12:00:00.000Z"
  );

  return Math.round(
    (target - original) / 86400000
  );
}

// ==================================================
// COMPROBAR SI UNA CITA PUEDE MODIFICARSE
// ==================================================

export function isSeriesAppointmentEditable(
  appointment: FullCenterAppointment,
  now: Date
): boolean {

  return (
    !appointment.deleted &&
    (
      appointment.status === "pending" ||
      appointment.status === "confirmed"
    ) &&
    appointment.clinicalEpisodeId === null &&
    appointment.clinicalSessionId === null &&
    !isAppointmentSlotPast(
      appointment.dateISO,
      appointment.startTime,
      now
    )
  );
}

// ==================================================
// PREVISUALIZAR MODIFICACIÓN DE SERIE
// ==================================================

export async function previewAppointmentSeries(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  role: AppointmentManagementRole,
  input: AppointmentSeriesPreviewInput,
  now: Date = new Date()
) {

  const current =
    getAppointmentCurrentDateTime(now);

  validateAppointmentBookingDate(
    input.dateISO,
    current.dateISO
  );

  const selectedSnapshot =
    await transaction.get(
      centerRef
        .collection("appointments")
        .doc(input.appointmentId)
    );

  if (!selectedSnapshot.exists) {
    throw new HttpsError(
      "not-found",
      "La cita no existe."
    );
  }

  const selectedClientId =
    validateAppointmentDocumentId(
      selectedSnapshot.data()?.clientId
    );

  const clientSnapshot =
    await transaction.get(
      centerRef
        .collection("clients")
        .doc(selectedClientId)
    );

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    clientSnapshot.data()
  );

  if (
    clientSnapshot.data()?.status === "inactive"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El paciente está inactivo."
    );
  }

  const selected =
    serializeFullCenterAppointment(
      selectedSnapshot
    );

  if (
    selected.recurrenceId === null ||
    !isSeriesAppointmentEditable(selected, now)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La cita no pertenece a una serie modificable."
    );
  }

  const recurrenceId = selected.recurrenceId;

  // ------------------------------------------------
  // RECUPERAR SERIE Y SERVICIO
  // ------------------------------------------------

  const [
    seriesSnapshot,
    appointmentsSnapshot,
    serviceSnapshot,
  ] = await Promise.all([
    transaction.get(
      centerRef
        .collection("appointmentSeries")
        .doc(recurrenceId)
    ),

    transaction.get(
      centerRef
        .collection("appointments")
        .where(
          "recurrenceId",
          "==",
          recurrenceId
        )
        .limit(MAX_APPOINTMENTS_PER_SERIES + 1)
    ),

    transaction.get(
      centerRef
        .collection("services")
        .doc(input.serviceId)
    ),
  ]);

  if (
    !seriesSnapshot.exists ||
    appointmentsSnapshot.size >
      MAX_APPOINTMENTS_PER_SERIES
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La configuración de la serie no es válida."
    );
  }

  const service = serviceSnapshot.data();

  if (
    !serviceSnapshot.exists ||
    !service ||
    service.active !== true ||
    service.deleted === true ||
    typeof service.name !== "string" ||
    service.name.trim().length === 0 ||
    service.name.trim().length > 300 ||
    service.durationMinutes !== 60 ||
    typeof service.priceCents !== "number" ||
    !Number.isSafeInteger(service.priceCents) ||
    service.priceCents < 0 ||
    service.priceCents > 1000000
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El servicio seleccionado no está disponible."
    );
  }

  // ------------------------------------------------
  // VALIDAR PACIENTES DE LA SERIE
  // ------------------------------------------------

  const appointments =
    appointmentsSnapshot.docs.map((document) => {

      if (
        document.data().clientId !==
        selectedClientId
      ) {
        throw new HttpsError(
          "failed-precondition",
          "La serie contiene citas de distintos pacientes."
        );
      }

      return serializeFullCenterAppointment(
        document
      );
    });

  // ------------------------------------------------
  // SELECCIONAR CITAS AFECTADAS
  // ------------------------------------------------

  const affected = appointments
    .filter((appointment) => {

      if (
        !isSeriesAppointmentEditable(
          appointment,
          now
        )
      ) {
        return false;
      }

      if (input.scope === "all") {
        return true;
      }

      return (
        appointment.dateISO >
          selected.dateISO ||
        (
          appointment.dateISO ===
            selected.dateISO &&
          appointment.startTime >=
            selected.startTime
        )
      );
    })
    .sort((a, b) =>
      a.dateISO.localeCompare(b.dateISO) ||
      a.startTime.localeCompare(b.startTime) ||
      a.id.localeCompare(b.id)
    );

  if (affected.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      "No existen citas modificables."
    );
  }

  const offset =
    calculateSeriesDateOffset(
      selected.dateISO,
      input.dateISO
    );

  const endTime =
    calculateAppointmentEndTime(
      input.startTime
    );

  const occurrences:
    AppointmentSeriesPreviewOccurrence[] = [];

  // ------------------------------------------------
  // COMPROBAR NUEVOS HORARIOS
  // ------------------------------------------------

  for (const appointment of affected) {

    const dateISO =
      addAppointmentDays(
        appointment.dateISO,
        offset
      );

    validateAppointmentBookingDate(
      dateISO,
      current.dateISO
    );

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

          excludedAppointmentId:
            appointment.id,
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

    // Evitar que dos citas de la propia
    // modificación terminen en el mismo hueco.

    if (
      status === "available" &&
      occurrences.some((item) =>
        item.available &&
        item.dateISO === dateISO &&
        item.startTime === input.startTime
      )
    ) {
      status = "occupied";
    }

    occurrences.push({
      appointmentId: appointment.id,

      originalDateISO: appointment.dateISO,
      originalStartTime: appointment.startTime,
      originalEndTime: appointment.endTime,

      dateISO,
      startTime: input.startTime,
      endTime,

      status,
      available: status === "available",
    });
  }

  const available = occurrences.filter(
    (item) => item.available
  ).length;

  const previewFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        recurrenceId,
        input: {
          appointmentId: input.appointmentId,
          scope: input.scope,
          serviceId: input.serviceId,
          dateISO: input.dateISO,
          startTime: input.startTime,
          notes: input.notes,
        },
        service: {
          name: service.name.trim(),
          priceCents: service.priceCents,
        },
        appointments: affected.map((appointment) => ({
          id: appointment.id,
          updatedAt: appointment.updatedAt,
          status: appointment.status,
          serviceId: appointment.serviceId,
          serviceName: appointment.serviceName,
          priceCents: appointment.priceCents,
          notes: appointment.notes,
        })),
        occurrences,
      })
    )
    .digest("hex");

  return {
    success: true,

    previewFingerprint,

    recurrenceId,

    timezone: APPOINTMENT_TIMEZONE,

    calculatedAt: now.toISOString(),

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
