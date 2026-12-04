import type {
  AvailabilityDay,
} from '../types/centerAppointments';

import type {
  CalendarDayMark,
} from '../components/admin/schedules/MonthlyCalendar';

import {
  getMonthStartISO,
  getMonthEndISO,
  addDaysToDateISO,
  isValidDateISO,
} from './centerScheduleDates';

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentCalendarOptions {
  monthISO: string;

  minimumDateISO: string;

  maximumDateISO: string;

  days: readonly AvailabilityDay[];

  originalAppointmentDateISO?: string;
}

export interface AppointmentCalendarAvailability {
  markedDates: Record<string, CalendarDayMark>;

  disabledDates: ReadonlySet<string>;

  selectableDates: ReadonlySet<string>;
}

export interface AppointmentCalendarDayState {
  selectable: boolean;

  mark: CalendarDayMark;
}

// ==================================================
// RESOLVER DISPONIBILIDAD DE UN DIA
// ==================================================

export function resolveAppointmentCalendarDay(
  day: AvailabilityDay | undefined
): AppointmentCalendarDayState {

  // No permitir seleccionar fechas cuya
  // disponibilidad todavía no conocemos.

  if (!day) {
    return {
      selectable: false,
      mark: {
        status: 'unavailable',
        label: 'Disponibilidad no consultada',
      },
    };
  }

  // Las vacaciones bloquean el día completo.

  if (day.source === 'vacation') {
    return {
      selectable: false,
      mark: {
        status: 'vacation',
        label: day.reason || 'Vacaciones',
      },
    };
  }

  // Horario semanal no configurado.

  if (day.source === 'unconfigured') {
    return {
      selectable: false,
      mark: {
        status: 'unavailable',
        label: 'Horario no configurado',
      },
    };
  }

  // Cierre semanal o excepcional.

  if (day.closed) {
    return {
      selectable: false,
      mark: {
        status: 'closed',
        label:
          day.reason ||
          (
            day.source === 'special'
              ? 'Cierre excepcional'
              : 'Cierre semanal'
          ),
      },
    };
  }

  const hasAvailableSlots =
    day.slots.some(
      (slot) => slot.status === 'available'
    );

  const hasOccupiedSlots =
    day.slots.some(
      (slot) => slot.status === 'occupied'
    );

  // Día abierto sin huecos reservables.

  if (!hasAvailableSlots) {

    return {
      selectable: false,
      mark: {
        status: hasOccupiedSlots
          ? 'occupied'
          : 'unavailable',

        label: hasOccupiedSlots
          ? 'Sin huecos libres'
          : 'Sin horas reservables',
      },
    };
  }

  // Horario especial abierto.

  if (day.source === 'special') {
    return {
      selectable: true,
      mark: {
        status: 'special',
        label: day.reason || 'Horario especial',
      },
    };
  }

  // Horario semanal habitual.

  return {
    selectable: true,
    mark: {
      status: 'available',
      label: 'Horas disponibles',
    },
  };
}

// ==================================================
// GENERAR DISPONIBILIDAD MENSUAL
// ==================================================

export function buildAppointmentCalendarAvailability(
  options: AppointmentCalendarOptions
): AppointmentCalendarAvailability {

  const {
    monthISO,
    minimumDateISO,
    maximumDateISO,
    days,
    originalAppointmentDateISO,
  } = options;

  if (
    !isValidDateISO(monthISO) ||
    !isValidDateISO(minimumDateISO) ||
    !isValidDateISO(maximumDateISO) ||
    minimumDateISO > maximumDateISO ||
    (
      originalAppointmentDateISO !== undefined &&
      !isValidDateISO(originalAppointmentDateISO)
    )
  ) {
    throw new Error(
      'El rango de fechas del calendario no es válido.'
    );
  }

  const monthStartISO =
    getMonthStartISO(monthISO);

  const monthEndISO =
    getMonthEndISO(monthISO);

  const availabilityByDate =
    new Map<string, AvailabilityDay>();

  for (const day of days) {

    if (
      !isValidDateISO(day.dateISO) ||
      availabilityByDate.has(day.dateISO)
    ) {
      throw new Error(
        'La disponibilidad contiene fechas incorrectas o duplicadas.'
      );
    }

    availabilityByDate.set(
      day.dateISO,
      day
    );
  }

  const markedDates:
    Record<string, CalendarDayMark> = {};

  const disabledDates =
    new Set<string>();

  const selectableDates =
    new Set<string>();

  let dateISO = monthStartISO;

  while (true) {

    const day =
      availabilityByDate.get(dateISO);

    const state =
      resolveAppointmentCalendarDay(day);

    markedDates[dateISO] = state.mark;

    const withinAllowedRange =
      dateISO >= minimumDateISO &&
      dateISO <= maximumDateISO;

    // En edición se puede conservar la fecha
    // original de una cita existente.
    //
    // Esto no convierte sus horas ocupadas
    // en nuevos huecos disponibles.

    const isOriginalAppointmentDate =
      day !== undefined &&
      dateISO === originalAppointmentDateISO;

    const selectable =
      withinAllowedRange &&
      (
        state.selectable ||
        isOriginalAppointmentDate
      );

    if (selectable) {
      selectableDates.add(dateISO);
    } else {
      disabledDates.add(dateISO);
    }

    if (dateISO === monthEndISO) {
      break;
    }

    dateISO =
      addDaysToDateISO(dateISO, 1);
  }

  return {
    markedDates,
    disabledDates,
    selectableDates,
  };
}
