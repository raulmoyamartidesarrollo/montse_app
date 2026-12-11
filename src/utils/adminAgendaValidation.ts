import type {
  GetAdminAgendaInput,
  GetAdminAgendaResponse,
} from '../types/centerAppointments';

import {
  validateCenterAppointmentsResponse,
} from './centerAppointmentsValidation';

import {
  validateCenterAvailabilityResponse,
} from './centerAvailabilityValidation';

// ==================================================
// VALIDACION DE AGENDA UNIFICADA
// ==================================================

export function validateAdminAgendaResponse(
  value: unknown,
  input: GetAdminAgendaInput
): GetAdminAgendaResponse {

  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error(
      'La respuesta de Agenda no es válida.'
    );
  }

  const data =
    value as Record<string, unknown>;

  const expectedKeys = [
    'success',
    'appointments',
    'availability',
  ];

  if (
    data.success !== true ||
    Object.keys(data).length !== expectedKeys.length ||
    !expectedKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(
          data,
          key
        )
    )
  ) {
    throw new Error(
      'La respuesta de Agenda no es válida.'
    );
  }

  const appointments =
    validateCenterAppointmentsResponse(
      data.appointments,
      input
    );

  const availability =
    validateCenterAvailabilityResponse(
      data.availability,
      input
    );

  return {
    success: true,
    appointments,
    availability,
  };
}
