import { httpsCallable } from 'firebase/functions';

import { functions } from '../lib/firebase';

import {
  SESSION_PACKAGE_CURRENCY,
} from '../types/sessionPackages';

import type {
  PatientSessionPackage,
  SessionPackageSummary,
  GetPatientSessionPackagesInput,
  GetPatientSessionPackagesResponse,
  CreatePatientSessionPackageInput,
  CreatePatientSessionPackageResponse,
  RefundAppointmentSessionPackageInput,
  RefundAppointmentSessionPackageResponse,
  PatientSessionPackageMovement,
  SessionPackageMovementCursor,
  GetPatientSessionPackageMovementsInput,
  GetPatientSessionPackageMovementsResponse,
} from '../types/sessionPackages';

// ==================================================
// CLOUD FUNCTIONS
// ==================================================

const getPatientSessionPackagesCallable = httpsCallable<
  GetPatientSessionPackagesInput,
  GetPatientSessionPackagesResponse
>(
  functions,
  'getPatientSessionPackages'
);

const createPatientSessionPackageCallable = httpsCallable<
  CreatePatientSessionPackageInput,
  CreatePatientSessionPackageResponse
>(
  functions,
  'createPatientSessionPackage'
);

const refundAppointmentSessionPackageCallable = httpsCallable<
  RefundAppointmentSessionPackageInput,
  RefundAppointmentSessionPackageResponse
>(
  functions,
  'refundAppointmentSessionPackage'
);

const getPatientSessionPackageMovementsCallable = httpsCallable<
  GetPatientSessionPackageMovementsInput,
  GetPatientSessionPackageMovementsResponse
>(
  functions,
  'getPatientSessionPackageMovements'
);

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

