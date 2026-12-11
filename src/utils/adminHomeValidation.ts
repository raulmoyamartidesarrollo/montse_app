import {
  validateCenterAppointmentsResponse,
} from './centerAppointmentsValidation';

import type {
  FullCenterAppointment,
} from '../types/centerAppointments';

import type {
  GetAdminHomeV2Response,
} from '../types/adminHome';

// ==================================================
// VALIDACION DE RESPUESTAS DE INICIO ADMINISTRATIVO
// ==================================================

import {
  ADMIN_HOME_TIMEZONE,
  ADMIN_HOME_UPCOMING_LIMIT,
  ADMIN_HOME_UPCOMING_DAYS,
  ADMIN_HOME_APPOINTMENT_DURATION_MINUTES,
  ADMIN_HOME_UPCOMING_STATUSES,
  ADMIN_HOME_OCCUPANCY_STATUSES,
} from '../types/adminHome';

import type {
  GetAdminHomeResponse,
  AdminHomeAppointment,
  AdminHomePermissions,
  AdminHomeMetrics,
  AdminHomeOccupancy,
} from '../types/adminHome';

import {
  isValidDateISO,
  getCenterTodayISO,
  addDaysToDateISO,
} from './centerScheduleDates';

// ==================================================
// UTILIDADES BASICAS
// ==================================================

