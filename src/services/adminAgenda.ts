import {
  httpsCallable,
} from 'firebase/functions';

import {
  auth,
  functions,
} from '../lib/firebase';

import {
  createSharedRequests,
} from '../utils/sharedRequests';

import {
  getAdminAgendaCacheGeneration,
} from '../utils/adminAgendaCache';

import {
  getCenterTodayISO,
} from '../utils/centerScheduleDates';

import type {
  GetAdminAgendaInput,
  GetAdminAgendaResponse,
} from '../types/centerAppointments';

import {
  validateAdminAgendaResponse,
} from '../utils/adminAgendaValidation';

import {
  measurePerformance,
} from '../utils/performanceMonitor';

import {
  getCenterAppointments,
  getCenterAvailability,
} from './centerAppointments';

// ==================================================
// CLOUD FUNCTION UNIFICADA
// ==================================================

const getAdminAgendaCallable = httpsCallable<
  GetAdminAgendaInput,
  unknown
>(
  functions,
  'getAdminAgenda'
);

export async function getAdminAgenda(
  input: GetAdminAgendaInput
): Promise<GetAdminAgendaResponse> {

  const response =
    await measurePerformance(
      'getAdminAgenda',
      () => getAdminAgendaCallable(input)
    );

  return validateAdminAgendaResponse(
    response.data,
    input
  );
}

// ==================================================
// COMPATIBILIDAD TEMPORAL CON EL BACKEND ACTUAL
// ==================================================

// Activar despues de desplegar getAdminAgenda.
const USE_UNIFIED_ADMIN_AGENDA = true;

async function fetchAdminAgenda(
  input: GetAdminAgendaInput
): Promise<GetAdminAgendaResponse> {

  if (USE_UNIFIED_ADMIN_AGENDA) {
    return getAdminAgenda(input);
  }

  const [
    appointments,
    availability,
  ] = await Promise.all([
    getCenterAppointments(input),
    getCenterAvailability(input),
  ]);

  return {
    success: true,
    appointments,
    availability,
  };
}


// ==================================================
// EVITAR PETICIONES SIMULTANEAS IDENTICAS
// ==================================================

const sharedAgendaRequests =
  createSharedRequests<GetAdminAgendaResponse>();

export async function loadAdminAgenda(
  input: GetAdminAgendaInput
): Promise<GetAdminAgendaResponse> {

  const uid = auth.currentUser?.uid;

  if (!uid) {
    throw new Error(
      'Debes iniciar sesión.'
    );
  }

  const query = {
    fromDateISO: input.fromDateISO,
    toDateISO: input.toDateISO,
  };

  const generation =
    getAdminAgendaCacheGeneration();

  const dateISO =
    getCenterTodayISO();

  const key = JSON.stringify([
    uid,
    dateISO,
    generation,
    query.fromDateISO,
    query.toDateISO,
  ]);

  return sharedAgendaRequests.run(
    key,
    async () => {

      if (auth.currentUser?.uid !== uid) {
        throw new Error(
          'La sesión ha cambiado.'
        );
      }

      if (
        typeof __DEV__ !== 'undefined' &&
        __DEV__
      ) {
        console.log(
          '[AGENDA][FETCH]',
          query.fromDateISO,
          query.toDateISO,
          'generation=' + generation
        );
      }

      const response =
        await fetchAdminAgenda(query);

      if (
        auth.currentUser?.uid !== uid ||
        generation !== getAdminAgendaCacheGeneration() ||
        dateISO !== getCenterTodayISO()
      ) {
        throw new Error(
          'La consulta de agenda ha quedado desactualizada.'
        );
      }

      return response;
    }
  );
}