function isValidId(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

function isValidAuditUserId(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
}

function isValidDate(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function isValidSessionCount(
  value: unknown
): value is number {
  return (
    isNonNegativeInteger(value) &&
    value >= 1 &&
    value <= 100
  );
}

function isValidPrice(
  value: unknown
): value is number {
  return (
    isNonNegativeInteger(value) &&
    value > 0 &&
    value <= 10000000
  );
}

// ==================================================
// VALIDAR BONO INDIVIDUAL
// ==================================================

function isValidPackage(
  item: PatientSessionPackage,
  clientId: string
): boolean {

  if (
    !item ||
    !isValidId(item.id) ||
    item.clientId !== clientId ||
    typeof item.isTest !== 'boolean' ||
    !isValidSessionCount(item.totalSessions) ||
    !isNonNegativeInteger(item.usedSessions) ||
    !isNonNegativeInteger(item.remainingSessions) ||
    !isValidPrice(item.priceCents) ||
    item.currency !== SESSION_PACKAGE_CURRENCY
  ) {
    return false;
  }

  if (
    item.usedSessions + item.remainingSessions !==
    item.totalSessions
  ) {
    return false;
  }

  if (
    item.status !== 'active' &&
    item.status !== 'exhausted' &&
    item.status !== 'cancelled'
  ) {
    return false;
  }

  if (
    item.status === 'active' &&
    item.remainingSessions === 0
  ) {
    return false;
  }

  if (
    item.status === 'exhausted' &&
    item.remainingSessions !== 0
  ) {
    return false;
  }

  if (
    !isValidDate(item.purchasedAt) ||
    !isValidDate(item.createdAt) ||
    !isValidDate(item.updatedAt) ||
    !isValidAuditUserId(item.createdBy) ||
    !isValidAuditUserId(item.updatedBy) ||
    typeof item.version !== 'string' ||
    !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
      item.version
    )
  ) {
    return false;
  }

  return (
    Date.parse(item.purchasedAt) <=
      Date.parse(item.createdAt) &&
    Date.parse(item.createdAt) <=
      Date.parse(item.updatedAt)
  );
}

// ==================================================
// VALIDAR RESUMEN
// ==================================================

function isValidSummary(
  summary: SessionPackageSummary,
  packages: PatientSessionPackage[]
): boolean {

  if (!summary) {
    return false;
  }

  const expected: SessionPackageSummary = {
    totalPackages: packages.length,

    activePackages: 0,
    exhaustedPackages: 0,
    cancelledPackages: 0,

    totalSessions: 0,
    usedSessions: 0,
    remainingSessions: 0,
  };

  for (const item of packages) {

    if (item.status === 'cancelled') {
      expected.cancelledPackages += 1;
      continue;
    }

    if (item.status === 'active') {
      expected.activePackages += 1;
    }

    if (item.status === 'exhausted') {
      expected.exhaustedPackages += 1;
    }

    expected.totalSessions += item.totalSessions;
    expected.usedSessions += item.usedSessions;
    expected.remainingSessions += item.remainingSessions;
  }

  const keys = Object.keys(expected) as
    Array<keyof SessionPackageSummary>;

  return keys.every(
    (key) =>
      isNonNegativeInteger(summary[key]) &&
      summary[key] === expected[key]
  );
}

// ==================================================
// CONSULTAR BONOS DEL PACIENTE
// ==================================================

export async function getPatientSessionPackages(
  clientId: string
): Promise<GetPatientSessionPackagesResponse> {

  if (!isValidId(clientId)) {
    throw new Error(
      'El identificador del paciente no es válido.'
    );
  }

  const result =
    await getPatientSessionPackagesCallable({
      clientId,
    });

  const data = result.data;

  if (
    !data ||
    data.success !== true ||
    data.clientId !== clientId ||
    !Array.isArray(data.packages) ||
    !data.packages.every(
      (item) => isValidPackage(item, clientId)
    ) ||
    !isValidSummary(data.summary, data.packages)
  ) {
    throw new Error(
      'La respuesta de bonos del paciente no es válida.'
    );
  }

  const uniqueIds = new Set(
    data.packages.map((item) => item.id)
  );

  if (uniqueIds.size !== data.packages.length) {
    throw new Error(
      'La respuesta contiene bonos duplicados.'
    );
  }

  // El servidor determina el siguiente bono FIFO.
  // El móvil no recalcula el orden por fechas.

  if (data.nextPackageId === null) {

    if (data.summary.remainingSessions !== 0) {
      throw new Error(
        'El saldo de bonos es inconsistente.'
      );
    }

  } else {

    const nextPackage = data.packages.find(
      (item) => item.id === data.nextPackageId
    );

    if (
      !isValidId(data.nextPackageId) ||
      !nextPackage ||
      nextPackage.status !== 'active' ||
      nextPackage.remainingSessions <= 0
    ) {
      throw new Error(
        'El siguiente bono disponible no es válido.'
      );
    }
  }

  return data;
}

// ==================================================
// ASIGNAR NUEVO BONO PAGADO
// ==================================================

export async function createPatientSessionPackage(
  input: CreatePatientSessionPackageInput
): Promise<CreatePatientSessionPackageResponse> {

  if (
    !isValidId(input.clientId) ||
    !isValidId(input.requestId) ||
    !isValidSessionCount(input.expectedSessions) ||
    !isValidPrice(input.expectedPriceCents)
  ) {
    throw new Error(
      'Los datos del nuevo bono no son válidos.'
    );
  }

  const result =
    await createPatientSessionPackageCallable(input);

  const data = result.data;

  if (
    !data ||
    data.success !== true ||
    !isValidId(data.packageId) ||
    data.clientId !== input.clientId ||
    data.totalSessions !== input.expectedSessions ||
    data.priceCents !== input.expectedPriceCents ||
    data.currency !== SESSION_PACKAGE_CURRENCY ||
    !isNonNegativeInteger(data.remainingSessions) ||
    data.remainingSessions > data.totalSessions
  ) {
    throw new Error(
      'La respuesta de asignación del bono no es válida.'
    );
  }

  return data;
}


// ==================================================
// DEVOLVER SESION AL BONO ORIGINAL
// ==================================================

export async function refundAppointmentSessionPackage(
  input: RefundAppointmentSessionPackageInput
): Promise<RefundAppointmentSessionPackageResponse> {

  const reason =
    typeof input.reason === 'string'
      ? input.reason.trim()
      : '';

  if (
    !isValidId(input.appointmentId) ||
    !isValidId(input.expectedMovementId) ||
    typeof input.expectedVersion !== 'string' ||
    !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
      input.expectedVersion
    ) ||
    reason.length === 0 ||
    reason.length > 300
  ) {
    throw new Error(
      'Los datos de devolución de la sesión no son válidos.'
    );
  }

  const result =
    await refundAppointmentSessionPackageCallable({
      appointmentId: input.appointmentId,
      expectedVersion: input.expectedVersion,
      expectedMovementId: input.expectedMovementId,
      reason,
    });

  const data = result.data;

  if (
    !data ||
    data.success !== true ||
    data.appointmentId !== input.appointmentId ||
    !isValidId(data.packageId) ||
    !isValidId(data.originalMovementId) ||
    data.originalMovementId !== input.expectedMovementId ||
    !isValidId(data.refundMovementId) ||
    data.refundMovementId === data.originalMovementId ||
    typeof data.alreadyRefunded !== 'boolean'
  ) {
    throw new Error(
      'No se ha podido verificar la respuesta de devolución. Actualiza la agenda antes de volver a intentarlo.'
    );
  }

  return data;
}


