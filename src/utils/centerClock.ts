import {
  CENTER_SCHEDULE_TIMEZONE,
} from '../types/centerSchedules';

import {
  getCenterTodayISO,
} from './centerScheduleDates';

// ==================================================
// TIPOS
// ==================================================

export interface CenterClockSnapshot {
  dateISO: string;
  time: string;
  minutes: number;
  minuteKey: number;
}

export interface CenterClockChange {
  previous: CenterClockSnapshot;
  current: CenterClockSnapshot;
  dayChanged: boolean;
  minuteChanged: boolean;
}

// ==================================================
// FORMATEADOR COMPARTIDO
// ==================================================

const timeFormatter = new Intl.DateTimeFormat(
  'en-GB',
  {
    timeZone: CENTER_SCHEDULE_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }
);

// ==================================================
// HORA ACTUAL DEL CENTRO
// ==================================================

export function getCenterClockSnapshot(
  now: Date = new Date()
): CenterClockSnapshot {

  if (!Number.isFinite(now.getTime())) {
    throw new Error(
      'La fecha del reloj no es válida.'
    );
  }

  const parts =
    timeFormatter.formatToParts(now);

  const hour = Number(
    parts.find(
      (part) => part.type === 'hour'
    )?.value
  );

  const minute = Number(
    parts.find(
      (part) => part.type === 'minute'
    )?.value
  );

  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    throw new Error(
      'La hora del centro no es válida.'
    );
  }

  return {
    dateISO: getCenterTodayISO(now),

    time:
      `${String(hour).padStart(2, '0')}:` +
      String(minute).padStart(2, '0'),

    minutes:
      hour * 60 + minute,

    minuteKey:
      Math.floor(now.getTime() / 60_000),
  };
}

// ==================================================
// DETECTAR CAMBIOS TEMPORALES
// ==================================================

export function getCenterClockChange(
  previous: CenterClockSnapshot,
  current: CenterClockSnapshot
): CenterClockChange | null {

  const dayChanged =
    previous.dateISO !== current.dateISO;

  const minuteChanged =
    previous.minuteKey !== current.minuteKey ||
    previous.time !== current.time;

  if (!dayChanged && !minuteChanged) {
    return null;
  }

  return {
    previous,
    current,
    dayChanged,
    minuteChanged,
  };
}

// ==================================================
// TIEMPO HASTA EL SIGUIENTE MINUTO
// ==================================================

export function getNextCenterClockDelay(
  now = Date.now()
): number {

  if (!Number.isFinite(now)) {
    throw new Error(
      'La hora del dispositivo no es válida.'
    );
  }

  const elapsed =
    ((now % 60_000) + 60_000) % 60_000;

  return 60_000 - elapsed + 50;
}

// ==================================================
// COMPROBAR SI UN HORARIO YA HA PASADO
// ==================================================

export function hasCenterSlotPassed(
  dateISO: string,
  startTime: string,
  clock: CenterClockSnapshot
): boolean {

  if (
    !/^([01][0-9]|2[0-3]):[0-5][0-9]$/
      .test(startTime)
  ) {
    return true;
  }

  if (dateISO < clock.dateISO) {
    return true;
  }

  if (dateISO > clock.dateISO) {
    return false;
  }

  const [hour, minute] =
    startTime.split(':').map(Number);

  return (
    hour * 60 + minute <= clock.minutes
  );
}
