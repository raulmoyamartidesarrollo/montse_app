import type {
  CenterSchedulePermissions,
} from './centerSchedulePermissions';

// ==================================================
// CONSTANTES DE CONFIGURACIÓN
// ==================================================

export const APPOINTMENT_DURATION_MINUTES = 60;

export const APPOINTMENT_SLOT_MINUTES = 60;

export const APPOINTMENT_TIMEZONE = 'Europe/Madrid';

export const MAX_APPOINTMENT_NOTES_LENGTH = 1000;

export const APPOINTMENT_RECURRENCE_INTERVALS = [
  1,
  2,
  3,
  4,
] as const;

// ==================================================
// ESTADOS DE LAS CITAS
// ==================================================

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
] as const;

export type AppointmentStatus =
  typeof APPOINTMENT_STATUSES[number];

export const APPOINTMENT_STATUS_LABELS: Record<
  AppointmentStatus,
  string
> = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  in_progress: 'En curso',
  completed: 'Finalizada',
  cancelled: 'Cancelada',
  no_show: 'No presentado',
};

// ==================================================
// ORIGEN DE LA CITA
// ==================================================

export type AppointmentSource =
  | 'admin'
  | 'patient';

// ==================================================
// VISTAS DE LA AGENDA
// ==================================================

export type AgendaViewMode =
  | 'day'
  | 'week'
  | 'month';

// ==================================================
// CITAS RECURRENTES
// ==================================================

export type AppointmentRecurrenceInterval =
  typeof APPOINTMENT_RECURRENCE_INTERVALS[number];

export type AppointmentRecurrenceEnd =
  | {
      type: 'count';
      count: number;
    }
  | {
      type: 'date';
      endDateISO: string;
    };

export interface AppointmentRecurrence {
  intervalWeeks: AppointmentRecurrenceInterval;
  end: AppointmentRecurrenceEnd;
}

export type AppointmentSeriesScope =
  | 'single'
  | 'following'
  | 'all';

// ==================================================
// TRAMO HORARIO DE UNA CITA
// ==================================================

export interface AppointmentTimeRange {
  dateISO: string;
  startTime: string;
  endTime: string;
}

// ==================================================
// CITA DEL CENTRO
// ==================================================

export interface AppointmentSessionPackageRefund {
  movementId: string;

  refundedAt: string;
  refundedBy: string;

  reason: string;
}

export interface AppointmentSessionPackageUsage {
  packageId: string;
  movementId: string;

  consumedAt: string;
  consumedBy: string;

  refund: AppointmentSessionPackageRefund | null;
}

export interface CenterAppointment
  extends AppointmentTimeRange {

  id: string;

  // Paciente.
  clientId: string;
  patientName: string;

  // Servicio.
  serviceId: string;
  serviceName: string;
  priceCents: number;
  currency: 'EUR';

  // Horario.
  durationMinutes: number;
  timezone: typeof APPOINTMENT_TIMEZONE;

  // Estado.
  status: AppointmentStatus;
  source: AppointmentSource;

  // Observaciones administrativas.
  notes: string;

  // Serie recurrente.
  recurrenceId: string | null;

  // Vinculación clínica.
  clinicalEpisodeId: string | null;
  clinicalSessionId: string | null;

  // Consumo de una sesión del bono.
  sessionPackageUsage:
    AppointmentSessionPackageUsage | null;

  // Eliminación lógica.
  deleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;

  // Cancelación.
  cancelledAt: string | null;
  cancelledBy: string | null;

  // Auditoría.
  createdAt: string | null;
  createdBy: string;

  updatedAt: string | null;
  updatedBy: string;
}

// ==================================================
// SERIE DE CITAS RECURRENTES
// ==================================================

export interface CenterAppointmentSeries {
  id: string;

  clientId: string;
  serviceId: string;

  startDateISO: string;
  startTime: string;

  intervalWeeks: AppointmentRecurrenceInterval;

  end: AppointmentRecurrenceEnd;

  createdAt: string | null;
  createdBy: string;

  updatedAt: string | null;
  updatedBy: string;
}

// ==================================================
// CREAR CITA
// ==================================================

/**
 * Datos administrativos de un paciente nuevo
 * creado durante una reserva desde la agenda.
 */
export interface QuickAppointmentPatientInput {
  name: string;
  surname: string;
  phone?: string;
  email?: string;
}

/**
 * Una reserva debe utilizar un paciente existente
 * o crear uno nuevo, pero nunca ambos.
 */
export type AppointmentPatientSelection =
  | {
      clientId: string;
      newClient?: never;
    }
  | {
      clientId?: never;
      newClient: QuickAppointmentPatientInput;
    };

export type CreateCenterAppointmentInput =
  AppointmentPatientSelection & {
  serviceId: string;

  dateISO: string;
  startTime: string;

  notes: string;

  recurrence?: AppointmentRecurrence;

  // Identificador único de la operación.
  requestId: string;

  // Permite guardar únicamente las fechas disponibles
  // de una serie recurrente, previa confirmación.
  allowPartial: boolean;

  // Fechas disponibles aceptadas por el administrador.
  // El servidor comprobará nuevamente su disponibilidad.
  acceptedDates: string[];
};

