import { HttpsError } from "firebase-functions/v2/https";

import {
  scheduleTimeToMinutes,
} from "../schedules/weeklySchedule";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

import {
  appointmentBlocksAvailability,
  isValidAppointmentStatus,
  validateAppointmentTimeRange,
} from "../appointments/appointmentValidation";

import {
  type AvailabilityAppointment,
  type AvailabilityDay,
} from "../appointments/appointmentAvailability";

import {
  type AppointmentManagementRole,
} from "../appointments/appointmentAccess";

import {
  type AdminHomeMetrics,
  type AdminHomeOccupancy,
  type AdminHomeOccupancyStatus,
  type AdminHomePermissions,
} from "./adminHomeTypes";

// ==================================================
// TIPOS INTERNOS
// ==================================================

interface MinuteInterval {
  start: number;
  end: number;
}

export interface CalculateAdminHomeMetricsInput {
  role: AppointmentManagementRole;

  authorizedTestAppointments?:
    readonly AvailabilityAppointment[];

  dateISO: string;

  availability: AvailabilityDay;

  appointments: readonly AvailabilityAppointment[];
}

// ==================================================
// PERMISOS
// ==================================================

/**
 * El rol debe haber sido resuelto previamente
 * por el backend mediante los permisos efectivos
 * del usuario y del centro.
 */
export function resolveAdminHomePermissions(
  role: AppointmentManagementRole
): AdminHomePermissions {

  if (role === "owner") {
    return {
      canViewCenterMetrics: true,
      canViewTestAppointments: true,
      canViewTestMetrics: true,
    };
  }

  if (role === "developer") {
    return {
      canViewCenterMetrics: false,
      canViewTestAppointments: true,
      canViewTestMetrics: true,
    };
  }

  throw new HttpsError(
    "permission-denied",
    "No tienes permisos para consultar el inicio."
  );
}

// ==================================================
// OCUPACION NO DISPONIBLE
// ==================================================

function createUnavailableOccupancy(
  status: Exclude<AdminHomeOccupancyStatus, "open">
): AdminHomeOccupancy {

  return {
    percentage: null,
    bookableMinutes: null,
    occupiedMinutes: null,
    status,
  };
}

// ==================================================
// INDICADORES RESTRINGIDOS
// ==================================================

export function createRestrictedMetrics(): AdminHomeMetrics {

  return {
    appointmentsToday: null,

    pendingToday: null,

    completedToday: null,

    occupancy: createUnavailableOccupancy(
      "restricted"
    ),
  };
}

// ==================================================
// CONVERTIR INTERVALO HORARIO A MINUTOS
// ==================================================

function createMinuteInterval(
  startTime: string,
  endTime: string
): MinuteInterval {

  const start =
    scheduleTimeToMinutes(startTime);

  const end =
    scheduleTimeToMinutes(endTime);

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > 1440 ||
    start >= end
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Existe un intervalo horario no valido."
    );
  }

  return {
    start,
    end,
  };
}

// ==================================================
// UNIR INTERVALOS SOLAPADOS
// ==================================================

/**
 * Une intervalos solapados o consecutivos.
 *
 * No modifica los intervalos originales.
 */
function mergeMinuteIntervals(
  intervals: readonly MinuteInterval[]
): MinuteInterval[] {

  const sorted = intervals
    .map((interval) => ({
      ...interval,
    }))
    .sort(
      (first, second) =>
        first.start - second.start ||
        first.end - second.end
    );

  const merged: MinuteInterval[] = [];

  for (const interval of sorted) {

    const previous =
      merged[merged.length - 1];

    if (
      !previous ||
      interval.start > previous.end
    ) {
      merged.push({
        ...interval,
      });

      continue;
    }

    previous.end = Math.max(
      previous.end,
      interval.end
    );
  }

  return merged;
}

// ==================================================
// SUMAR MINUTOS
// ==================================================

function sumIntervalMinutes(
  intervals: readonly MinuteInterval[]
): number {

  return intervals.reduce(
    (total, interval) =>
      total + interval.end - interval.start,
    0
  );
}

// ==================================================
// CALCULAR INTERSECCION DE INTERVALOS
// ==================================================

function intersectMinuteIntervals(
  first: MinuteInterval,
  second: MinuteInterval
): MinuteInterval | null {

  const start = Math.max(
    first.start,
    second.start
  );

  const end = Math.min(
    first.end,
    second.end
  );

  if (start >= end) {
    return null;
  }

  return {
    start,
    end,
  };
}

// ==================================================
// OBTENER MINUTOS REALMENTE RESERVABLES
// ==================================================

/**
 * Utiliza los huecos generados por el motor
 * de disponibilidad existente.
 *
 * Incluye huecos disponibles, ocupados y pasados.
 *
 * Los minutos que no permiten una reserva
 * completa quedan excluidos.
 */
function getBookableIntervals(
  availability: AvailabilityDay
): MinuteInterval[] {

  return mergeMinuteIntervals(
    availability.slots.map((slot) =>
      createMinuteInterval(
        slot.startTime,
        slot.endTime
      )
    )
  );
}