// ==================================================
// VALIDAR CURSOR DE MOVIMIENTOS
// ==================================================

function isValidMovementCursor(
  cursor: unknown
): cursor is SessionPackageMovementCursor {

  if (
    typeof cursor !== 'object' ||
    cursor === null ||
    Array.isArray(cursor)
  ) {
    return false;
  }

  const value =
    cursor as SessionPackageMovementCursor;

  return (
    Object.keys(value).length === 3 &&
    isValidId(value.movementId) &&
    Number.isSafeInteger(value.seconds) &&
    value.seconds >= -62135596800 &&
    value.seconds <= 253402300799 &&
    Number.isSafeInteger(value.nanoseconds) &&
    value.nanoseconds >= 0 &&
    value.nanoseconds < 1000000000
  );
}

// ==================================================
// VALIDAR MOVIMIENTO
// ==================================================

function isValidMovement(
  item: PatientSessionPackageMovement,
  clientId: string
): boolean {

  if (
    !item ||
    typeof item !== 'object' ||
    Array.isArray(item) ||
    !isValidId(item.id) ||
    !isValidId(item.packageId) ||
    item.clientId !== clientId ||
    (
      item.appointmentId !== null &&
      !isValidId(item.appointmentId)
    ) ||
    item.sessions !== 1 ||
    !isNonNegativeInteger(item.previousBalance) ||
    !isNonNegativeInteger(item.newBalance) ||
    item.previousBalance > 100 ||
    item.newBalance > 100 ||
    typeof item.reason !== 'string' ||
    item.reason.trim().length === 0 ||
    item.reason.length > 1000 ||
    !isValidDate(item.createdAt) ||
    !isValidAuditUserId(item.createdBy)
  ) {
    return false;
  }

  if (item.type === 'consume') {

    return (
      item.newBalance === item.previousBalance - 1 &&
      item.reversedMovementId === null
    );
  }

  if (item.type === 'refund') {

    return (
      item.newBalance === item.previousBalance + 1 &&
      isValidId(item.reversedMovementId) &&
      item.reversedMovementId !== item.id
    );
  }

  return false;
}

// ==================================================
// CONSULTAR HISTORIAL PAGINADO
// ==================================================

export async function getPatientSessionPackageMovements(
  input: GetPatientSessionPackageMovementsInput
): Promise<GetPatientSessionPackageMovementsResponse> {

  const pageSize =
    input.pageSize === undefined
      ? 20
      : input.pageSize;

  if (
    !isValidId(input.clientId) ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 50 ||
    (
      input.cursor !== undefined &&
      !isValidMovementCursor(input.cursor)
    )
  ) {
    throw new Error(
      'Los datos de consulta del historial no son válidos.'
    );
  }

  const result =
    await getPatientSessionPackageMovementsCallable({
      clientId: input.clientId,

      pageSize,

      ...(input.cursor === undefined
        ? {}
        : { cursor: input.cursor }),
    });

  const data = result.data;

  if (
    !data ||
    data.success !== true ||
    data.clientId !== input.clientId ||
    !Array.isArray(data.movements) ||
    data.movements.length > pageSize ||
    !data.movements.every(
      (item) => isValidMovement(item, input.clientId)
    ) ||
    typeof data.hasMore !== 'boolean'
  ) {
    throw new Error(
      'La respuesta del historial no es válida.'
    );
  }

  const uniqueIds = new Set(
    data.movements.map((item) => item.id)
  );

  if (uniqueIds.size !== data.movements.length) {
    throw new Error(
      'El historial contiene movimientos duplicados.'
    );
  }

  if (
    input.cursor &&
    uniqueIds.has(input.cursor.movementId)
  ) {
    throw new Error(
      'La paginación ha devuelto el movimiento anterior.'
    );
  }

  if (data.hasMore) {

    const lastMovement =
      data.movements[data.movements.length - 1];

    if (
      data.movements.length !== pageSize ||
      !lastMovement ||
      !isValidMovementCursor(data.nextCursor) ||
      data.nextCursor.movementId !== lastMovement.id
    ) {
      throw new Error(
        'El cursor del historial no es válido.'
      );
    }

  } else if (data.nextCursor !== null) {

    throw new Error(
      'El historial contiene un cursor inesperado.'
    );
  }

  return data;
}
