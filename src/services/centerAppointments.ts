import { httpsCallable } from 'firebase/functions';

import { functions } from '../lib/firebase';

import {
  APPOINTMENT_TIMEZONE,
  APPOINTMENT_DURATION_MINUTES,
} from '../types/centerAppointments';

import {
  isCenterSchedulePermissions,
} from '../types/centerSchedulePermissions';

import type {
  GetCenterAppointmentsInput,
  GetCenterAppointmentsResponse,

  GetCenterAvailabilityInput,
  GetCenterAvailabilityResponse,

  PreviewCenterAppointmentInput,
  PreviewCenterAppointmentResponse,

  CreateCenterAppointmentInput,
  CreateCenterAppointmentResponse,

  UpdateCenterAppointmentInput,
  UpdateCenterAppointmentResponse,

  SetCenterAppointmentStatusInput,
  SetCenterAppointmentStatusResponse,

  DeleteCenterAppointmentInput,
  DeleteCenterAppointmentResponse,

  PreviewCenterAppointmentSeriesInput,
  PreviewCenterAppointmentSeriesResponse,

  UpdateCenterAppointmentSeriesInput,
  UpdateCenterAppointmentSeriesResponse,

  AppointmentPreviewSummary,
} from '../types/centerAppointments';

// ==================================================
// CLOUD FUNCTIONS
// ==================================================

const getCenterAppointmentsCallable = httpsCallable<
  GetCenterAppointmentsInput,
  GetCenterAppointmentsResponse
>(functions, 'getCenterAppointments');

const getCenterAvailabilityCallable = httpsCallable<
  GetCenterAvailabilityInput,
  GetCenterAvailabilityResponse
>(functions, 'getCenterAvailability');

const previewCenterAppointmentCallable = httpsCallable<
  PreviewCenterAppointmentInput,
  PreviewCenterAppointmentResponse
>(functions, 'previewCenterAppointment');

const createCenterAppointmentCallable = httpsCallable<
  CreateCenterAppointmentInput,
  CreateCenterAppointmentResponse
>(functions, 'createCenterAppointment');

const updateCenterAppointmentCallable = httpsCallable<
  UpdateCenterAppointmentInput,
  UpdateCenterAppointmentResponse
>(functions, 'updateCenterAppointment');

const setCenterAppointmentStatusCallable = httpsCallable<
  SetCenterAppointmentStatusInput,
  SetCenterAppointmentStatusResponse
>(functions, 'setCenterAppointmentStatus');

const deleteCenterAppointmentCallable = httpsCallable<
  DeleteCenterAppointmentInput,
  DeleteCenterAppointmentResponse
>(functions, 'deleteCenterAppointment');

const previewCenterAppointmentSeriesCallable = httpsCallable<
  PreviewCenterAppointmentSeriesInput,
  PreviewCenterAppointmentSeriesResponse
>(functions, 'previewCenterAppointmentSeries');

const updateCenterAppointmentSeriesCallable = httpsCallable<
  UpdateCenterAppointmentSeriesInput,
  UpdateCenterAppointmentSeriesResponse
>(functions, 'updateCenterAppointmentSeries');

// ==================================================
// VALIDACIONES COMUNES
// ==================================================

function isNonNegativeInteger(
  value: unknown
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isNonEmptyString(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0
  );
}

function isStringArray(
  value: unknown
): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(isNonEmptyString) &&
    new Set(value).size === value.length
  );
}

function haveSameValues(
  first: string[],
  second: string[]
): boolean {
  return (
    first.length === second.length &&
    new Set(first).size === first.length &&
    new Set(second).size === second.length &&
    first.every((value) => second.includes(value))
  );
}

function isValidPreviewSummary(
  summary: AppointmentPreviewSummary,
  occurrences: Array<{ available: boolean }>
): boolean {

  if (
    !summary ||
    !isNonNegativeInteger(summary.total) ||
    !isNonNegativeInteger(summary.available) ||
    !isNonNegativeInteger(summary.conflicts) ||
    typeof summary.allAvailable !== 'boolean'
  ) {
    return false;
  }

  if (
    !occurrences.every(
      (item) =>
        item &&
        typeof item.available === 'boolean'
    )
  ) {
    return false;
  }

  const available = occurrences.filter(
    (item) => item.available
  ).length;

  return (
    summary.total === occurrences.length &&
    summary.available === available &&
    summary.conflicts ===
      occurrences.length - available &&
    summary.allAvailable ===
      (available === occurrences.length)
  );
}

// ==================================================
// CONSULTAR CITAS
// ==================================================

export async function getCenterAppointments(
  input: GetCenterAppointmentsInput
): Promise<GetCenterAppointmentsResponse> {

  const response =
    await getCenterAppointmentsCallable(input);

  const data = response.data;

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
          APPOINTMENT_DURATION_MINUTES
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

        return appointment;
      }
    ),
  };
}

// ==================================================
// CONSULTAR DISPONIBILIDAD
// ==================================================

