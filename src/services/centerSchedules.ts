import { httpsCallable } from 'firebase/functions';

import { functions } from '../lib/firebase';

import {
  isCenterSchedulePermissions,
} from '../types/centerSchedulePermissions';

import type {
  CenterScheduleWithPermissions,
  GetCenterScheduleResponse,
  UpdateCenterWeeklyScheduleInput,
  UpdateCenterWeeklyScheduleResponse,
} from '../types/centerSchedules';

// ==================================================
// CLOUD FUNCTIONS
// ==================================================

const getCenterScheduleCallable = httpsCallable<
  Record<string, never>,
  GetCenterScheduleResponse
>(
  functions,
  'getCenterSchedule'
);

const updateCenterWeeklyScheduleCallable = httpsCallable<
  UpdateCenterWeeklyScheduleInput,
  UpdateCenterWeeklyScheduleResponse
>(
  functions,
  'updateCenterWeeklySchedule'
);

// ==================================================
// VALIDAR REVISIÓN DEL HORARIO
// ==================================================

function isValidWeeklyRevision(
  value: unknown
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

// ==================================================
// RECUPERAR HORARIOS DEL CENTRO
// ==================================================

export async function getCenterSchedule(): Promise<CenterScheduleWithPermissions> {
  const response = await getCenterScheduleCallable({});

  const data = response.data;

  if (
    !data ||
    data.success !== true ||
    !isCenterSchedulePermissions(data.permissions) ||
    !data.schedule ||
    typeof data.schedule.weeklyConfigured !== 'boolean' ||
    !isValidWeeklyRevision(data.schedule.weeklyRevision) ||
    typeof data.schedule.timezone !== 'string' ||
    !data.schedule.weekly ||
    typeof data.schedule.weekly !== 'object' ||
    Array.isArray(data.schedule.weekly)
  ) {
    throw new Error(
      'No se ha podido recuperar el horario del centro.'
    );
  }

  return {
    ...data.schedule,

    permissions: {
      canWriteSchedules:
        data.permissions.canWriteSchedules,

      canReadPrivateReasons:
        data.permissions.canReadPrivateReasons,
    },
  };
}

// ==================================================
// ACTUALIZAR HORARIO SEMANAL
// ==================================================

export async function updateCenterWeeklySchedule(
  input: UpdateCenterWeeklyScheduleInput
): Promise<number> {
  if (
    !isValidWeeklyRevision(input.expectedRevision) ||
    input.expectedRevision >= Number.MAX_SAFE_INTEGER
  ) {
    throw new Error(
      'La revisión del horario semanal no es válida.'
    );
  }

  const response =
    await updateCenterWeeklyScheduleCallable(input);

  const data = response.data;

  if (
    data?.success !== true ||
    !isValidWeeklyRevision(data.weeklyRevision) ||
    data.weeklyRevision !== input.expectedRevision + 1
  ) {
    throw new Error(
      'No se ha podido confirmar la revisión del horario guardado.'
    );
  }

  return data.weeklyRevision;
}
