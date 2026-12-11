import type {
  GetAdminAgendaInput,
  GetAdminAgendaResponse,
} from '../types/centerAppointments';

import {
  isValidDateISO,
  addDaysToDateISO,
} from './centerScheduleDates';

// ==================================================
// CONFIGURACION DE CACHE
// ==================================================

const MAX_CACHE_ENTRIES = 12;

const MAX_CACHE_AGE_MS = 60_000;

type AgendaCacheEntry = {
  uid: string;

  dateISO: string;

  storedAt: number;

  response: GetAdminAgendaResponse;
};

let entries: AgendaCacheEntry[] = [];

let generation = 0;

// ==================================================
// VALIDACION DE INTERVALOS
// ==================================================

function isValidRange(
  range: GetAdminAgendaInput
): boolean {

  return (
    isValidDateISO(range.fromDateISO) &&
    isValidDateISO(range.toDateISO) &&
    range.fromDateISO <= range.toDateISO &&
    range.toDateISO <= addDaysToDateISO(
      range.fromDateISO,
      41
    )
  );
}

function containsRange(
  entry: AgendaCacheEntry,
  range: GetAdminAgendaInput
): boolean {

  const availability =
    entry.response.availability;

  return (
    availability.fromDateISO <= range.fromDateISO &&
    availability.toDateISO >= range.toDateISO
  );
}

function overlapsRange(
  entry: AgendaCacheEntry,
  range: GetAdminAgendaInput
): boolean {

  const availability =
    entry.response.availability;

  return (
    availability.fromDateISO <= range.toDateISO &&
    availability.toDateISO >= range.fromDateISO
  );
}

// ==================================================
// GENERACION DE CACHE
// ==================================================

/**
 * Permite descartar peticiones iniciadas antes
 * de una invalidacion de la agenda.
 */
export function getAdminAgendaCacheGeneration():
  number {

  return generation;
}

// ==================================================
// LIMPIAR CACHE
// ==================================================

export function clearAdminAgendaCache(): void {

  entries = [];

  generation += 1;
}

// ==================================================
// INVALIDAR INTERVALOS
// ==================================================

export function invalidateAdminAgendaCache(
  range?: GetAdminAgendaInput
): void {

  generation += 1;

  if (!range) {

    entries = [];

    return;
  }

  entries = entries.filter(
    (entry) => !overlapsRange(entry, range)
  );
}

// ==================================================
// GUARDAR RESPUESTA
// ==================================================

export function setAdminAgendaCache(
  uid: string,
  dateISO: string,
  response: GetAdminAgendaResponse,
  requestGeneration: number,
  now = Date.now()
): boolean {

  if (
    !uid ||
    !isValidDateISO(dateISO) ||
    !Number.isFinite(now) ||
    requestGeneration !== generation
  ) {
    return false;
  }

  const range = {
    fromDateISO:
      response.availability.fromDateISO,

    toDateISO:
      response.availability.toDateISO,
  };

  if (
    !isValidRange(range) ||
    response.appointments.fromDateISO !==
      range.fromDateISO ||
    response.appointments.toDateISO !==
      range.toDateISO
  ) {
    return false;
  }

  // Conservar exclusivamente el usuario actual.
  // Eliminar intervalos solapados para no mezclar
  // respuestas antiguas con otras mas recientes.

  entries = entries.filter(
    (entry) =>
      entry.uid === uid &&
      entry.dateISO === dateISO &&
      !overlapsRange(entry, range)
  );

  entries.unshift({
    uid,
    dateISO,
    storedAt: now,
    response,
  });

  entries = entries.slice(
    0,
    MAX_CACHE_ENTRIES
  );

  return true;
}

// ==================================================
// RECUPERAR INTERVALO
// ==================================================

export function getAdminAgendaCache(
  uid: string,
  dateISO: string,
  range: GetAdminAgendaInput,
  now = Date.now()
): {
  response: GetAdminAgendaResponse;
  stale: boolean;
} | null {

  if (
    !uid ||
    !isValidDateISO(dateISO) ||
    !isValidRange(range) ||
    !Number.isFinite(now)
  ) {
    return null;
  }

  const entry = entries.find(
    (candidate) =>
      candidate.uid === uid &&
      candidate.dateISO === dateISO &&
      containsRange(candidate, range)
  );

  if (!entry) {
    return null;
  }

  const { response } = entry;

  const days = response.availability.days.filter(
    (day) =>
      day.dateISO >= range.fromDateISO &&
      day.dateISO <= range.toDateISO
  );

  // Comprobar que todos los dias solicitados
  // estan realmente disponibles en cache.

  const expectedDates: string[] = [];

  let current = range.fromDateISO;

  while (current <= range.toDateISO) {

    expectedDates.push(current);

    current = addDaysToDateISO(current, 1);
  }

  const availableDates = new Set(
    days.map((day) => day.dateISO)
  );

  if (
    days.length !== expectedDates.length ||
    !expectedDates.every(
      (date) => availableDates.has(date)
    )
  ) {
    return null;
  }

  return {

    stale:
      now < entry.storedAt ||
      now - entry.storedAt >= MAX_CACHE_AGE_MS,

    response: {

      success: true,

      appointments: {
        ...response.appointments,

        ...range,

        appointments:
          response.appointments.appointments.filter(
            (appointment) =>
              appointment.dateISO >= range.fromDateISO &&
              appointment.dateISO <= range.toDateISO
          ),
      },

      availability: {
        ...response.availability,

        ...range,

        days,
      },
    },
  };
}
