import {
  useCallback,
  useRef,
} from 'react';

import { AppState } from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

import { auth } from '../lib/firebase';

import {
  subscribeAvailabilityChanges,
} from '../services/availabilitySynchronization';

interface Options {
  isBusy: () => boolean;
  onRefresh: () => Promise<void>;
}

export function useAvailabilityAutoRefresh({
  isBusy,
  onRefresh,
}: Options): void {

  const optionsRef = useRef({
    isBusy,
    onRefresh,
  });

  optionsRef.current = {
    isBusy,
    onRefresh,
  };

  useFocusEffect(
    useCallback(() => {

      let active = true;
      let pending = false;
      let running = false;

      const uid = auth.currentUser?.uid;

      let timer:
        ReturnType<typeof setTimeout> | null = null;

      function clearTimer(): void {

        if (timer !== null) {

          clearTimeout(timer);

          timer = null;
        }
      }

      function canRefresh(): boolean {

        return (
          active &&
          Boolean(uid) &&
          auth.currentUser?.uid === uid &&
          AppState.currentState === 'active'
        );
      }

      function schedule(): void {

        if (
          !canRefresh() ||
          !pending ||
          running ||
          timer !== null
        ) {
          return;
        }

        timer = setTimeout(() => {

          timer = null;

          void flush();

        }, 250);
      }

      async function flush(): Promise<void> {

        if (
          !canRefresh() ||
          !pending ||
          running
        ) {
          return;
        }

        if (optionsRef.current.isBusy()) {

          schedule();

          return;
        }

        pending = false;
        running = true;

        try {

          await optionsRef.current.onRefresh();

        } catch (error) {

          console.warn(
            '[SYNC] Error actualizando pantalla:',
            error
          );

        } finally {

          running = false;

          if (pending) {

            schedule();
          }
        }
      }

      const unsubscribe =
        subscribeAvailabilityChanges((change) => {

          if (
            !active ||
            change.uid !== uid ||
            auth.currentUser?.uid !== uid
          ) {
            return;
          }

          pending = true;

          schedule();
        });

      const subscription =
        AppState.addEventListener(
          'change',
          (state) => {

            if (state === 'active') {

              schedule();

            } else {

              clearTimer();
            }
          }
        );

      return () => {

        active = false;
        pending = false;

        clearTimer();

        unsubscribe();
        subscription.remove();
      };

    }, [])
  );
}
