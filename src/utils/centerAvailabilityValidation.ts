import {
  APPOINTMENT_TIMEZONE,
} from '../types/centerAppointments';

import {
  isCenterSchedulePermissions,
} from '../types/centerSchedulePermissions';

import type {
  GetCenterAvailabilityInput,
  GetCenterAvailabilityResponse,
} from '../types/centerAppointments';

function isNonEmptyString(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0
  );
}

// ==================================================
// VALIDACION COMPARTIDA DE DISPONIBILIDAD
// ==================================================

export function validateCenterAvailabilityResponse(
  value: unknown,
  input: GetCenterAvailabilityInput
): GetCenterAvailabilityResponse {

  const data = value as GetCenterAvailabilityResponse;

  if (
    !data ||
    data.success !== true ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    data.fromDateISO !== input.fromDateISO ||
    data.toDateISO !== input.toDateISO ||
    !isNonEmptyString(data.calculatedAt) ||
    !isCenterSchedulePermissions(data.permissions) ||
    !Array.isArray(data.days)
  ) {
    throw new Error(
      'No se ha podido recuperar la disponibilidad.'
    );
  }

  if (
    !data.days.every(
      (day) =>
        day &&
        typeof day.dateISO === 'string' &&
        day.dateISO >= input.fromDateISO &&
        day.dateISO <= input.toDateISO &&
        typeof day.closed === 'boolean' &&
        typeof day.reason === 'string' &&
        [
          'weekly',
          'special',
          'vacation',
          'unconfigured',
        ].includes(day.source) &&
        Array.isArray(day.periods) &&
        day.periods.every(
          (period) =>
            period &&
            typeof period.start === 'string' &&
            typeof period.end === 'string'
        ) &&
        Array.isArray(day.slots) &&
        day.slots.every(
          (slot) =>
            slot &&
            typeof slot.startTime === 'string' &&
            typeof slot.endTime === 'string' &&
            [
              'available',
              'occupied',
              'past',
            ].includes(slot.status)
        )
    )
  ) {
    throw new Error(
      'La disponibilidad contiene datos no válidos.'
    );
  }

  return {
    ...data,

    permissions: {
      canWriteSchedules:
        data.permissions.canWriteSchedules,

      canReadPrivateReasons:
        data.permissions.canReadPrivateReasons,
    },

    days: data.days.map((day) => ({
      ...day,

      reason:
        data.permissions.canReadPrivateReasons
          ? day.reason
          : day.source === 'vacation'
            ? 'Vacaciones'
            : day.source === 'special'
              ? 'Horario especial'
              : day.source === 'unconfigured'
                ? 'Horario semanal no configurado.'
                : '',
    })),
  };
}
