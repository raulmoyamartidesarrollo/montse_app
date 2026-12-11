import { HttpsError } from "firebase-functions/v2/https";

import {
  SCHEDULE_WEEK_DAYS,
  SCHEDULE_TIMEZONE,
  scheduleTimeToMinutes,
  validateScheduleDay,
  type ScheduleDay,
  type WeeklySchedule,
  type ScheduleWeekDay,
} from "../schedules/weeklySchedule";

import {
  isValidSpecialScheduleDate,
} from "../schedules/specialSchedule";

import {
  APPOINTMENT_DURATION_MINUTES,
  APPOINTMENT_SLOT_MINUTES,
  appointmentMinutesToTime,
  appointmentBlocksAvailability,
  doAppointmentTimesOverlap,
  validateAppointmentTimeRange,
  isValidAppointmentStatus,
  type AppointmentOccupancy,
  type AppointmentTimeRange,
} from "./appointmentValidation";

// ==================================================
// TIPOS
// ==================================================

export interface AvailabilitySpecialSchedule
  extends ScheduleDay {
  dateISO: string;
  reason: string;
}

export interface AvailabilityVacation {
  startDateISO: string;
  endDateISO: string;
  reason: string;
}

export interface AvailabilityAppointment
  extends AppointmentOccupancy {
  id: string;
  dateISO: string;
}

export type AvailabilityScheduleSource =
  | "weekly"
  | "special"
  | "vacation"
  | "unconfigured";

export type AvailabilitySlotStatus =
  | "available"
  | "occupied"
  | "past";

export interface AvailabilitySlot
  extends AppointmentTimeRange {
  status: AvailabilitySlotStatus;
}

export interface AvailabilityDay {
  dateISO: string;
  source: AvailabilityScheduleSource;
  closed: boolean;
  reason: string;
  periods: ScheduleDay["periods"];
  slots: AvailabilitySlot[];
}

export interface CalculateAvailabilityInput {
  dateISO: string;

  weeklyConfigured: boolean;
  weekly: WeeklySchedule;

  specialSchedules: AvailabilitySpecialSchedule[];
  vacations: AvailabilityVacation[];
  appointments: AvailabilityAppointment[];

  excludedAppointmentId?: string;
}

// ==================================================
// OBTENER DÍA DE LA SEMANA
// ==================================================

export function getAppointmentWeekDay(
  dateISO: string
): ScheduleWeekDay {
  if (!isValidSpecialScheduleDate(dateISO)) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha de disponibilidad no es válida."
    );
  }

  const date = new Date(
    `${dateISO}T12:00:00.000Z`
  );

  const index =
    (date.getUTCDay() + 6) % 7;

  return SCHEDULE_WEEK_DAYS[index];
}

// ==================================================
// FECHA Y HORA ACTUAL DEL CENTRO
// ==================================================

export function getAppointmentCurrentDateTime(
  now: Date = new Date()
): {
  dateISO: string;
  time: string;
} {
  const parts = new Intl.DateTimeFormat(
    "en-GB",
    {
      timeZone: SCHEDULE_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }
  ).formatToParts(now);

  const getPart = (type: string): string =>
    parts.find((part) => part.type === type)
      ?.value ?? "";

  const dateISO =
    `${getPart("year").padStart(4, "0")}-` +
    `${getPart("month")}-${getPart("day")}`;

  const time =
    `${getPart("hour")}:${getPart("minute")}`;

  return {
    dateISO,
    time,
  };
}

// ==================================================
// COMPROBAR SI UN HUECO HA PASADO
// ==================================================

export function isAppointmentSlotPast(
  dateISO: string,
  startTime: string,
  now: Date = new Date()
): boolean {
  const current =
    getAppointmentCurrentDateTime(now);

  if (dateISO < current.dateISO) {
    return true;
  }

  if (dateISO > current.dateISO) {
    return false;
  }

  return (
    scheduleTimeToMinutes(startTime) <=
    scheduleTimeToMinutes(current.time)
  );
}

// ==================================================
// CALCULAR DISPONIBILIDAD DIARIA
// ==================================================

