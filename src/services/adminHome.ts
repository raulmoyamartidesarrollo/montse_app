import {
  getCenterAppointments,
} from './centerAppointments';

import type {
  FullCenterAppointment,
} from '../types/centerAppointments';

import { measurePerformance } from '../utils/performanceMonitor';

// ==================================================
// SERVICIO DE INICIO ADMINISTRATIVO
// ==================================================

import {
  httpsCallable,
} from 'firebase/functions';

import {
  functions,
} from '../lib/firebase';

import type {
  GetAdminHomeInput,
  GetAdminHomeResponse,
  GetAdminHomeV2Response,
} from '../types/adminHome';

import {
  validateAdminHomeResponse,
  validateAdminHomeV2Response,
} from '../utils/adminHomeValidation';

// ==================================================
// CLOUD FUNCTION
// ==================================================

const getAdminHomeCallable = httpsCallable<
  GetAdminHomeInput,
  unknown
>(
  functions,
  'getAdminHome'
);

// ==================================================
// RECUPERAR RESUMEN DE INICIO
// ==================================================

/**
 * Recupera el resumen administrativo autorizado.
 *
 * El backend determina:
 *
 * - El usuario autenticado.
 * - El centro correspondiente.
 * - Los permisos efectivos.
 * - La fecha y hora del centro.
 * - Los indicadores diarios.
 * - Las proximas citas autorizadas.
 *
 * No se envian identificadores, roles ni fechas
 * desde el dispositivo.
 *
 * Los errores de Firebase se propagan al consumidor.
 * Las respuestas invalidas se rechazan antes de
 * entregar informacion a la pantalla.
 */
export async function getAdminHome():
  Promise<GetAdminHomeResponse> {

  const response =
    await measurePerformance(
      'getAdminHome',
      () => getAdminHomeCallable({})
    );

  return validateAdminHomeResponse(
    response.data
  );
}


// ==================================================
// CLOUD FUNCTION UNIFICADA DE INICIO
// ==================================================

const getAdminHomeV2Callable = httpsCallable<
  GetAdminHomeInput,
  unknown
>(
  functions,
  'getAdminHomeV2'
);

// ==================================================
// RECUPERAR INICIO EN UNA UNICA PETICION
// ==================================================

export async function getAdminHomeV2():
  Promise<GetAdminHomeV2Response> {

  const response =
    await measurePerformance(
      'getAdminHomeV2',
      () => getAdminHomeV2Callable({})
    );

  return validateAdminHomeV2Response(
    response.data
  );
}


// ==================================================
// SERVICIO DE TRANSICION A INICIO V2
// ==================================================

// Activar despues de desplegar getAdminHomeV2.
const USE_UNIFIED_ADMIN_HOME = true;

export async function loadAdminHome():
  Promise<GetAdminHomeV2Response> {

  if (USE_UNIFIED_ADMIN_HOME) {
    return getAdminHomeV2();
  }

  const summary = await getAdminHome();

  const dailyResponse =
    await getCenterAppointments({
      fromDateISO: summary.dateISO,
      toDateISO: summary.dateISO,
    });

  const todayAppointments =
    dailyResponse.appointments
      .filter(
        (appointment):
          appointment is FullCenterAppointment =>
            appointment.visibility === 'full' &&
            appointment.deleted === false &&
            appointment.status !== 'cancelled' &&
            appointment.dateISO === summary.dateISO
      )
      .sort((first, second) => {

        if (first.startTime !== second.startTime) {
          return first.startTime < second.startTime
            ? -1
            : 1;
        }

        if (first.id === second.id) {
          return 0;
        }

        return first.id < second.id ? -1 : 1;
      });

  return {
    ...summary,
    todayAppointments,
  };
}