function invalidResponse(): never {
  throw new Error(
    'La respuesta de Inicio no es válida.'
  );
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function requireRecord(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> {

  if (!isRecord(value)) {
    invalidResponse();
  }

  const actualKeys = Object.keys(value);

  if (
    actualKeys.length !== keys.length ||
    keys.some(
      (key) =>
        !Object.prototype.hasOwnProperty.call(
          value,
          key
        )
    )
  ) {
    invalidResponse();
  }

  return value;
}

function isNonNegativeInteger(
  value: unknown
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isValidText(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 300 &&
    value.trim() === value
  );
}

function isValidDocumentId(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

function isValidCalculatedAt(
  value: unknown
): value is string {

  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(
      value
    )
  ) {
    return false;
  }

  const date = new Date(value);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString() === value
  );
}

// ==================================================
// VALIDACION DE HORARIOS
// ==================================================

function timeToMinutes(
  value: unknown
): number {

  if (
    typeof value !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  ) {
    invalidResponse();
  }

  const [hours, minutes] =
    value.split(':').map(Number);

  return hours * 60 + minutes;
}

// ==================================================
// VALIDACION DE PERMISOS
// ==================================================

function validatePermissions(
  value: unknown
): AdminHomePermissions {

  const data = requireRecord(
    value,
    [
      'canViewCenterMetrics',
      'canViewTestAppointments',
      'canViewTestMetrics',
    ]
  );

  if (
    typeof data.canViewCenterMetrics !== 'boolean' ||
    data.canViewTestAppointments !== true ||
    typeof data.canViewTestMetrics !== 'boolean'
  ) {
    invalidResponse();
  }

  return {
    canViewCenterMetrics:
      data.canViewCenterMetrics,

    canViewTestAppointments: true,

    canViewTestMetrics:
      data.canViewTestMetrics,
  };
}

// ==================================================
// VALIDACION DE OCUPACION
// ==================================================

function validateOccupancy(
  value: unknown,
  permissions: AdminHomePermissions
): AdminHomeOccupancy {

  const data = requireRecord(
    value,
    [
      'percentage',
      'bookableMinutes',
      'occupiedMinutes',
      'status',
    ]
  );

  const status =
    ADMIN_HOME_OCCUPANCY_STATUSES.find(
      (item) => item === data.status
    );

  if (!status) {
    invalidResponse();
  }

  if (
    (
      permissions.canViewCenterMetrics ||
      permissions.canViewTestMetrics
    ) === (status === 'restricted')
  ) {
    invalidResponse();
  }

  if (status !== 'open') {

    if (
      data.percentage !== null ||
      data.bookableMinutes !== null ||
      data.occupiedMinutes !== null
    ) {
      invalidResponse();
    }

    return {
      percentage: null,
      bookableMinutes: null,
      occupiedMinutes: null,
      status,
    };
  }

  const {
    percentage,
    bookableMinutes,
    occupiedMinutes,
  } = data;

  if (
    !isNonNegativeInteger(percentage) ||
    !isNonNegativeInteger(bookableMinutes) ||
    !isNonNegativeInteger(occupiedMinutes) ||
    percentage > 100 ||
    bookableMinutes === 0 ||
    bookableMinutes > 1440 ||
    occupiedMinutes > bookableMinutes ||
    percentage !== Math.round(
      (occupiedMinutes / bookableMinutes) * 100
    )
  ) {
    invalidResponse();
  }

  return {
    percentage,
    bookableMinutes,
    occupiedMinutes,
    status,
  };
}

// ==================================================
// VALIDACION DE INDICADORES
// ==================================================

function validateMetrics(
  value: unknown,
  permissions: AdminHomePermissions
): AdminHomeMetrics {

  const data = requireRecord(
    value,
    [
      'appointmentsToday',
      'pendingToday',
      'completedToday',
      'occupancy',
    ]
  );

  const occupancy = validateOccupancy(
    data.occupancy,
    permissions
  );

  if (
    !permissions.canViewCenterMetrics &&
    !permissions.canViewTestMetrics
  ) {

    if (
      data.appointmentsToday !== null ||
      data.pendingToday !== null ||
      data.completedToday !== null
    ) {
      invalidResponse();
    }

    return {
      appointmentsToday: null,
      pendingToday: null,
      completedToday: null,
      occupancy,
    };
  }

  const {
    appointmentsToday,
    pendingToday,
    completedToday,
  } = data;

  if (
    !isNonNegativeInteger(appointmentsToday) ||
    !isNonNegativeInteger(pendingToday) ||
    !isNonNegativeInteger(completedToday) ||
    pendingToday > appointmentsToday ||
    completedToday >
      appointmentsToday - pendingToday
  ) {
    invalidResponse();
  }

  return {
    appointmentsToday,
    pendingToday,
    completedToday,
    occupancy,
  };
}

// ==================================================
// VALIDACION DE PROXIMAS CITAS
// ==================================================

function validateAppointment(
  value: unknown,
  fromDateISO: string,
  toDateISO: string
): AdminHomeAppointment {

  const data = requireRecord(
    value,
    [
      'appointmentId',
      'patientName',
      'serviceName',
      'dateISO',
      'startTime',
      'endTime',
      'durationMinutes',
      'status',
    ]
  );

  const {
    appointmentId,
    patientName,
    serviceName,
    dateISO,
    startTime,
    endTime,
    durationMinutes,
  } = data;

  const status =
    ADMIN_HOME_UPCOMING_STATUSES.find(
      (item) => item === data.status
    );

  if (
    !isValidDocumentId(appointmentId) ||
    !isValidText(patientName) ||
    !isValidText(serviceName) ||
    !isValidDateISO(dateISO) ||
    dateISO < fromDateISO ||
    dateISO > toDateISO ||
    typeof startTime !== 'string' ||
    typeof endTime !== 'string' ||
    durationMinutes !==
      ADMIN_HOME_APPOINTMENT_DURATION_MINUTES ||
    !status
  ) {
    invalidResponse();
  }

  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);

  if (
    end - start !==
      ADMIN_HOME_APPOINTMENT_DURATION_MINUTES
  ) {
    invalidResponse();
  }

  return {
    appointmentId,
    patientName,
    serviceName,
    dateISO,
    startTime,
    endTime,
    durationMinutes,
    status,
  };
}

// ==================================================
// ORDEN CRONOLOGICO
// ==================================================

function compareAppointments(
  left: AdminHomeAppointment,
  right: AdminHomeAppointment
): number {

  const fields = [
    'dateISO',
    'startTime',
    'appointmentId',
  ] as const;

  for (const field of fields) {

    if (left[field] < right[field]) {
      return -1;
    }

    if (left[field] > right[field]) {
      return 1;
    }
  }

  return 0;
}

// ==================================================
// VALIDACION PUBLICA
// ==================================================