export async function getCenterAvailability(
  input: GetCenterAvailabilityInput
): Promise<GetCenterAvailabilityResponse> {

  const response =
    await getCenterAvailabilityCallable(input);

  const data = response.data;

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

// ==================================================
// PREVISUALIZAR NUEVA CITA
// ==================================================

export async function previewCenterAppointment(
  input: PreviewCenterAppointmentInput
): Promise<PreviewCenterAppointmentResponse> {

  const response =
    await previewCenterAppointmentCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    data.durationMinutes !==
      APPOINTMENT_DURATION_MINUTES ||
    data.clientId !== input.clientId ||
    data.serviceId !== input.serviceId ||
    !isNonEmptyString(data.serviceName) ||
    !isNonNegativeInteger(data.priceCents) ||
    data.currency !== 'EUR' ||
    !Array.isArray(data.occurrences) ||
    data.occurrences.length === 0 ||
    !isValidPreviewSummary(
      data.summary,
      data.occurrences
    )
  ) {
    throw new Error(
      'No se ha podido previsualizar la reserva.'
    );
  }

  return data;
}

// ==================================================
// CREAR CITA INDIVIDUAL O RECURRENTE
// ==================================================

export async function createCenterAppointment(
  input: CreateCenterAppointmentInput
): Promise<CreateCenterAppointmentResponse> {

  const response =
    await createCenterAppointmentCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    !isStringArray(data.appointmentIds) ||
    !isStringArray(data.createdDates) ||
    !isStringArray(data.skippedDates) ||
    !isNonNegativeInteger(data.totalRequested) ||
    !isNonNegativeInteger(data.totalCreated) ||
    !isNonNegativeInteger(data.totalSkipped) ||
    data.totalCreated === 0 ||
    data.totalCreated !== data.appointmentIds.length ||
    data.totalCreated !== data.createdDates.length ||
    data.totalSkipped !== data.skippedDates.length ||
    data.totalRequested !==
      data.totalCreated + data.totalSkipped ||
    !haveSameValues(
      data.createdDates,
      input.acceptedDates
    ) ||
    (
      !input.allowPartial &&
      data.totalSkipped !== 0
    ) ||
    (
      input.recurrence
        ? !isNonEmptyString(data.recurrenceId)
        : data.recurrenceId !== null
    )
  ) {
    throw new Error(
      'No se ha podido confirmar la creación de las citas.'
    );
  }

  return data;
}

// ==================================================
// MODIFICAR CITA INDIVIDUAL
// ==================================================

export async function updateCenterAppointment(
  input: UpdateCenterAppointmentInput
): Promise<UpdateCenterAppointmentResponse> {

  const response =
    await updateCenterAppointmentCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.appointmentId !== input.appointmentId ||
    data.dateISO !== input.dateISO ||
    data.startTime !== input.startTime ||
    !isNonEmptyString(data.endTime)
  ) {
    throw new Error(
      'No se ha podido confirmar la modificación de la cita.'
    );
  }

  return data;
}

// ==================================================
// CAMBIAR ESTADO
// ==================================================

export async function setCenterAppointmentStatus(
  input: SetCenterAppointmentStatusInput
): Promise<SetCenterAppointmentStatusResponse> {

  const response =
    await setCenterAppointmentStatusCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.appointmentId !== input.appointmentId ||
    data.status !== input.status
  ) {
    throw new Error(
      'No se ha podido confirmar el cambio de estado.'
    );
  }

  return data;
}

// ==================================================
// ELIMINAR CITA
// ==================================================

export async function deleteCenterAppointment(
  input: DeleteCenterAppointmentInput
): Promise<DeleteCenterAppointmentResponse> {

  const response =
    await deleteCenterAppointmentCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.appointmentId !== input.appointmentId ||
    data.deleted !== true
  ) {
    throw new Error(
      'No se ha podido confirmar la eliminación de la cita.'
    );
  }

  return data;
}

// ==================================================
// PREVISUALIZAR MODIFICACIÓN DE SERIE
// ==================================================

export async function previewCenterAppointmentSeries(
  input: PreviewCenterAppointmentSeriesInput
): Promise<PreviewCenterAppointmentSeriesResponse> {

  const response =
    await previewCenterAppointmentSeriesCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    !isNonEmptyString(data.recurrenceId) ||
    typeof data.previewFingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.previewFingerprint) ||
    !Array.isArray(data.occurrences) ||
    data.occurrences.length === 0 ||
    !isValidPreviewSummary(
      data.summary,
      data.occurrences
    )
  ) {
    throw new Error(
      'No se ha podido previsualizar la modificación de la serie.'
    );
  }

  return data;
}

// ==================================================
// MODIFICAR SERIE RECURRENTE
// ==================================================

export async function updateCenterAppointmentSeries(
  input: UpdateCenterAppointmentSeriesInput
): Promise<UpdateCenterAppointmentSeriesResponse> {

  const response =
    await updateCenterAppointmentSeriesCallable(input);

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    !isNonEmptyString(data.recurrenceId) ||
    !isStringArray(data.updatedAppointmentIds) ||
    !isStringArray(data.skippedAppointmentIds) ||
    !isNonNegativeInteger(data.totalRequested) ||
    !isNonNegativeInteger(data.totalUpdated) ||
    !isNonNegativeInteger(data.totalSkipped) ||
    data.totalUpdated === 0 ||
    data.totalUpdated !==
      data.updatedAppointmentIds.length ||
    data.totalSkipped !==
      data.skippedAppointmentIds.length ||
    data.totalRequested !==
      data.totalUpdated + data.totalSkipped ||
    !haveSameValues(
      data.updatedAppointmentIds,
      input.acceptedAppointmentIds
    ) ||
    (
      !input.allowPartial &&
      data.totalSkipped !== 0
    )
  ) {
    throw new Error(
      'No se ha podido confirmar la modificación de la serie.'
    );
  }

  return data;
}
