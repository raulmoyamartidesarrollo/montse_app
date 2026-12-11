import {
  AppState,
} from 'react-native';

import {
  getCenterClockSnapshot,
  getCenterClockChange,
  getNextCenterClockDelay,
  type CenterClockChange,
  type CenterClockSnapshot,
} from '../utils/centerClock';

// ==================================================
// ESTADO COMPARTIDO
// ==================================================

type ClockSubscriber = (
  change: CenterClockChange
) => void;

const subscribers =
  new Set<ClockSubscriber>();

let snapshot =
  getCenterClockSnapshot();

let timer:
  ReturnType<typeof setTimeout> | null = null;

let running = false;

let appStateSubscription:
  ReturnType<typeof AppState.addEventListener> |
  null = null;

// ==================================================
// LIMPIAR TEMPORIZADOR
// ==================================================

function clearTimer(): void {

  if (timer !== null) {

    clearTimeout(timer);

    timer = null;
  }
}

// ==================================================
// PUBLICAR CAMBIOS
// ==================================================

function updateClock(): void {

  const current =
    getCenterClockSnapshot();

  const change =
    getCenterClockChange(
      snapshot,
      current
    );

  snapshot = current;

  if (!change) {
    return;
  }

  if (__DEV__ && change.dayChanged) {

    console.log(
      '[CLOCK] Cambio de dia:',
      change.previous.dateISO,
      '->',
      change.current.dateISO
    );
  }

  for (const subscriber of [...subscribers]) {

    try {

      subscriber(change);

    } catch (error) {

      console.error(
        '[CLOCK] Error notificando cambio:',
        error
      );
    }
  }
}

// ==================================================
// PROGRAMAR SIGUIENTE MINUTO
// ==================================================

function schedule(): void {

  clearTimer();

  if (
    !running ||
    AppState.currentState !== 'active'
  ) {
    return;
  }

  timer = setTimeout(() => {

    timer = null;

    try {

      updateClock();

    } finally {

      schedule();
    }

  }, getNextCenterClockDelay());
}

// ==================================================
// INICIAR RELOJ
// ==================================================

export function startCenterClock(): void {

  if (running) {
    return;
  }

  running = true;

  appStateSubscription =
    AppState.addEventListener(
      'change',
      (state) => {

        if (state === 'active') {

          updateClock();

          schedule();

        } else {

          clearTimer();
        }
      }
    );

  if (AppState.currentState === 'active') {

    updateClock();

    schedule();
  }
}

// ==================================================
// DETENER RELOJ
// ==================================================

export function stopCenterClock(): void {

  running = false;

  clearTimer();

  appStateSubscription?.remove();

  appStateSubscription = null;
}

// ==================================================
// SUSCRIBIRSE A CAMBIOS
// ==================================================

export function subscribeCenterClock(
  subscriber: ClockSubscriber
): () => void {

  subscribers.add(subscriber);

  return () => {

    subscribers.delete(subscriber);
  };
}

// ==================================================
// CONSULTAR HORA ACTUAL
// ==================================================

export function readCenterClock():
  CenterClockSnapshot {

  return getCenterClockSnapshot();
}
