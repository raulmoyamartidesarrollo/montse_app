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
  getAdminHome,
} from '../services/adminHome';

import type {
  GetAdminHomeResponse,
} from '../types/adminHome';

import {
  getCenterAppointments,
} from '../services/centerAppointments';

import type {
  FullCenterAppointment,
} from '../types/centerAppointments';

type LoadMode = 'initial' | 'refresh';

type LoadHandler = (
  mode: LoadMode
) => Promise<void>;

export function useAdminHome() {

  const [data, setData] =
    useState<GetAdminHomeResponse | null>(null);

  const [todayAppointments, setTodayAppointments] =
    useState<FullCenterAppointment[]>([]);

  const [todayAppointmentsError, setTodayAppointmentsError] =
    useState<string | null>(null);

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

      const canApplyResult = (
        currentRequestId: number
      ): boolean => (
        active &&
        currentRequestId === requestId &&
        AppState.currentState === 'active'
      );

      const load: LoadHandler = async (
        mode
      ) => {

        if (
          !active ||
          AppState.currentState !== 'active'
        ) {
          return;
        }

        const currentRequestId =
          ++requestId;

        setError(null);
        setData(null);
        setTodayAppointments([]);
        setTodayAppointmentsError(null);

        setLoading(mode === 'initial');
        setRefreshing(mode === 'refresh');

        try {

          const response =
            await getAdminHome();

          if (!canApplyResult(currentRequestId)) {
            return;
          }

          setData(response);

          try {

            const dailyResponse =
              await getCenterAppointments({
                fromDateISO: response.dateISO,
                toDateISO: response.dateISO,
              });

            if (!canApplyResult(currentRequestId)) {
              return;
            }

            const appointments =
              dailyResponse.appointments
                .filter(
                  (appointment):
                    appointment is FullCenterAppointment =>
                      appointment.visibility === 'full' &&
                      appointment.deleted === false &&
                      appointment.status !== 'cancelled' &&
                      appointment.dateISO === response.dateISO
                )
                .sort((first, second) =>
                  first.startTime.localeCompare(
                    second.startTime
                  ) ||
                  first.id.localeCompare(second.id)
                );

            setTodayAppointments(appointments);

          } catch {

            if (!canApplyResult(currentRequestId)) {
              return;
            }

            setTodayAppointments([]);

            setTodayAppointmentsError(
              'No se han podido recuperar las citas de hoy.'
            );
          }

        } catch {

          if (!canApplyResult(currentRequestId)) {
            return;
          }

          setData(null);
          setTodayAppointments([]);
          setTodayAppointmentsError(null);

          setError(
            'No se ha podido cargar el resumen de la clínica. Inténtalo de nuevo.'
          );

        } finally {

          if (canApplyResult(currentRequestId)) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      };

      loadRef.current = load;

      if (AppState.currentState === 'active') {
        void load('initial');
      } else {
        setData(null);
        setTodayAppointments([]);
        setTodayAppointmentsError(null);
        setError(null);
        setLoading(true);
        setRefreshing(false);
      }

      const subscription =
        AppState.addEventListener(
          'change',
          (state) => {

            if (state === 'active') {
              void load('initial');
              return;
            }

            requestId += 1;

            setData(null);
            setTodayAppointments([]);
            setTodayAppointmentsError(null);
            setError(null);
            setLoading(true);
            setRefreshing(false);
          }
        );

      return () => {

        active = false;
        requestId += 1;

        loadRef.current = null;

        subscription.remove();

        setData(null);
        setTodayAppointments([]);
        setTodayAppointmentsError(null);
        setError(null);
        setLoading(true);
        setRefreshing(false);
      };

    }, [])
  );

  const refresh = useCallback(() => {
    void loadRef.current?.('refresh');
  }, []);

  const retry = useCallback(() => {
    void loadRef.current?.('initial');
  }, []);

  return {
    data,
    todayAppointments,
    todayAppointmentsError,
    loading,
    refreshing,
    error,
    refresh,
    retry,
  };
}
