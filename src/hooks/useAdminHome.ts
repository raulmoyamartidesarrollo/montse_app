import {
  subscribeCenterClock,
} from '../services/centerClock';

import {
  subscribeAvailabilityChanges,
} from '../services/availabilitySynchronization';

import {
  useCallback,
  useRef,
  useState,
} from 'react';

import { AppState } from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

import {
  onAuthStateChanged,
} from 'firebase/auth';

import { auth } from '../lib/firebase';

import {
  loadAdminHome,
} from '../services/adminHome';

import type {
  GetAdminHomeV2Response,
} from '../types/adminHome';

import {
  getCenterTodayISO,
} from '../utils/centerScheduleDates';

import {
  readAdminHomeCache,
  writeAdminHomeCache,
  clearAdminHomeCache,
  getAdminHomeCacheGeneration,
} from '../utils/adminHomeCache';

type LoadMode = 'initial' | 'refresh';

type LoadHandler = (
  mode: LoadMode
) => Promise<void>;

interface HomeState {
  uid: string;
  response: GetAdminHomeV2Response;
}

export function useAdminHome() {

  const [state, setState] =
    useState<HomeState | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const loadRef =
    useRef<LoadHandler | null>(null);

  useFocusEffect(
    useCallback(() => {

      let active = true;
      let requestId = 0;
      let pending = false;
      let reloadRequested = false;

      let observedUid =
        auth.currentUser?.uid ?? null;

      const canApplyResult = (
        currentRequestId: number,
        uid: string
      ): boolean => (
        active &&
        currentRequestId === requestId &&
        auth.currentUser?.uid === uid &&
        AppState.currentState === 'active'
      );

      const load: LoadHandler = async (
        mode
      ) => {

        const uid = auth.currentUser?.uid;

        if (
          !active ||
          !uid ||
          pending ||
          AppState.currentState !== 'active'
        ) {
          return;
        }

        pending = true;

        const currentRequestId =
          ++requestId;

        const generation =
          getAdminHomeCacheGeneration();

        const cached =
          readAdminHomeCache(
            uid,
            getCenterTodayISO()
          );

        setError(null);

        if (cached) {

          setState({
            uid,
            response: cached,
          });

          setLoading(false);

        } else {

          // Conservar los datos visibles de la misma
          // sesion mientras se actualizan.

          setState(previous => {

            if (
              previous?.uid === uid &&
              previous.response.dateISO ===
                getCenterTodayISO()
            ) {
              return previous;
            }

            return null;
          });
        }
        setRefreshing(mode === 'refresh');

        try {

          const response =
            await loadAdminHome();

          if (!canApplyResult(currentRequestId, uid)) {
            return;
          }

          if (response.dateISO !== getCenterTodayISO()) {

            reloadRequested = true;

            return;
          }

          if (
            !writeAdminHomeCache(
              uid,
              response,
              generation
            )
          ) {

            reloadRequested = true;

            return;
          }

          setState({
            uid,
            response,
          });

        } catch (cause) {

          if (!canApplyResult(currentRequestId, uid)) {
            return;
          }

          if (
            generation !==
              getAdminHomeCacheGeneration()
          ) {

            reloadRequested = true;

            return;
          }

          const code =
            (cause as { code?: string } | null)?.code;

          const accessDenied =
            code === 'functions/permission-denied' ||
            code === 'functions/unauthenticated';

          if (accessDenied) {
            clearAdminHomeCache();
            setState(null);
          }

          setError(
            'No se ha podido actualizar el resumen de la clínica. Inténtalo de nuevo.'
          );

        } finally {

          if (currentRequestId === requestId) {

            pending = false;

            if (canApplyResult(currentRequestId, uid)) {
              if (reloadRequested) {

                reloadRequested = false;

                void load('initial');

              } else {

                setLoading(false);
                setRefreshing(false);
              }
            }
          }
        }
      };

      loadRef.current = load;

      // Actualizacion automatica cuando cambia
      // la disponibilidad del centro.
      const unsubscribeAvailability =
        subscribeAvailabilityChanges((change) => {

          if (
            !active ||
            change.uid !== auth.currentUser?.uid ||
            AppState.currentState !== 'active'
          ) {
            return;
          }

          if (pending) {

            reloadRequested = true;

            return;
          }

          void load('initial');
        });

      const unsubscribeClock =
        subscribeCenterClock((change) => {

          if (
            !active ||
            !change.dayChanged ||
            !auth.currentUser?.uid ||
            AppState.currentState !== 'active'
          ) {
            return;
          }

          clearAdminHomeCache();

          setState(null);
          setLoading(true);

          if (pending) {

            reloadRequested = true;

            return;
          }

          void load('initial');
        });

      const unsubscribeAuth =
        onAuthStateChanged(auth, (user) => {

          const nextUid = user?.uid ?? null;

          if (nextUid === observedUid) {
            return;
          }

          observedUid = nextUid;
          requestId += 1;
          pending = false;
          reloadRequested = false;

          clearAdminHomeCache();

          setState(null);
          setError(null);
          setLoading(true);
          setRefreshing(false);

          if (nextUid) {
            void load('initial');
          }
        });

      if (AppState.currentState === 'active') {
        void load('initial');
      }

      const subscription =
        AppState.addEventListener(
          'change',
          (appState) => {

            if (appState === 'active') {
              void load('initial');
              return;
            }

            requestId += 1;
            pending = false;
            reloadRequested = false;

            setRefreshing(false);
          }
        );

      return () => {

        active = false;
        requestId += 1;
        pending = false;
        reloadRequested = false;

        loadRef.current = null;

        subscription.remove();
        unsubscribeAuth();
        unsubscribeAvailability();
        unsubscribeClock();

      };

    }, [])
  );

  const refresh = useCallback(() => {
    void loadRef.current?.('refresh');
  }, []);

  const retry = useCallback(() => {
    void loadRef.current?.('initial');
  }, []);

  const data =
    state &&
    state.uid === auth.currentUser?.uid &&
    state.response.dateISO === getCenterTodayISO()
      ? state.response
      : null;

  return {
    data,
    todayAppointments:
      data?.todayAppointments ?? [],
    todayAppointmentsError: null,
    loading,
    refreshing,
    error,
    refresh,
    retry,
  };
}
