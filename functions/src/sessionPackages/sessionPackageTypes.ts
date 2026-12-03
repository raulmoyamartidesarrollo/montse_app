import type { Timestamp } from "firebase-admin/firestore";

// ==================================================
// CONSTANTES
// ==================================================

export const SESSION_PACKAGE_CURRENCY = "EUR" as const;

export const DEFAULT_PACKAGE_SESSIONS = 10;

export const MIN_PACKAGE_SESSIONS = 1;

export const MAX_PACKAGE_SESSIONS = 100;

export const MAX_PACKAGE_PRICE_CENTS = 10000000;

// ==================================================
// ESTADOS
// ==================================================

export type SessionPackageStatus =
  | "active"
  | "exhausted"
  | "cancelled";

export type SessionPackageMovementType =
  | "consume"
  | "refund";

// ==================================================
// CONFIGURACIÓN DEL CENTRO
// ==================================================

export interface SessionPackageSettings {
  enabled: boolean;
  sessionsPerPackage: number;
  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;
}

// ==================================================
// BONO DEL PACIENTE
// ==================================================

export interface SessionPackageDocument {
  clientId: string;
  isTest: boolean;

  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;

  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;

  status: SessionPackageStatus;

  purchasedAt: Timestamp;

  createdAt: Timestamp;
  createdBy: string;

  updatedAt: Timestamp;
  updatedBy: string;
}

// ==================================================
// MOVIMIENTOS
// ==================================================

export interface SessionPackageMovementDocument {
  packageId: string;
  clientId: string;
  appointmentId: string | null;

  type: SessionPackageMovementType;

  sessions: 1;

  previousBalance: number;
  newBalance: number;

  reason: string;

  reversedMovementId: string | null;

  createdAt: Timestamp;
  createdBy: string;
}

// ==================================================
// CONSUMO VINCULADO A UNA CITA
// ==================================================

export interface AppointmentSessionPackageRefund {
  movementId: string;

  refundedAt: Timestamp;
  refundedBy: string;

  reason: string;
}

export interface AppointmentSessionPackageUsage {
  packageId: string;
  movementId: string;

  consumedAt: Timestamp;
  consumedBy: string;

  // Compatibilidad con consumos anteriores.
  refund?: AppointmentSessionPackageRefund | null;
}

// ==================================================
// PETICIONES
// ==================================================

export interface GetSessionPackagesInput {
  clientId: string;
}

export interface CreateSessionPackageInput {
  clientId: string;
  requestId: string;

  expectedSessions: number;
  expectedPriceCents: number;
}

// ==================================================
// RESPUESTAS
// ==================================================

export interface CreateSessionPackageResult {
  success: true;
  packageId: string;
  clientId: string;
  totalSessions: number;
  remainingSessions: number;
  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;
}


// ==================================================
// DEVOLUCIÓN DE UNA SESIÓN ASOCIADA A UNA CITA
// ==================================================

export interface RefundAppointmentSessionPackageInput {
  appointmentId: string;

  expectedVersion: string;
  expectedMovementId: string;

  reason: string;
}

export interface RefundAppointmentSessionPackageResult {
  success: true;

  appointmentId: string;
  packageId: string;

  originalMovementId: string;
  refundMovementId: string;

  alreadyRefunded: boolean;
}


/* ==================================================
 * PAGINACIÓN DEL HISTORIAL DE MOVIMIENTOS
 * ================================================== */

export const DEFAULT_MOVEMENT_PAGE_SIZE = 20;

export const MAX_MOVEMENT_PAGE_SIZE = 50;

export interface SessionPackageMovementCursor {
  movementId: string;

  seconds: number;
  nanoseconds: number;
}

export interface GetSessionPackageMovementsInput {
  clientId: string;

  pageSize: number;

  cursor?: SessionPackageMovementCursor;
}
