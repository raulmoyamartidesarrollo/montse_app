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
} from '../types/adminHome';

import {
  validateAdminHomeResponse,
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
    await getAdminHomeCallable({});

  return validateAdminHomeResponse(
    response.data
  );
}