export function calculateDayAvailability(
  input: CalculateAvailabilityInput,
  now: Date = new Date()
): AvailabilityDay {
  const {
    dateISO,
    weeklyConfigured,
    weekly,
    specialSchedules,
    vacations,
    appointments,
    excludedAppointmentId,
  } = input;

  if (!isValidSpecialScheduleDate(dateISO)) {
    throw new HttpsError(
      "invalid-argument",
      "La fecha solicitada no es válida."
    );
  }

  // --------------------------------------------------
  // 1. VACACIONES
  // --------------------------------------------------

  const vacation = vacations.find(
    (item) =>
      item.startDateISO <= dateISO &&
      item.endDateISO >= dateISO
  );

  if (vacation) {
    return {
      dateISO,
      source: "vacation",
      closed: true,
      reason: vacation.reason,
      periods: [],
      slots: [],
    };
  }

  // --------------------------------------------------
  // 2. HORARIO ESPECIAL
  // --------------------------------------------------

  const specialSchedule =
    specialSchedules.find(
      (item) => item.dateISO === dateISO
    );

  let schedule: ScheduleDay;

  let source: AvailabilityScheduleSource;

  let reason = "";

  if (specialSchedule) {
    schedule = validateScheduleDay(
      {
        closed: specialSchedule.closed,
        periods: specialSchedule.periods,
      },
      "Horario especial"
    );

    source = "special";
    reason = specialSchedule.reason;
  } else {
    // ------------------------------------------------
    // 3. HORARIO SEMANAL
    // ------------------------------------------------

    if (!weeklyConfigured) {
      return {
        dateISO,
        source: "unconfigured",
        closed: true,
        reason: "Horario semanal no configurado.",
        periods: [],
        slots: [],
      };
    }

    const weekDay =
      getAppointmentWeekDay(dateISO);

    schedule = validateScheduleDay(
      weekly[weekDay],
      "Horario semanal"
    );

    source = "weekly";
  }

  if (schedule.closed) {
    return {
      dateISO,
      source,
      closed: true,
      reason,
      periods: [],
      slots: [],
    };
  }

  // --------------------------------------------------
  // 4. CITAS QUE OCUPAN EL DÍA
  // --------------------------------------------------

  const occupiedAppointments =
    appointments.filter((appointment) => {
      if (appointment.dateISO !== dateISO) {
        return false;
      }

      if (
        appointment.id === excludedAppointmentId
      ) {
        return false;
      }

      if (
        !isValidAppointmentStatus(appointment.status) ||
        typeof appointment.deleted !== "boolean"
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existe una cita con un estado no válido."
        );
      }

      validateAppointmentTimeRange(appointment);

      return appointmentBlocksAvailability(
        appointment
      );
    });

  // --------------------------------------------------
  // 5. GENERAR HUECOS DE 60 MINUTOS
  // --------------------------------------------------

  const slots: AvailabilitySlot[] = [];

  const current =
    getAppointmentCurrentDateTime(now);

  const currentMinutes =
    scheduleTimeToMinutes(current.time);

  for (const period of schedule.periods) {
    const periodStart =
      scheduleTimeToMinutes(period.start);

    const periodEnd =
      scheduleTimeToMinutes(period.end);

    for (
      let start = periodStart;
      start + APPOINTMENT_DURATION_MINUTES <= periodEnd;
      start += APPOINTMENT_SLOT_MINUTES
    ) {
      const slot: AppointmentTimeRange = {
        startTime:
          appointmentMinutesToTime(start),

        endTime:
          appointmentMinutesToTime(
            start + APPOINTMENT_DURATION_MINUTES
          ),
      };

      const occupied =
        occupiedAppointments.some(
          (appointment) =>
            doAppointmentTimesOverlap(
              slot,
              appointment
            )
        );

      let status: AvailabilitySlotStatus =
        "available";

      if (occupied) {
        status = "occupied";
      } else if (
        dateISO < current.dateISO ||
        (
          dateISO === current.dateISO &&
          start <= currentMinutes
        )
      ) {
        status = "past";
      }

      slots.push({
        ...slot,
        status,
      });
    }
  }

  return {
    dateISO,
    source,
    closed: false,
    reason,
    periods: schedule.periods,
    slots,
  };
}

// ==================================================
// COMPROBAR SI UN HUECO SE PUEDE RESERVAR
// ==================================================

export function assertAppointmentSlotAvailable(
  availability: AvailabilityDay,
  startTime: string
): AvailabilitySlot {
  if (availability.closed) {
    throw new HttpsError(
      "failed-precondition",
      "El centro está cerrado en la fecha seleccionada."
    );
  }

  const slot = availability.slots.find(
    (item) => item.startTime === startTime
  );

  if (!slot) {
    throw new HttpsError(
      "failed-precondition",
      "La hora seleccionada no pertenece a un hueco válido."
    );
  }

  if (slot.status === "occupied") {
    throw new HttpsError(
      "already-exists",
      "El horario seleccionado ya está ocupado."
    );
  }

  if (slot.status === "past") {
    throw new HttpsError(
      "failed-precondition",
      "No se pueden reservar citas en horas pasadas."
    );
  }

  return slot;
}
