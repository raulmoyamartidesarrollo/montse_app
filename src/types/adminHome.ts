import type { FullCenterAppointment } from './centerAppointments';

// ==================================================
// CONTRATO FRONTEND DE INICIO ADMINISTRATIVO
// ==================================================
// Debe mantenerse sincronizado con:
// functions/src/adminHome/adminHomeTypes.ts
// ==================================================

import {
  CENTER_SCHEDULE_TIMEZONE as SCHEDULE_TIMEZONE,
} from './centerSchedules';

import {
  APPOINTMENT_DURATION_MINUTES,
} from './centerAppointments';

// ==================================================
// CONSTANTES DE INICIO
// ==================================================

export const ADMIN_HOME_TIMEZONE =
  SCHEDULE_TIMEZONE;

export const ADMIN_HOME_UPCOMING_LIMIT = 5;

export const ADMIN_HOME_UPCOMING_DAYS = 30;

export const ADMIN_HOME_APPOINTMENT_DURATION_MINUTES =
  APPOINTMENT_DURATION_MINUTES;

// ==================================================
// ESTADOS DE PROXIMAS CITAS
// ==================================================

export const ADMIN_HOME_UPCOMING_STATUSES = [
  "pending",
  "confirmed",
] as const;

export type AdminHomeUpcomingStatus =
  typeof ADMIN_HOME_UPCOMING_STATUSES[number];

// ==================================================
// PERMISOS
// ==================================================

export interface AdminHomePermissions {
  canViewCenterMetrics: boolean;
  canViewTestAppointments: boolean;

  canViewTestMetrics: boolean;
}

// ==================================================
// INFORMACION DEL CENTRO
// ==================================================

export interface AdminHomeCenter {
  name: string;
}

// ==================================================
// ESTADOS DE OCUPACION
// ==================================================

export const ADMIN_HOME_OCCUPANCY_STATUSES = [
  "open",
  "closed",
  "vacation",
  "unconfigured",
  "no_slots",
  "restricted",
] as const;

export type AdminHomeOccupancyStatus =
  typeof ADMIN_HOME_OCCUPANCY_STATUSES[number];

// ==================================================
// OCUPACION DE LA JORNADA
// ==================================================

export interface AdminHomeOccupancy {
  percentage: number | null;

  bookableMinutes: number | null;

  occupiedMinutes: number | null;

  status: AdminHomeOccupancyStatus;
}

// ==================================================
// INDICADORES DIARIOS
// ==================================================

export interface AdminHomeMetrics {
  appointmentsToday: number | null;

  pendingToday: number | null;

  completedToday: number | null;

  occupancy: AdminHomeOccupancy;
}

// ==================================================
// PROXIMA CITA AUTORIZADA
// ==================================================

/**
 * Contiene exclusivamente los datos necesarios
 * para mostrar una cita en la pantalla de Inicio.
 *
 * No incluye informacion clinica, notas,
 * datos de contacto ni informacion de bonos.
 */
export interface AdminHomeAppointment {
  appointmentId: string;

  patientName: string;

  serviceName: string;

  dateISO: string;

  startTime: string;

  endTime: string;

  durationMinutes:
    typeof ADMIN_HOME_APPOINTMENT_DURATION_MINUTES;

  status: AdminHomeUpcomingStatus;
}

// ==================================================
// INTERVALO DE PROXIMAS CITAS
// ==================================================

export interface AdminHomeUpcomingAppointments {
  fromDateISO: string;

  toDateISO: string;

  appointments: AdminHomeAppointment[];
}

// ==================================================
// PETICION DE INICIO
// ==================================================

/**
 * El backend determina la fecha actual,
 * el centro y los permisos efectivos.
 *
 * No se aceptan fechas, identificadores de centro
 * ni roles proporcionados por el cliente.
 */
export type GetAdminHomeInput =
  Record<string, never>;

// ==================================================
// RESPUESTA DE INICIO
// ==================================================

export interface GetAdminHomeResponse {
  success: true;

  timezone: typeof ADMIN_HOME_TIMEZONE;

  calculatedAt: string;

  dateISO: string;

  center: AdminHomeCenter;

  permissions: AdminHomePermissions;

  metrics: AdminHomeMetrics;

  upcoming: AdminHomeUpcomingAppointments;
}


// ==================================================
// RESPUESTA UNIFICADA DE INICIO
// ==================================================

export interface GetAdminHomeV2Response
  extends GetAdminHomeResponse {

  todayAppointments: FullCenterAppointment[];
}
