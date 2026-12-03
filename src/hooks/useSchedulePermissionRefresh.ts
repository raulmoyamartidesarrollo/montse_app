import {
  useCallback,
  useEffect,
  useRef,
} from 'react';

import {
  AppState,
} from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

// ==================================================
// TIPOS
// ==================================================

type SchedulePermissionRefreshOptions = {
  onRefresh: () => void | Promise<void>;
  onInvalidate?: () => void;
  enabled?: boolean;
};

// ==================================================
// ACTUALIZAR PERMISOS DE HORARIOS
// ==================================================

export default function useSchedulePermissionRefresh({
  onRefresh,
  onInvalidate,
  enabled = true,
}: SchedulePermissionRefreshOptions): void {

  const refreshRef = useRef(onRefresh);

  const invalidateRef = useRef(onInvalidate);

  useEffect(() => {
    refreshRef.current = onRefresh;
    invalidateRef.current = onInvalidate;
  }, [onRefresh, onInvalidate]);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) {
        return;
      }

      let active = true;

      let previousAppState =
        AppState.currentState;

      const refresh = () => {
        if (!active) {
          return;
        }

        invalidateRef.current?.();

        void refreshRef.current();
      };

      // Consultar al recuperar el foco únicamente
      // cuando la aplicación está activa.

      if (
        previousAppState === 'active' ||
        previousAppState == null
      ) {
        refresh();
      } else {
        invalidateRef.current?.();
      }

      // Consultar al regresar del segundo plano.

      const subscription = AppState.addEventListener(
        'change',
        (nextAppState) => {
          const wasActive =
            previousAppState === 'active';

          previousAppState = nextAppState;

          if (!active) {
            return;
          }

          if (nextAppState !== 'active') {
            invalidateRef.current?.();
            return;
          }

          if (!wasActive) {
            refresh();
          }
        }
      );

      return () => {
        active = false;

        subscription.remove();

        invalidateRef.current?.();
      };
    }, [enabled])
  );
}
