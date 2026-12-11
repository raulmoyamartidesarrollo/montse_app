import {
  validateCenterAvailabilityResponse,
} from '../utils/centerAvailabilityValidation';

import {
  validateCenterAppointmentsResponse,
  isValidAppointmentPackageUsage,
} from '../utils/centerAppointmentsValidation';

import { measurePerformance } from '../utils/performanceMonitor';

import { httpsCallable } from 'firebase/functions';

import { functions } from '../lib/firebase';

import {
  APPOINTMENT_TIMEZONE,
  APPOINTMENT_DURATION_MINUTES,
  DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
  MAX_PATIENT_APPOINTMENT_PAGE_SIZE,
} from '../types/centerAppointments';

import {
  isValidDateISO,
} from '../utils/centerScheduleDates';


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

  GetPatientAppointmentsInput,
  GetPatientAppointmentsResponse,
  PatientAppointmentCursor,
} from '../types/centerAppointments';

// ==================================================
// CLOUD FUNCTIONS
// ==================================================

const getCenterAppointmentsCallable = httpsCallable<
  GetCenterAppointmentsInput,
  GetCenterAppointmentsResponse
>(functions, 'getCenterAppointments');

const getPatientAppointmentsCallable = httpsCallable<
  GetPatientAppointmentsInput,
  GetPatientAppointmentsResponse
>(functions, 'getPatientAppointments');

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
    await measurePerformance(
      'getCenterAppointments',
      () => getCenterAppointmentsCallable(input)
    );

  return validateCenterAppointmentsResponse(
    response.data,
    input
  );
}

// ==================================================
// HISTORIAL DE CITAS DEL PACIENTE
// ==================================================

function isValidPatientAppointmentId(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

function isValidPatientAppointmentTime(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}

function isValidPatientAppointmentCursor(
  value: unknown
): value is PatientAppointmentCursor {

  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false;
  }

  const cursor =
    value as Record<string, unknown>;

  return (
    Object.keys(cursor).length === 3 &&
    isValidPatientAppointmentId(
      cursor.appointmentId
    ) &&
    typeof cursor.dateISO === 'string' &&
    isValidDateISO(cursor.dateISO) &&
    isValidPatientAppointmentTime(
      cursor.startTime
    )
  );
}

function comparePatientAppointmentPositions(
  first: PatientAppointmentCursor,
  second: PatientAppointmentCursor
): number {

  const firstValues = [
    first.dateISO,
    first.startTime,
    first.appointmentId,
  ];

  const secondValues = [
    second.dateISO,
    second.startTime,
    second.appointmentId,
  ];

  for (
    let index = 0;
    index < firstValues.length;
    index += 1
  ) {

    if (
      firstValues[index] <
      secondValues[index]
    ) {
      return -1;
    }

    if (
      firstValues[index] >
      secondValues[index]
    ) {
      return 1;
    }
  }

  return 0;
}