export function validateAdminHomeResponse(
  value: unknown
): GetAdminHomeResponse {

  const data = requireRecord(
    value,
    [
      'success',
      'timezone',
      'calculatedAt',
      'dateISO',
      'center',
      'permissions',
      'metrics',
      'upcoming',
    ]
  );

  const {
    calculatedAt,
    dateISO,
  } = data;

  if (
    data.success !== true ||
    data.timezone !== ADMIN_HOME_TIMEZONE ||
    !isValidCalculatedAt(calculatedAt) ||
    !isValidDateISO(dateISO)
  ) {
    invalidResponse();
  }

  const now = new Date(calculatedAt);

  if (getCenterTodayISO(now) !== dateISO) {
    invalidResponse();
  }

  const center = requireRecord(
    data.center,
    ['name']
  );

  if (!isValidText(center.name)) {
    invalidResponse();
  }

  const permissions = validatePermissions(
    data.permissions
  );

  const metrics = validateMetrics(
    data.metrics,
    permissions
  );

  const upcoming = requireRecord(
    data.upcoming,
    [
      'fromDateISO',
      'toDateISO',
      'appointments',
    ]
  );

  const expectedFromDateISO =
    addDaysToDateISO(
      dateISO,
      1
    );

  const expectedToDateISO =
    addDaysToDateISO(
      expectedFromDateISO,
      ADMIN_HOME_UPCOMING_DAYS - 1
    );

  if (
    upcoming.fromDateISO !== expectedFromDateISO ||
    upcoming.toDateISO !== expectedToDateISO ||
    !Array.isArray(upcoming.appointments) ||
    upcoming.appointments.length >
      ADMIN_HOME_UPCOMING_LIMIT
  ) {
    invalidResponse();
  }

  const appointments: AdminHomeAppointment[] = [];

  const ids = new Set<string>();

  for (const item of upcoming.appointments) {

    const appointment = validateAppointment(
      item,
      expectedFromDateISO,
      expectedToDateISO
    );

    if (ids.has(appointment.appointmentId)) {
      invalidResponse();
    }

    const previous =
      appointments[appointments.length - 1];

    if (
      previous &&
      compareAppointments(
        previous,
        appointment
      ) >= 0
    ) {
      invalidResponse();
    }

    ids.add(appointment.appointmentId);

    appointments.push(appointment);
  }

  return {
    success: true,
    timezone: ADMIN_HOME_TIMEZONE,
    calculatedAt,
    dateISO,

    center: {
      name: center.name,
    },

    permissions,

    metrics,

    upcoming: {
      fromDateISO: expectedFromDateISO,
      toDateISO: expectedToDateISO,
      appointments,
    },
  };
}


// ==================================================
// VALIDACION DE INICIO UNIFICADO
// ==================================================

export function validateAdminHomeV2Response(
  value: unknown
): GetAdminHomeV2Response {

  const data = requireRecord(
    value,
    [
      'success',
      'timezone',
      'calculatedAt',
      'dateISO',
      'center',
      'permissions',
      'metrics',
      'upcoming',
      'todayAppointments',
    ]
  );

  const {
    todayAppointments,
    ...summaryData
  } = data;

  const summary =
    validateAdminHomeResponse(summaryData);

  if (
    !Array.isArray(todayAppointments) ||
    todayAppointments.length > 2000
  ) {
    invalidResponse();
  }

  const dailyResponse =
    validateCenterAppointmentsResponse(
      {
        success: true,
        timezone: summary.timezone,
        fromDateISO: summary.dateISO,
        toDateISO: summary.dateISO,
        appointments: todayAppointments,
      },
      {
        fromDateISO: summary.dateISO,
        toDateISO: summary.dateISO,
      }
    );

  const appointments: FullCenterAppointment[] = [];
  const ids = new Set<string>();

  for (const appointment of dailyResponse.appointments) {

    if (
      appointment.visibility !== 'full' ||
      appointment.deleted !== false ||
      appointment.dateISO !== summary.dateISO ||
      !isValidDocumentId(appointment.id) ||
      !isValidDocumentId(appointment.clientId) ||
      !isValidDocumentId(appointment.serviceId) ||
      !isValidText(appointment.patientName) ||
      !isValidText(appointment.serviceName) ||
      ![
        'pending',
        'confirmed',
        'in_progress',
        'completed',
        'no_show',
      ].includes(appointment.status) ||
      typeof appointment.version !== 'string' ||
      !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
        appointment.version
      ) ||
      ids.has(appointment.id)
    ) {
      invalidResponse();
    }

    const start =
      timeToMinutes(appointment.startTime);

    const end =
      timeToMinutes(appointment.endTime);

    if (
      end - start !==
        ADMIN_HOME_APPOINTMENT_DURATION_MINUTES
    ) {
      invalidResponse();
    }

    const previous =
      appointments[appointments.length - 1];

    if (
      previous &&
      (
        previous.startTime > appointment.startTime ||
        (
          previous.startTime === appointment.startTime &&
          previous.id >= appointment.id
        )
      )
    ) {
      invalidResponse();
    }

    ids.add(appointment.id);
    appointments.push(appointment);
  }

  return {
    ...summary,
    todayAppointments: appointments,
  };
}