// ==================================================
// OBTENER INTERVALOS OCUPADOS
// ==================================================

function getOccupiedIntervals(
  appointments: readonly AvailabilityAppointment[]
): MinuteInterval[] {

  return mergeMinuteIntervals(
    appointments
      .filter(
        appointmentBlocksAvailability
      )
      .map((appointment) =>
        createMinuteInterval(
          appointment.startTime,
          appointment.endTime
        )
      )
  );
}

// ==================================================
// CALCULAR OCUPACION DIARIA
// ==================================================

function calculateAdminHomeOccupancy(
  availability: AvailabilityDay,
  appointments: readonly AvailabilityAppointment[]
): AdminHomeOccupancy {

  // Las vacaciones prevalecen sobre cualquier horario.

  if (availability.source === "vacation") {
    return createUnavailableOccupancy(
      "vacation"
    );
  }

  if (availability.source === "unconfigured") {
    return createUnavailableOccupancy(
      "unconfigured"
    );
  }

  if (availability.closed) {
    return createUnavailableOccupancy(
      "closed"
    );
  }

  // Minutos realmente reservables.

  const bookableIntervals =
    getBookableIntervals(availability);

  const bookableMinutes =
    sumIntervalMinutes(bookableIntervals);

  if (bookableMinutes === 0) {
    return createUnavailableOccupancy(
      "no_slots"
    );
  }

  // Minutos ocupados sin duplicar solapamientos.

  const occupiedIntervals =
    getOccupiedIntervals(appointments);

  const intersections: MinuteInterval[] = [];

  for (const bookable of bookableIntervals) {

    for (const occupied of occupiedIntervals) {

      const intersection =
        intersectMinuteIntervals(
          bookable,
          occupied
        );

      if (intersection !== null) {
        intersections.push(intersection);
      }
    }
  }

  const occupiedMinutes =
    sumIntervalMinutes(
      mergeMinuteIntervals(intersections)
    );

  if (
    occupiedMinutes < 0 ||
    occupiedMinutes > bookableMinutes
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La ocupacion calculada no es valida."
    );
  }

  const percentage = Math.round(
    (occupiedMinutes / bookableMinutes) * 100
  );

  return {
    percentage,
    bookableMinutes,
    occupiedMinutes,
    status: "open",
  };
}

// ==================================================
// VALIDAR CITAS DEL DIA
// ==================================================

function getDailyAppointments(
  dateISO: string,
  appointments: readonly AvailabilityAppointment[]
): AvailabilityAppointment[] {

  const result: AvailabilityAppointment[] = [];

  const appointmentIds = new Set<string>();

  for (const appointment of appointments) {

    if (appointment.dateISO !== dateISO) {
      continue;
    }

    if (
      typeof appointment.id !== "string" ||
      appointment.id.length === 0 ||
      appointmentIds.has(appointment.id)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Existe una cita duplicada o no valida."
      );
    }

    appointmentIds.add(appointment.id);

    if (
      !isValidAppointmentStatus(appointment.status) ||
      typeof appointment.deleted !== "boolean"
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Existe una cita con un estado no valido."
      );
    }

    validateAppointmentTimeRange(
      appointment
    );

    if (
      !appointmentBlocksAvailability(
        appointment
      )
    ) {
      continue;
    }

    result.push(appointment);
  }

  return result;
}

// ==================================================
// CALCULAR INDICADORES DE INICIO
// ==================================================

export function calculateAdminHomeMetrics(
  input: CalculateAdminHomeMetricsInput
): AdminHomeMetrics {

  const permissions =
    resolveAdminHomePermissions(
      input.role
    );

  // El owner puede consultar indicadores generales.
  // El developer necesita citas de prueba previamente
  // autorizadas por el repositorio.

  if (
    !permissions.canViewCenterMetrics &&
    (
      !permissions.canViewTestMetrics ||
      input.authorizedTestAppointments === undefined
    )
  ) {
    return createRestrictedMetrics();
  }

  const scopedAppointments =
    permissions.canViewCenterMetrics
      ? input.appointments
      : input.authorizedTestAppointments ?? [];

  const {
    dateISO,
    availability,
  } = input;

  if (
    !isValidSpecialScheduleDate(dateISO) ||
    availability.dateISO !== dateISO
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La fecha del resumen no es valida."
    );
  }

  const dailyAppointments =
    getDailyAppointments(
      dateISO,
      scopedAppointments
    );

  const pendingToday =
    dailyAppointments.filter(
      (appointment) =>
        appointment.status === "pending"
    ).length;

  const completedToday =
    dailyAppointments.filter(
      (appointment) =>
        appointment.status === "completed"
    ).length;

  const occupancy =
    calculateAdminHomeOccupancy(
      availability,
      dailyAppointments
    );

  return {
    appointmentsToday:
      dailyAppointments.length,

    pendingToday,

    completedToday,

    occupancy,
  };
}