export async function getPatientAppointments(
  input: GetPatientAppointmentsInput
): Promise<GetPatientAppointmentsResponse> {

  const pageSize =
    input.pageSize === undefined
      ? DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE
      : input.pageSize;

  if (
    !isValidPatientAppointmentId(input.clientId) ||
    (
      input.view !== 'upcoming' &&
      input.view !== 'history'
    ) ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_PATIENT_APPOINTMENT_PAGE_SIZE ||
    (
      input.cursor !== undefined &&
      !isValidPatientAppointmentCursor(input.cursor)
    )
  ) {
    throw new Error(
      'La consulta del historial de citas no es válida.'
    );
  }

  const response =
    await measurePerformance(
      'getPatientAppointments',
      () => getPatientAppointmentsCallable({
      clientId: input.clientId,
      view: input.view,
      pageSize,
      ...(input.cursor !== undefined
        ? { cursor: input.cursor }
        : {}),
    })
    );

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.clientId !== input.clientId ||
    data.view !== input.view ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    !Array.isArray(data.appointments) ||
    data.appointments.length > pageSize ||
    typeof data.hasMore !== 'boolean'
  ) {
    throw new Error(
      'No se ha podido recuperar el historial de citas.'
    );
  }

  // El servidor puede devolver una página vacía
  // con más documentos pendientes de examinar.

  if (
    (
      data.hasMore &&
      !isValidPatientAppointmentCursor(
        data.nextCursor
      )
    ) ||
    (
      !data.hasMore &&
      data.nextCursor !== null
    )
  ) {
    throw new Error(
      'La paginación del historial no es válida.'
    );
  }

  const appointmentIds = new Set<string>();

  const validStatuses = [
    'pending',
    'confirmed',
    'in_progress',
    'completed',
    'cancelled',
    'no_show',
  ];

  const direction =
    input.view === 'upcoming'
      ? 1
      : -1;

  let previousPosition:
    PatientAppointmentCursor | null =
      input.cursor ?? null;

  for (const appointment of data.appointments) {

    if (
      !appointment ||
      appointment.visibility !== 'full' ||
      !isValidPatientAppointmentId(
        appointment.id
      ) ||
      appointmentIds.has(appointment.id) ||
      appointment.clientId !== input.clientId ||
      appointment.deleted !== false ||
      appointment.timezone !== APPOINTMENT_TIMEZONE ||
      appointment.durationMinutes !==
        APPOINTMENT_DURATION_MINUTES ||
      typeof appointment.dateISO !== 'string' ||
      !isValidDateISO(appointment.dateISO) ||
      !isValidPatientAppointmentTime(
        appointment.startTime
      ) ||
      !isValidPatientAppointmentTime(
        appointment.endTime
      ) ||
      appointment.endTime <= appointment.startTime ||
      !validStatuses.includes(appointment.status) ||
      !isValidPatientAppointmentId(
        appointment.serviceId
      ) ||
      !isNonEmptyString(appointment.patientName) ||
      !isNonEmptyString(appointment.serviceName) ||
      !isNonNegativeInteger(appointment.priceCents) ||
      appointment.currency !== 'EUR' ||
      (
        appointment.source !== 'admin' &&
        appointment.source !== 'patient'
      ) ||
      typeof appointment.notes !== 'string' ||
      typeof appointment.version !== 'string' ||
      !/^-?\d+:\d{9}$/.test(appointment.version) ||
      (
        appointment.recurrenceId !== null &&
        !isValidPatientAppointmentId(
          appointment.recurrenceId
        )
      ) ||
      (
        appointment.clinicalEpisodeId !== null &&
        !isValidPatientAppointmentId(
          appointment.clinicalEpisodeId
        )
      ) ||
      (
        appointment.clinicalSessionId !== null &&
        !isValidPatientAppointmentId(
          appointment.clinicalSessionId
        )
      ) ||
      (
        appointment.clinicalSessionId !== null &&
        appointment.clinicalEpisodeId === null
      ) ||
      !isValidAppointmentPackageUsage(
        appointment.sessionPackageUsage
      ) ||
      (
        appointment.sessionPackageUsage != null &&
        appointment.status !== 'completed' &&
        appointment.status !== 'cancelled' &&
        appointment.status !== 'no_show'
      )
    ) {
      throw new Error(
        'El historial contiene citas con un formato no válido.'
      );
    }

    const position: PatientAppointmentCursor = {
      appointmentId: appointment.id,
      dateISO: appointment.dateISO,
      startTime: appointment.startTime,
    };

    if (
      previousPosition !== null &&
      comparePatientAppointmentPositions(
        previousPosition,
        position
      ) * direction >= 0
    ) {
      throw new Error(
        'El orden de las citas del historial no es válido.'
      );
    }

    appointmentIds.add(appointment.id);

    previousPosition = position;
  }

  if (data.nextCursor !== null) {

    if (
      previousPosition !== null &&
      comparePatientAppointmentPositions(
        previousPosition,
        data.nextCursor
      ) * direction > 0
    ) {
      throw new Error(
        'El cursor del historial no es válido.'
      );
    }

    if (
      input.cursor !== undefined &&
      comparePatientAppointmentPositions(
        input.cursor,
        data.nextCursor
      ) * direction >= 0
    ) {
      throw new Error(
        'La paginación del historial no ha avanzado.'
      );
    }
  }

  return {
    success: true,
    clientId: data.clientId,
    view: data.view,
    timezone: data.timezone,

    appointments: data.appointments.map(
      (appointment) => ({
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
      })
    ),

    hasMore: data.hasMore,

    nextCursor: data.nextCursor,
  };
}


// ==================================================
// CONSULTAR DISPONIBILIDAD
// ==================================================

export async function getCenterAvailability(
  input: GetCenterAvailabilityInput
): Promise<GetCenterAvailabilityResponse> {

  const response =
    await measurePerformance(
      'getCenterAvailability',
      () => getCenterAvailabilityCallable(input)
    );

  return validateCenterAvailabilityResponse(
    response.data,
    input
  );
}

// ==================================================
// PREVISUALIZAR NUEVA CITA
// ==================================================

export async function previewCenterAppointment(
  input: PreviewCenterAppointmentInput
): Promise<PreviewCenterAppointmentResponse> {

  const response =
    await measurePerformance(
      'previewCenterAppointment',
      () => previewCenterAppointmentCallable(input)
    );

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    data.timezone !== APPOINTMENT_TIMEZONE ||
    data.durationMinutes !==
      APPOINTMENT_DURATION_MINUTES ||
    data.clientId !== (input.clientId ?? null) ||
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
    await measurePerformance(
      'createCenterAppointment',
      () => createCenterAppointmentCallable(input)
    );

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    (
      input.newClient !== undefined
        ? (
            !data.createdPatient ||
            !isNonEmptyString(data.createdPatient.clientId) ||
            (
              data.createdPatient.linkingCode !== null &&
              !isNonEmptyString(data.createdPatient.linkingCode)
            )
          )
        : data.createdPatient !== undefined
    ) ||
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
    await measurePerformance(
      'updateCenterAppointment',
      () => updateCenterAppointmentCallable(input)
    );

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
    await measurePerformance(
      'setCenterAppointmentStatus',
      () => setCenterAppointmentStatusCallable(input)
    );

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
    await measurePerformance(
      'deleteCenterAppointment',
      () => deleteCenterAppointmentCallable(input)
    );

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
    await measurePerformance(
      'previewCenterAppointmentSeries',
      () => previewCenterAppointmentSeriesCallable(input)
    );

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
    await measurePerformance(
      'updateCenterAppointmentSeries',
      () => updateCenterAppointmentSeriesCallable(input)
    );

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