// ==================================================
// CONSULTAR CITAS
// ==================================================

export interface GetCenterAppointmentsInput {
  fromDateISO: string;
  toDateISO: string;
}

// ==================================================
// RESPUESTAS DEL BACKEND
// ==================================================

// ==================================================
// VISIBILIDAD DE LAS CITAS EN LA AGENDA
// ==================================================

export type AppointmentVisibility =
  | 'full'
  | 'restricted';

/**
 * Cita completa para usuarios autorizados
 * a consultar los datos del paciente.
 */
export interface FullCenterAppointment
  extends CenterAppointment {

  visibility: 'full';

  // Versión precisa para el control de concurrencia.
  version: string;
}

/**
 * Bloque de ocupación sin información personal,
 * clínica, económica ni identificadores.
 *
 * No permite consultar ni modificar la cita.
 */
export interface RestrictedCenterAppointment
  extends AppointmentTimeRange {

  visibility: 'restricted';

  durationMinutes: typeof APPOINTMENT_DURATION_MINUTES;
}

/**
 * Elemento que puede mostrarse en cualquiera
 * de las vistas de la agenda.
 */
export type CenterAgendaAppointment =
  | FullCenterAppointment
  | RestrictedCenterAppointment;

// ==================================================
// RESPUESTA DE CONSULTA DE CITAS
// ==================================================

export interface GetCenterAppointmentsResponse {
  success: boolean;

  timezone: typeof APPOINTMENT_TIMEZONE;

  fromDateISO: string;
  toDateISO: string;

  appointments: CenterAgendaAppointment[];
}

export interface CreatedAppointmentPatient {
  clientId: string;

  // Null cuando se recupera una operacion
  // que ya habia sido confirmada anteriormente.
  linkingCode: string | null;
}

export interface CreateCenterAppointmentResponse {
  success: boolean;

  appointmentIds: string[];
  recurrenceId: string | null;

  createdDates: string[];
  skippedDates: string[];

  totalRequested: number;
  totalCreated: number;
  totalSkipped: number;

  createdPatient?: CreatedAppointmentPatient;
}

// ==================================================
// PREVISUALIZAR CITA INDIVIDUAL O RECURRENTE
// ==================================================

export type PreviewCenterAppointmentInput =
  AppointmentPatientSelection & {
  serviceId: string;

  dateISO: string;
  startTime: string;

  recurrence?: AppointmentRecurrence;
};

// ==================================================
// RESULTADO DE DISPONIBILIDAD
// ==================================================

export type AppointmentPreviewStatus =
  | 'available'
  | 'occupied'
  | 'past'
  | 'closed'
  | 'vacation'
  | 'outside_schedule'
  | 'unconfigured';

export const APPOINTMENT_PREVIEW_STATUS_LABELS: Record<
  AppointmentPreviewStatus,
  string
> = {
  available: 'Disponible',
  occupied: 'Horario ocupado',
  past: 'Horario pasado',
  closed: 'Centro cerrado',
  vacation: 'Vacaciones',
  outside_schedule: 'Fuera del horario',
  unconfigured: 'Horario no configurado',
};

// ==================================================
// PREVISUALIZACIÓN DE CADA SESIÓN
// ==================================================

export interface AppointmentPreviewOccurrence
  extends AppointmentTimeRange {

  status: AppointmentPreviewStatus;

  available: boolean;
}

// ==================================================
// RESUMEN DE DISPONIBILIDAD
// ==================================================

export interface AppointmentPreviewSummary {
  total: number;
  available: number;
  conflicts: number;
  allAvailable: boolean;
}

// ==================================================
// RESPUESTA DE PREVISUALIZACIÓN
// ==================================================

export interface PreviewCenterAppointmentResponse {
  success: boolean;

  timezone: typeof APPOINTMENT_TIMEZONE;

  durationMinutes: typeof APPOINTMENT_DURATION_MINUTES;

  calculatedAt: string;

  clientId: string | null;
  serviceId: string;

  serviceName: string;
  priceCents: number;
  currency: 'EUR';

  occurrences: AppointmentPreviewOccurrence[];

  summary: AppointmentPreviewSummary;
}


// ==================================================
// MODIFICAR CITA INDIVIDUAL
// ==================================================

export interface UpdateCenterAppointmentInput {
  appointmentId: string;

  // Versión original de la cita al abrir el formulario.
  expectedVersion: string;

  clientId: string;
  serviceId: string;

  dateISO: string;
  startTime: string;

  notes: string;
}

export interface UpdateCenterAppointmentResponse {
  success: boolean;

  appointmentId: string;

  dateISO: string;
  startTime: string;
  endTime: string;
}


// ==================================================
// CAMBIAR ESTADO DE UNA CITA
// ==================================================

export interface SetCenterAppointmentStatusInput {
  appointmentId: string;
  status: AppointmentStatus;

