export const SESSION_PACKAGE_CURRENCY = 'EUR' as const;

export type SessionPackageStatus =
  | 'active'
  | 'exhausted'
  | 'cancelled';

// ==================================================
// BONO DEL PACIENTE
// ==================================================

export interface PatientSessionPackage {
  id: string;
  clientId: string;
  isTest: boolean;

  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;

  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;

  status: SessionPackageStatus;

  purchasedAt: string;

  createdAt: string;
  createdBy: string;

  updatedAt: string;
  updatedBy: string;

  version: string;
}

// ==================================================
// RESUMEN DE BONOS
// ==================================================

export interface SessionPackageSummary {
  totalPackages: number;

  activePackages: number;
  exhaustedPackages: number;
  cancelledPackages: number;

  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
}

// ==================================================
// CONSULTAR BONOS
// ==================================================

export interface GetPatientSessionPackagesInput {
  clientId: string;
}

export interface GetPatientSessionPackagesResponse {
  success: true;

  clientId: string;

  summary: SessionPackageSummary;

  nextPackageId: string | null;

  packages: PatientSessionPackage[];
}

// ==================================================
// ASIGNAR BONO PAGADO
// ==================================================

export interface CreatePatientSessionPackageInput {
  clientId: string;
  requestId: string;

  expectedSessions: number;
  expectedPriceCents: number;
}

export interface CreatePatientSessionPackageResponse {
  success: true;

  packageId: string;
  clientId: string;

  totalSessions: number;
  remainingSessions: number;

  priceCents: number;
  currency: typeof SESSION_PACKAGE_CURRENCY;
}


// ==================================================
// DEVOLVER SESION AL BONO ORIGINAL
// ==================================================

export interface RefundAppointmentSessionPackageInput {
  appointmentId: string;

  expectedVersion: string;

  expectedMovementId: string;

  reason: string;
}

export interface RefundAppointmentSessionPackageResponse {
  success: true;

  appointmentId: string;

  packageId: string;

  originalMovementId: string;

  refundMovementId: string;

  alreadyRefunded: boolean;
}


// ==================================================
// HISTORIAL DE MOVIMIENTOS DE BONOS
// ==================================================

export type SessionPackageMovementType =
  | 'consume'
  | 'refund';

export interface PatientSessionPackageMovement {
  id: string;

  packageId: string;
  clientId: string;
  appointmentId: string | null;

  type: SessionPackageMovementType;

  sessions: 1;

  previousBalance: number;
  newBalance: number;

  reason: string;

  reversedMovementId: string | null;

  createdAt: string;
  createdBy: string;
}

// ==================================================
// CURSOR DE PAGINACION
// ==================================================

export interface SessionPackageMovementCursor {
  movementId: string;

  seconds: number;
  nanoseconds: number;
}

// ==================================================
// CONSULTAR HISTORIAL DE MOVIMIENTOS
// ==================================================

export interface GetPatientSessionPackageMovementsInput {
  clientId: string;

  pageSize?: number;

  cursor?: SessionPackageMovementCursor;
}

export interface GetPatientSessionPackageMovementsResponse {
  success: true;

  clientId: string;

  movements: PatientSessionPackageMovement[];

  hasMore: boolean;

  nextCursor: SessionPackageMovementCursor | null;
}
