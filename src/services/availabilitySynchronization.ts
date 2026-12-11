import { AppState } from 'react-native';

import {
  invalidateAvailabilityCaches,
} from '../utils/availabilityCacheInvalidation';

import {
  doc,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';

import {
  auth,
  db,
} from '../lib/firebase';

import {
  createAvailabilityRevisionTracker,
  parseAvailabilityRevision,
} from '../utils/availabilityRevision';

import {
  isRecoverableSynchronizationError,
  getSynchronizationRetryDelay,
} from '../utils/availabilityReconnect';

// ==================================================
// CONFIGURACION
// ==================================================

const CENTER_ID = 'montse-main';

const SYNCHRONIZATION_COLLECTION =
  'synchronization';

const SYNCHRONIZATION_DOCUMENT =
  'availability';

// ==================================================
// TIPOS
// ==================================================

export interface AvailabilityChange {

  uid: string;

  revision: number;

  initial: boolean;
}

type AvailabilitySubscriber = (
  change: AvailabilityChange
) => void;

// ==================================================
// ESTADO CENTRALIZADO
// ==================================================

const subscribers =
  new Set<AvailabilitySubscriber>();

const tracker =
  createAvailabilityRevisionTracker();

let unsubscribe: Unsubscribe | null = null;

let activeUid: string | null = null;

let sessionGeneration = 0;

let listenerGeneration = 0;

let retryAttempt = 0;

let retryTimer:
  ReturnType<typeof setTimeout> | null = null;

let recoveryPending = false;

let terminalError = false;

// ==================================================
// PUBLICAR CAMBIO
// ==================================================

function publish(
  change: AvailabilityChange
): void {

  invalidateAvailabilityCaches();

  for (const subscriber of [...subscribers]) {

    try {

      subscriber(change);

    } catch (error) {

      console.error(
        '[SYNC] Error procesando actualizacion',
        error
      );
    }
  }
}

// ==================================================
// VALIDAR SESION
// ==================================================

function isCurrentSession(
  uid: string,
  generation: number
): boolean {

  return (
    generation === sessionGeneration &&
    activeUid === uid &&
    auth.currentUser?.uid === uid
  );
}

// ==================================================
// CANCELAR REINTENTO
// ==================================================

function clearRetryTimer(): void {

  if (retryTimer !== null) {

    clearTimeout(retryTimer);

    retryTimer = null;
  }
}

// ==================================================
// CERRAR LISTENER
// ==================================================

function detachListener(): void {

  listenerGeneration += 1;

  const previous = unsubscribe;

  unsubscribe = null;

  previous?.();
}

// ==================================================
// DETENER SINCRONIZACION
// ==================================================

export function stopAvailabilitySynchronization():
  void {

  sessionGeneration += 1;

  clearRetryTimer();

  detachListener();

  activeUid = null;

  retryAttempt = 0;

  recoveryPending = false;

  terminalError = false;

  tracker.reset();
}

// ==================================================
// SUSPENDER REINTENTOS EN SEGUNDO PLANO
// ==================================================

export function pauseAvailabilitySynchronization():
  void {

  clearRetryTimer();
}

// ==================================================
// PROGRAMAR RECONEXION
// ==================================================

function scheduleReconnect(
  uid: string,
  generation: number
): void {

  if (
    !isCurrentSession(uid, generation) ||
    terminalError ||
    retryTimer !== null ||
    unsubscribe !== null ||
    AppState.currentState !== 'active'
  ) {
    return;
  }

  const delay =
    getSynchronizationRetryDelay(
      retryAttempt
    );

  if (delay === null) {

    console.warn(
      '[SYNC] Limite de reintentos alcanzado.'
    );

    return;
  }

  retryAttempt += 1;

  retryTimer = setTimeout(() => {

    retryTimer = null;

    if (
      !isCurrentSession(uid, generation) ||
      AppState.currentState !== 'active' ||
      terminalError
    ) {
      return;
    }

    attachListener(uid, generation);

  }, delay);

  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__
  ) {

    console.log(
      '[SYNC] Reconexion programada:',
      delay,
      'ms'
    );
  }
}

// ==================================================
// CONECTAR LISTENER
// ==================================================

function attachListener(
  uid: string,
  generation: number
): void {

  if (
    !isCurrentSession(uid, generation) ||
    unsubscribe !== null ||
    terminalError ||
    AppState.currentState !== 'active'
  ) {
    return;
  }

  const currentListener =
    ++listenerGeneration;

  const isCurrentListener = () => (
    isCurrentSession(uid, generation) &&
    currentListener === listenerGeneration
  );

  const reference = doc(
    db,
    'centers',
    CENTER_ID,
    SYNCHRONIZATION_COLLECTION,
    SYNCHRONIZATION_DOCUMENT
  );

  const handleError = (error: unknown) => {

    if (!isCurrentListener()) {
      return;
    }

    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? String(error.code)
        : '';

    detachListener();

    recoveryPending = true;

    if (
      !isRecoverableSynchronizationError(code)
    ) {

      terminalError = true;

      console.warn(
        '[SYNC] Listener detenido:',
        code
      );

      return;
    }

    scheduleReconnect(uid, generation);
  };

  try {

    const subscription = onSnapshot(
      reference,

      {
        includeMetadataChanges: true,
      },

      (snapshot) => {

        if (!isCurrentListener()) {
          return;
        }

        if (snapshot.metadata.fromCache) {

          recoveryPending = true;

          return;
        }

        if (snapshot.metadata.hasPendingWrites) {
          return;
        }

        const revision = snapshot.exists()
          ? parseAvailabilityRevision(
              snapshot.data()
            )
          : 0;

        if (revision === null) {

          console.warn(
            '[SYNC] Revision no valida.'
          );

          return;
        }

        const previous =
          tracker.current();

        const initial =
          previous === null;

        const changed =
          tracker.accept(revision);

        // Nunca sustituir una revision conocida
        // por una revision anterior.

        if (
          previous !== null &&
          revision < previous
        ) {
          return;
        }

        const recovered =
          recoveryPending;

        retryAttempt = 0;

        recoveryPending = false;

        clearRetryTimer();

        if (!changed && !recovered) {
          return;
        }

        if (
          typeof __DEV__ !== 'undefined' &&
          __DEV__
        ) {

          console.log(
            '[SYNC][AVAILABILITY]',
            'revision=' + revision,
            'initial=' + initial,
            'recovered=' + recovered
          );
        }

        publish({
          uid,
          revision,
          initial,
        });
      },

      handleError
    );

    if (!isCurrentListener()) {

      subscription();

      return;
    }

    unsubscribe = subscription;

  } catch (error) {

    handleError(error);
  }
}

// ==================================================
// INICIAR O RECUPERAR SINCRONIZACION
// ==================================================

export function startAvailabilitySynchronization(
  uid: string
): void {

  if (
    !uid ||
    auth.currentUser?.uid !== uid ||
    AppState.currentState !== 'active'
  ) {
    return;
  }

  if (activeUid !== uid) {

    stopAvailabilitySynchronization();

    activeUid = uid;
  }

  if (
    unsubscribe !== null ||
    terminalError
  ) {
    return;
  }

  clearRetryTimer();

  retryAttempt = 0;

  attachListener(
    uid,
    sessionGeneration
  );
}

// ==================================================
// SUSCRIPCIONES INTERNAS
// ==================================================

export function subscribeAvailabilityChanges(
  subscriber: AvailabilitySubscriber
): () => void {

  subscribers.add(subscriber);

  return () => {

    subscribers.delete(subscriber);
  };
}

export function getAvailabilitySynchronizationRevision():
  number | null {

  return tracker.current();
}