  // Solo consumir cuando el administrador lo elija.
  consumeSessionPackage?: boolean;

  // Versión original de la cita.
  expectedVersion?: string;
}

export interface SetCenterAppointmentStatusResponse {
  success: boolean;
  appointmentId: string;
  status: AppointmentStatus;
}


// ==================================================
// ELIMINAR CITA INDIVIDUAL
// ==================================================

export interface DeleteCenterAppointmentInput {
  appointmentId: string;
}

export interface DeleteCenterAppointmentResponse {
  success: boolean;
  appointmentId: string;
  deleted: true;
}


// ==================================================
// MODIFICAR SERIES RECURRENTES
// ==================================================

export type AppointmentSeriesUpdateScope =
  | 'following'
  | 'all';

// ==================================================
// PREVISUALIZAR MODIFICACIÓN DE SERIE
// ==================================================

export interface PreviewCenterAppointmentSeriesInput {
  appointmentId: string;

  scope: AppointmentSeriesUpdateScope;

  serviceId: string;

  dateISO: string;
  startTime: string;

  notes: string;
}

// ==================================================
// RESULTADO INDIVIDUAL DE LA MODIFICACIÓN
// ==================================================

export interface AppointmentSeriesPreviewOccurrence {
  appointmentId: string;

  originalDateISO: string;
  originalStartTime: string;
  originalEndTime: string;

  dateISO: string;
  startTime: string;
  endTime: string;

  status: AppointmentPreviewStatus;

  available: boolean;
}

// ==================================================
// RESPUESTA DE PREVISUALIZACIÓN
// ==================================================

export interface PreviewCenterAppointmentSeriesResponse {
  success: boolean;

  previewFingerprint: string;

  recurrenceId: string;

  timezone: typeof APPOINTMENT_TIMEZONE;

  calculatedAt: string;

  occurrences: AppointmentSeriesPreviewOccurrence[];

  summary: AppointmentPreviewSummary;
}

// ==================================================
// CONFIRMAR MODIFICACIÓN DE SERIE
// ==================================================

export interface UpdateCenterAppointmentSeriesInput
  extends PreviewCenterAppointmentSeriesInput {

  allowPartial: boolean;

  previewFingerprint: string;

  acceptedAppointmentIds: string[];

  // Identificador único de la operación.
  requestId: string;
}

// ==================================================
// RESPUESTA DE MODIFICACIÓN
// ==================================================

export interface UpdateCenterAppointmentSeriesResponse {
  success: boolean;

  recurrenceId: string;

  updatedAppointmentIds: string[];

  skippedAppointmentIds: string[];

  totalRequested: number;

  totalUpdated: number;

  totalSkipped: number;
}


// ==================================================
// DISPONIBILIDAD DE LA AGENDA
// ==================================================

export type AvailabilityScheduleSource =
  | 'weekly'
  | 'special'
  | 'vacation'
  | 'unconfigured';

export type AvailabilitySlotStatus =
  | 'available'
  | 'occupied'
  | 'past';

export interface AvailabilityPeriod {
  start: string;
  end: string;
}

export interface AvailabilitySlot {
  startTime: string;
  endTime: string;
  status: AvailabilitySlotStatus;
}

export interface AvailabilityDay {
  dateISO: string;
  source: AvailabilityScheduleSource;
  closed: boolean;
  reason: string;
  periods: AvailabilityPeriod[];
  slots: AvailabilitySlot[];
}

export type GetCenterAvailabilityInput =
  GetCenterAppointmentsInput;

export interface GetCenterAvailabilityResponse {
  success: boolean;

  timezone: typeof APPOINTMENT_TIMEZONE;

  fromDateISO: string;
  toDateISO: string;

  calculatedAt: string;

  permissions: CenterSchedulePermissions;

  days: AvailabilityDay[];
}


// ==================================================
// HISTORIAL DE CITAS DEL PACIENTE
// ==================================================

export type PatientAppointmentView =
  | 'upcoming'
  | 'history';

export const DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE = 20;

export const MAX_PATIENT_APPOINTMENT_PAGE_SIZE = 50;

export interface PatientAppointmentCursor {
  appointmentId: string;
  dateISO: string;
  startTime: string;
}

export interface GetPatientAppointmentsInput {
  clientId: string;

  view: PatientAppointmentView;

  pageSize?: number;

  cursor?: PatientAppointmentCursor;
}

export interface GetPatientAppointmentsResponse {
  success: true;

  clientId: string;

  view: PatientAppointmentView;

  timezone: typeof APPOINTMENT_TIMEZONE;

  appointments: FullCenterAppointment[];

  hasMore: boolean;

  nextCursor: PatientAppointmentCursor | null;
}


// ==================================================
// CONSULTA UNIFICADA DE AGENDA ADMINISTRATIVA
// ==================================================

export type GetAdminAgendaInput =
  GetCenterAppointmentsInput;

export interface GetAdminAgendaResponse {
  success: true;

  appointments: GetCenterAppointmentsResponse;

  availability: GetCenterAvailabilityResponse;
}
