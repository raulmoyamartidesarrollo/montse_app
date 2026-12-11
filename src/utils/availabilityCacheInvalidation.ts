import {
  clearAdminHomeCache,
} from './adminHomeCache';

import {
  clearAdminAgendaCache,
  invalidateAdminAgendaCache,
} from './adminAgendaCache';

// ==================================================
// INVALIDACION GLOBAL DE DISPONIBILIDAD
// ==================================================

export function invalidateAvailabilityCaches(): void {

  clearAdminHomeCache();

  invalidateAdminAgendaCache();
}

// ==================================================
// LIMPIEZA COMPLETA AL CAMBIAR DE SESION
// ==================================================

export function clearAvailabilityCaches(): void {

  clearAdminHomeCache();

  clearAdminAgendaCache();
}
