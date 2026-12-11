import {
  CENTER_SCHEDULE_TIMEZONE,
} from '../types/centerSchedules';

import {
  getCenterTodayISO,
} from './centerScheduleDates';

export function isAppointmentSlotExpired(
  dateISO: string,
  startTime: string,
  now: Date = new Date()
): boolean {

  const todayISO = getCenterTodayISO(now);

  if (dateISO < todayISO) {
    return true;
  }

  if (dateISO > todayISO) {
    return false;
  }

  const currentTime = new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: CENTER_SCHEDULE_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }
  ).format(now);

  return startTime <= currentTime;
}

export function filterCurrentAppointmentSlots<
  T extends { startTime: string }
>(
  slots: readonly T[],
  dateISO: string,
  now: Date = new Date(),
  originalStartTime?: string
): T[] {

  return slots.filter(
    slot =>
      slot.startTime === originalStartTime ||
      !isAppointmentSlotExpired(
        dateISO,
        slot.startTime,
        now
      )
  );
}
