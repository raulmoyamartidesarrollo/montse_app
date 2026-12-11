import {
  APPOINTMENT_TIMEZONE,
  APPOINTMENT_DURATION_MINUTES,
} from '../types/centerAppointments';

import type {
  GetCenterAppointmentsInput,
  GetCenterAppointmentsResponse,
} from '../types/centerAppointments';

// ==================================================
// VALIDACION COMPARTIDA DE CITAS
// ==================================================

export function isValidAppointmentPackageUsage(
  value: unknown
): boolean {

  // Compatibilidad con versiones anteriores del backend.

  if (value === undefined || value === null) {
    return true;
  }

  if (
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false;
  }

  const usage =
    value as Record<string, unknown>;

  const isValidId = (id: unknown): boolean =>
    typeof id === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id);

  const isValidAuditUserId = (
    id: unknown
  ): boolean =>
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 128 &&
    id.trim() === id;

  const allowedKeys = [
    'packageId',
    'movementId',
    'consumedAt',
    'consumedBy',
    'refund',
  ];

  if (
    !Object.keys(usage).every(
      (key) => allowedKeys.includes(key)
    ) ||
    !isValidId(usage.packageId) ||
    !isValidId(usage.movementId) ||
    typeof usage.consumedAt !== 'string' ||
    !Number.isFinite(Date.parse(usage.consumedAt)) ||
    !isValidAuditUserId(usage.consumedBy)
  ) {
    return false;
  }

  if (
    usage.refund === undefined ||
    usage.refund === null
  ) {
    return true;
  }

  if (
    typeof usage.refund !== 'object' ||
    Array.isArray(usage.refund)
  ) {
    return false;
  }

  const refund =
    usage.refund as Record<string, unknown>;

  return (
    Object.keys(refund).length === 4 &&
    isValidId(refund.movementId) &&
    refund.movementId !== usage.movementId &&
    typeof refund.refundedAt === 'string' &&
    Number.isFinite(Date.parse(refund.refundedAt)) &&
    Date.parse(refund.refundedAt) >=
      Date.parse(usage.consumedAt) &&
    isValidAuditUserId(refund.refundedBy) &&
    typeof refund.reason === 'string' &&
    refund.reason.trim() === refund.reason &&
    refund.reason.length > 0 &&
    refund.reason.length <= 300
  );
}

export function validateCenterAppointmentsResponse(
  value: unknown,
  input: GetCenterAppointmentsInput
): GetCenterAppointmentsResponse {

  const data = value as GetCenterAppointmentsResponse;

  if (
    !data ||
    data.success !== true ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    data.fromDateISO !== input.fromDateISO ||
    data.toDateISO !== input.toDateISO ||
    !Array.isArray(data.appointments)
  ) {
    throw new Error(
      'No se han podido recuperar las citas de la agenda.'
    );
  }

  if (
    !data.appointments.every(
      (appointment) =>
        appointment &&
        (
          appointment.visibility === 'full' ||
          appointment.visibility === 'restricted'
        ) &&
        typeof appointment.dateISO === 'string' &&
        appointment.dateISO >= input.fromDateISO &&
        appointment.dateISO <= input.toDateISO &&
        typeof appointment.startTime === 'string' &&
        typeof appointment.endTime === 'string' &&
        appointment.durationMinutes ===
          APPOINTMENT_DURATION_MINUTES &&
        (
          appointment.visibility === 'restricted' ||
          (
            isValidAppointmentPackageUsage(
              appointment.sessionPackageUsage
            ) &&
            (
              appointment.sessionPackageUsage == null ||
              appointment.status === 'completed' ||
              appointment.status === 'cancelled' ||
              appointment.status === 'no_show'
            )
          )
        )
    )
  ) {
    throw new Error(
      'La agenda contiene citas con un formato no válido.'
    );
  }

  return {
    ...data,

    appointments: data.appointments.map(
      (appointment) => {

        // Mantener únicamente los campos públicos
        // de los bloques de ocupación restringidos.

        if (appointment.visibility === 'restricted') {
          return {
            visibility: 'restricted' as const,
            dateISO: appointment.dateISO,
            startTime: appointment.startTime,
            endTime: appointment.endTime,
            durationMinutes:
              APPOINTMENT_DURATION_MINUTES,
          };
        }

        return {
          ...appointment,
          sessionPackageUsage:
            appointment.sessionPackageUsage == null
              ? null
              : {
                  ...appointment.sessionPackageUsage,

                  refund:
                    appointment.sessionPackageUsage.refund ??
                    null,
                },
        };
      }
    ),
  };
}
