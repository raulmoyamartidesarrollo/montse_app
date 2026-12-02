import type {
  AvailabilityDay,
  AvailabilitySlot,
  CenterAgendaAppointment,
} from '../types/centerAppointments';

// ==================================================
// TIPOS DE ELEMENTOS DE LA AGENDA
// ==================================================

export type AgendaTimelineItem =
  | {
      type: 'appointment';
      key: string;
      startTime: string;
      endTime: string;
      appointment: CenterAgendaAppointment;
    }
  | {
      type: 'available';
      key: string;
      startTime: string;
      endTime: string;
      slot: AvailabilitySlot;
    }
  | {
      type: 'past';
      key: string;
      startTime: string;
      endTime: string;
    }
  | {
      type: 'break';
      key: string;
      startTime: string;
      endTime: string;
    }
  | {
      type: 'occupied';
      key: string;
      startTime: string;
      endTime: string;
    };

// ==================================================
// CONVERTIR HORAS EN MINUTOS
// ==================================================

export function agendaTimeToMinutes(
  time: string
): number {
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) {
    throw new Error(
      'La hora de la agenda no es válida.'
    );
  }

  const [hours, minutes] =
    time.split(':').map(Number);

  return hours * 60 + minutes;
}

// ==================================================
// COMPROBAR SOLAPAMIENTO
// ==================================================

export function agendaTimesOverlap(
  first: {
    startTime: string;
    endTime: string;
  },
  second: {
    startTime: string;
    endTime: string;
  }
): boolean {

  return (
    agendaTimeToMinutes(first.startTime) <
      agendaTimeToMinutes(second.endTime) &&

    agendaTimeToMinutes(second.startTime) <
      agendaTimeToMinutes(first.endTime)
  );
}

// ==================================================
// COMPROBAR SI UNA CITA OCUPA UN HUECO
// ==================================================

export function agendaAppointmentBlocksSlot(
  appointment: CenterAgendaAppointment
): boolean {

  if (appointment.visibility === 'restricted') {
    return true;
  }

  return (
    !appointment.deleted &&
    appointment.status !== 'cancelled'
  );
}

// ==================================================
// CONSTRUIR LÍNEA TEMPORAL DIARIA
// ==================================================

export function buildAgendaDayTimeline(
  day: AvailabilityDay,
  appointments: CenterAgendaAppointment[]
): AgendaTimelineItem[] {

  const items: AgendaTimelineItem[] = [];

  const dayAppointments = appointments.filter(
    (appointment) =>
      appointment.dateISO === day.dateISO &&
      (
        appointment.visibility === 'restricted' ||
        !appointment.deleted
      )
  );

  const blockingAppointments =
    dayAppointments.filter(
      agendaAppointmentBlocksSlot
    );

  // ------------------------------------------------
  // 1. CITAS EXISTENTES
  // ------------------------------------------------

  dayAppointments.forEach(
    (appointment, index) => {

      const key =
        appointment.visibility === 'full'
          ? `appointment-${appointment.id}`
          : `restricted-${appointment.dateISO}-${appointment.startTime}-${index}`;

      items.push({
        type: 'appointment',
        key,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        appointment,
      });
    }
  );

  // ------------------------------------------------
  // 2. HUECOS DEL HORARIO
  // ------------------------------------------------

  if (!day.closed) {

    for (const slot of day.slots) {

      const overlapping =
        blockingAppointments.some(
          (appointment) =>
            agendaTimesOverlap(
              appointment,
              slot
            )
        );

      // La cita existente ya representa
      // este tramo en la línea temporal.

      if (overlapping) {
        continue;
      }

      const key =
        `${day.dateISO}-${slot.startTime}`;

      if (slot.status === 'available') {

        items.push({
          type: 'available',
          key: `available-${key}`,
          startTime: slot.startTime,
          endTime: slot.endTime,
          slot,
        });

      } else if (slot.status === 'past') {

        items.push({
          type: 'past',
          key: `past-${key}`,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });

      } else {

        // Protección ante diferencias temporales
        // entre las dos consultas al backend.

        items.push({
          type: 'occupied',
          key: `occupied-${key}`,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });

      }
    }

    // ----------------------------------------------
    // 3. DESCANSOS ENTRE PERIODOS
    // ----------------------------------------------

    const periods = [...day.periods].sort(
      (first, second) =>
        first.start.localeCompare(second.start)
    );

    for (
      let index = 1;
      index < periods.length;
      index++
    ) {

      const previous = periods[index - 1];
      const current = periods[index];

      if (previous.end >= current.start) {
        continue;
      }

      items.push({
        type: 'break',

        key:
          `break-${day.dateISO}-${previous.end}`,

        startTime: previous.end,
        endTime: current.start,
      });
    }
  }

  // ------------------------------------------------
  // 4. ORDENAR CRONOLÓGICAMENTE
  // ------------------------------------------------

  const priority: Record<
    AgendaTimelineItem['type'],
    number
  > = {
    appointment: 0,
    occupied: 1,
    available: 2,
    past: 3,
    break: 4,
  };

  return items.sort(
    (first, second) =>
      first.startTime.localeCompare(
        second.startTime
      ) ||
      priority[first.type] -
        priority[second.type] ||
      first.key.localeCompare(second.key)
  );
}

// ==================================================
// CONTADORES DE CITAS
// ==================================================

export function getAgendaDayCounters(
  day: AvailabilityDay,
  appointments: CenterAgendaAppointment[]
) {

  const timeline = buildAgendaDayTimeline(
    day,
    appointments
  );

  const dayAppointments = appointments.filter(
    (appointment) =>
      appointment.dateISO === day.dateISO &&
      (
        appointment.visibility === 'restricted' ||
        !appointment.deleted
      )
  );

  const fullAppointments =
    dayAppointments.filter(
      (appointment) =>
        appointment.visibility === 'full'
    );

  return {
    total: dayAppointments.length,

    confirmed: fullAppointments.filter(
      (appointment) =>
        appointment.status === 'confirmed'
    ).length,

    pending: fullAppointments.filter(
      (appointment) =>
        appointment.status === 'pending'
    ).length,

    completed: fullAppointments.filter(
      (appointment) =>
        appointment.status === 'completed'
    ).length,

    cancelled: fullAppointments.filter(
      (appointment) =>
        appointment.status === 'cancelled'
    ).length,

    restricted: dayAppointments.filter(
      (appointment) =>
        appointment.visibility === 'restricted'
    ).length,

    available: timeline.filter(
      (item) => item.type === 'available'
    ).length,
  };
}
