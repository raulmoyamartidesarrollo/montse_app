import {
  subscribeCenterClock,
  readCenterClock,
} from '../../services/centerClock';

import {
  hasCenterSlotPassed,
} from '../../utils/centerClock';

import {
  subscribeAvailabilityChanges,
} from '../../services/availabilitySynchronization';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Share,
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';

import type {
  BottomTabNavigationProp,
} from '@react-navigation/bottom-tabs';

import type {
  RouteProp,
} from '@react-navigation/native';

import type {
  AdminAgendaAction,
  AdminTabParamList,
} from '../../navigation/AdminNavigator';

import type {
  ClinicalAppointmentNavigation,
} from '../../navigation/AdminPatientsNavigator';

import {
  getAdminNavigationGuard,
} from '../../navigation/AdminNavigationGuard';

import type {
  AppointmentClinicalAction,
} from '../../utils/appointmentClinicalAction';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { colors } from '../../theme/colors';

import AgendaViewSelector from '../../components/admin/agenda/AgendaViewSelector';
import AgendaDateNavigation from '../../components/admin/agenda/AgendaDateNavigation';
import AgendaDayStatus from '../../components/admin/agenda/AgendaDayStatus';
import AgendaAppointmentCard from '../../components/admin/agenda/AgendaAppointmentCard';
import AgendaAvailableSlot from '../../components/admin/agenda/AgendaAvailableSlot';
import AgendaBreakBlock from '../../components/admin/agenda/AgendaBreakBlock';
import AgendaWeekView from '../../components/admin/agenda/AgendaWeekView';
import AgendaMonthView from '../../components/admin/agenda/AgendaMonthView';
import CreateAppointmentModal from '../../components/admin/agenda/CreateAppointmentModal';
import AppointmentDetailModal from '../../components/admin/agenda/AppointmentDetailModal';
import EditAppointmentModal from '../../components/admin/agenda/EditAppointmentModal';

import {
  loadAdminAgenda,
} from '../../services/adminAgenda';

import {
  auth,
} from '../../lib/firebase';

import {
  onAuthStateChanged,
} from 'firebase/auth';

import {
  getAdminAgendaCache,
  setAdminAgendaCache,
  clearAdminAgendaCache,
  invalidateAdminAgendaCache,
  getAdminAgendaCacheGeneration,
} from '../../utils/adminAgendaCache';

import {
  clearAdminHomeCache,
} from '../../utils/adminHomeCache';

import {
  getCenterTodayISO,
  isValidDateISO,
  addDaysToDateISO,
  addMonthsToDateISO,
  getMonthStartISO,
  getMonthEndISO,
  formatCenterDate,
  formatCalendarMonth,
} from '../../utils/centerScheduleDates';

import {
  buildAgendaDayTimeline,
} from '../../utils/agendaTimeline';

import type {
  AgendaTimelineItem,
} from '../../utils/agendaTimeline';

import type {
  AgendaViewMode,
  AvailabilityDay,
  CenterAgendaAppointment,
  FullCenterAppointment,
} from '../../types/centerAppointments';

// ==================================================
// TIPOS
// ==================================================

type AgendaData = {
  uid: string;
  loadedDateISO: string;
  fromDateISO: string;
  toDateISO: string;
  days: AvailabilityDay[];
  appointments: CenterAgendaAppointment[];
};

type AgendaRange = {
  fromDateISO: string;
  toDateISO: string;
};

// ==================================================
// INTERVALOS DE CONSULTA
// ==================================================

function getAgendaRange(
  dateISO: string,
  mode: AgendaViewMode
): AgendaRange {

  if (mode === 'week') {

    const date = new Date(
      `${dateISO}T12:00:00.000Z`
    );

    const offset =
      (date.getUTCDay() + 6) % 7;

    const monday = addDaysToDateISO(
      dateISO,
      -offset
    );

    return {
      fromDateISO: monday,
      toDateISO: addDaysToDateISO(monday, 6),
    };
  }

  if (mode === 'month') {
    return {
      fromDateISO: getMonthStartISO(dateISO),
      toDateISO: getMonthEndISO(dateISO),
    };
  }

  return {
    fromDateISO: dateISO,
    toDateISO: dateISO,
  };
}

// ==================================================
// TÍTULO DEL PERIODO
// ==================================================

function getAgendaTitle(
  dateISO: string,
  mode: AgendaViewMode,
  range: AgendaRange
): string {

  if (mode === 'month') {
    return formatCalendarMonth(dateISO);
  }

  if (mode === 'week') {

    const first = formatCenterDate(
      range.fromDateISO,
      {
        day: 'numeric',
        month: 'short',
      }
    );

    const last = formatCenterDate(
      range.toDateISO,
      {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }
    );

    return `${first} – ${last}`;
  }

  const title = formatCenterDate(
    dateISO,
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }
  );

  return (
    title.charAt(0).toUpperCase() +
    title.slice(1)
  );
}

// ==================================================
// PANTALLA PRINCIPAL
// ==================================================

export default function AdminAgendaScreen() {

  const insets = useSafeAreaInsets();

  const navigation = useNavigation<
    BottomTabNavigationProp<AdminTabParamList, 'Agenda'>
  >();

  const route = useRoute<
    RouteProp<AdminTabParamList, 'Agenda'>
  >();

  const isFocused = useIsFocused();

  const [pendingHomeAction, setPendingHomeAction] =
    useState<AdminAgendaAction | null>(null);

  const [viewMode, setViewMode] =
    useState<AgendaViewMode>('day');

  const [selectedDateISO, setSelectedDateISO] =
    useState(getCenterTodayISO);

  const [todayISO, setTodayISO] =
    useState(getCenterTodayISO);

  const [clock, setClock] =
    useState(readCenterClock);

  const [data, setData] =
    useState<AgendaData | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [revalidating, setRevalidating] =
    useState(false);

  const preserveDataRef = useRef(false);

  const [error, setError] =
    useState<string | null>(null);

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const forceRefreshRef = useRef(false);

  const lastUidRef = useRef(
    auth.currentUser?.uid ?? null
  );

  const [selectedAppointment, setSelectedAppointment] =
    useState<FullCenterAppointment | null>(null);

  const [editingAppointment, setEditingAppointment] =
    useState<FullCenterAppointment | null>(null);

  const closeAppointmentDetail = useCallback(() => {
    setSelectedAppointment(null);
  }, []);

  const handleClinicalAppointmentAction = (
    action: Exclude<
      AppointmentClinicalAction,
      { type: 'unavailable' }
    >
  ) => {

    const appointment = selectedAppointment;

    if (
      !appointment ||
      appointment.deleted ||
      appointment.id !== action.appointmentId ||
      appointment.clientId !== action.clientId ||
      AppState.currentState !== 'active' ||
      !navigation.isFocused()
    ) {
      return;
    }

    const appointmentContext: ClinicalAppointmentNavigation =
      action.type === 'create'
        ? {
            type: 'create',
            appointmentId: action.appointmentId,
            dateISO: action.dateISO,
          }
        : {
            type: 'view',
            appointmentId: action.appointmentId,
            episodeId: action.episodeId,
            sessionId: action.sessionId,
          };

    const openClinicalHistory = () => {

      if (
        AppState.currentState !== 'active' ||
        !navigation.isFocused()
      ) {
        return;
      }

      setSelectedAppointment(null);

      navigation.navigate('Pacientes', {
        screen: 'PatientClinicalHistory',
        initial: false,
        params: {
          clientId: appointment.clientId,
          patientName: appointment.patientName,
          appointmentContext,
          initialEpisodeId: undefined,
          returnTo: 'agenda',
        },
      });
    };

    const guard = getAdminNavigationGuard();

    if (guard?.shouldPreventNavigation()) {
      guard.confirmNavigation(openClinicalHistory);
      return;
    }

    openClinicalHistory();
  };

  const handleAppointmentChanged = useCallback(() => {

    invalidateAdminAgendaCache();
    clearAdminHomeCache();

    forceRefreshRef.current = true;
    preserveDataRef.current = true;

    setSelectedAppointment(null);
    setEditingAppointment(null);

    setRevalidating(true);
    setError(null);

    setRefreshVersion(
      (previous) => previous + 1
    );

  }, []);

  const [newAppointment, setNewAppointment] =
    useState<{
      dateISO: string;
      startTime: string;
    } | null>(null);

  const {
    fromDateISO,
    toDateISO,
  } = getAgendaRange(
    selectedDateISO,
    viewMode
  );

  const range = useMemo(
    () => ({
      fromDateISO,
      toDateISO,
    }),
    [fromDateISO, toDateISO]
  );

  const title = useMemo(
    () => getAgendaTitle(
      selectedDateISO,
      viewMode,
      range
    ),
    [selectedDateISO, viewMode, range]
  );

  // ==================================================
  // ACCESOS DIRECTOS DESDE INICIO
  // ==================================================

  useEffect(() => {

    const action = route.params?.action;

    if (!isFocused || !action) {
      return;
    }

    // Consumir el parametro para evitar reaperturas.
    navigation.setParams({
      action: undefined,
    });

    setPendingHomeAction(null);

    if (!isValidDateISO(action.dateISO)) {
      return;
    }

    setSelectedAppointment(null);
    setEditingAppointment(null);
    setNewAppointment(null);

    setData(null);
    setLoading(true);
    setError(null);

    forceRefreshRef.current =
      action.type !== 'day';

    setSelectedDateISO(action.dateISO);
    setViewMode('day');

    if (action.type !== 'day') {
      setPendingHomeAction(action);
    }

    setRefreshVersion(
      (previous) => previous + 1
    );

  }, [
    isFocused,
    navigation,
    route.params?.action,
  ]);

  // ==================================================
  // RECUPERAR DATOS DE FIREBASE
  // ==================================================

  useFocusEffect(
    useCallback(() => {

      let active = true;
      let requestId = 0;
      let pending = false;
      let reloadRequested = false;

      const canApplyResult = (
        id: number,
        uid: string
      ): boolean => (
        active &&
        id === requestId &&
        auth.currentUser?.uid === uid &&
        AppState.currentState === 'active'
      );

      const load = async (
        force = false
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

        const preserveData =
          preserveDataRef.current;

        preserveDataRef.current = false;

        const currentRequestId =
          ++requestId;

        const currentDateISO =
          getCenterTodayISO();

        const generation =
          getAdminAgendaCacheGeneration();

        setTodayISO(currentDateISO);
        setError(null);

        const cached =
          getAdminAgendaCache(
            uid,
            currentDateISO,
            range
          );

        if (cached) {

          setData({
            uid,
            loadedDateISO: currentDateISO,

            ...range,

            days:
              cached.response.availability.days,

            appointments:
              cached.response.appointments.appointments,
          });

          setLoading(false);

          if (!force && !cached.stale) {

            pending = false;
            setRefreshing(false);
            setRevalidating(false);

            return;
          }

        } else if (preserveData) {

          setLoading(false);

        } else {

          setData(null);
          setLoading(true);
        }

        setRevalidating(true);

        try {

          const response =
            await loadAdminAgenda(range);

          if (
            !canApplyResult(
              currentRequestId,
              uid
            )
          ) {
            return;
          }

          if (
            currentDateISO !== getCenterTodayISO() ||
            generation !== getAdminAgendaCacheGeneration()
          ) {

            preserveDataRef.current = true;

            reloadRequested = true;

            return;
          }

          const stored = setAdminAgendaCache(
            uid,
            currentDateISO,
            response,
            generation
          );

          if (!stored) {
            throw new Error(
              'No se ha podido validar el periodo de agenda.'
            );
          }

          setData({
            uid,
            loadedDateISO: currentDateISO,

            ...range,

            days:
              response.availability.days,

            appointments:
              response.appointments.appointments,
          });

        } catch (loadError) {

          if (
            !canApplyResult(
              currentRequestId,
              uid
            )
          ) {
            return;
          }

          const code =
            (loadError as { code?: string } | null)?.code;

          if (
            code === 'functions/permission-denied' ||
            code === 'functions/unauthenticated'
          ) {

            reloadRequested = false;

            clearAdminAgendaCache();
            clearAdminHomeCache();

            setData(null);
            setSelectedAppointment(null);
            setEditingAppointment(null);
            setNewAppointment(null);

          } else if (
            generation !== getAdminAgendaCacheGeneration() ||
            currentDateISO !== getCenterTodayISO()
          ) {

            // La respuesta pertenece a una revision
            // anterior. No mostrar un error de conexion.

            preserveDataRef.current = true;

            reloadRequested = true;

            return;
          }

          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se ha podido cargar la agenda.'
          );

        } finally {

          if (currentRequestId === requestId) {

            pending = false;

            if (
              canApplyResult(
                currentRequestId,
                uid
              )
            ) {
              if (reloadRequested) {

                reloadRequested = false;

                preserveDataRef.current = true;

                void load(true);

              } else {

                setLoading(false);
                setRefreshing(false);
                setRevalidating(false);
              }
            }
          }
        }
      };

      // Suscripcion interna al listener global.
      const unsubscribeAvailability =
        subscribeAvailabilityChanges((change) => {

          if (
            !active ||
            change.uid !== auth.currentUser?.uid ||
            AppState.currentState !== 'active'
          ) {
            return;
          }

          preserveDataRef.current = true;

          setRevalidating(true);

          if (pending) {

            reloadRequested = true;

            return;
          }

          void load(true);
        });

      setClock(readCenterClock());

      const unsubscribeClock =
        subscribeCenterClock((change) => {

          if (
            !active ||
            !auth.currentUser?.uid ||
            AppState.currentState !== 'active'
          ) {
            return;
          }

          setClock(change.current);

          if (!change.dayChanged) {
            return;
          }

          clearAdminAgendaCache();

          setTodayISO(change.current.dateISO);

          setSelectedDateISO((previous) =>
            previous === change.previous.dateISO
              ? change.current.dateISO
              : previous
          );

          forceRefreshRef.current = true;

          setRefreshVersion(
            (previous) => previous + 1
          );
        });

      const unsubscribeAuth =
        onAuthStateChanged(auth, (user) => {

          if (!active) {
            return;
          }

          const nextUid =
            user?.uid ?? null;

          if (nextUid === lastUidRef.current) {
            return;
          }

          lastUidRef.current = nextUid;

          requestId += 1;
          pending = false;
          reloadRequested = false;

          clearAdminAgendaCache();
          clearAdminHomeCache();

          preserveDataRef.current = false;

          setData(null);
          setError(null);
          setLoading(true);
          setRefreshing(false);
          setRevalidating(false);

          setSelectedAppointment(null);
          setEditingAppointment(null);
          setNewAppointment(null);
          setPendingHomeAction(null);

          if (nextUid) {
            void load(true);
          }
        });

      if (AppState.currentState === 'active') {

        const force =
          forceRefreshRef.current;

        forceRefreshRef.current = false;

        void load(force);
      }

      const subscription =
        AppState.addEventListener(
          'change',
          (state) => {

            if (state === 'active') {

              setClock(readCenterClock());

              preserveDataRef.current = true;

              void load(true);

              return;
            }

            requestId += 1;
            pending = false;
            reloadRequested = false;

            preserveDataRef.current = true;

            setRefreshing(false);
            setRevalidating(false);
          }
        );

      return () => {

        active = false;
        requestId += 1;

        subscription.remove();
        unsubscribeAuth();
        unsubscribeAvailability();
        unsubscribeClock();

        reloadRequested = false;

        setSelectedAppointment(null);
        setEditingAppointment(null);
      };

    }, [
      range,
      refreshVersion,
    ])
  );

  // ==================================================
  // DATOS DEL PERIODO ACTUAL
  // ==================================================

  const currentData = useMemo<AgendaData | null>(() => {

    if (
      !data ||
      data.uid !== auth.currentUser?.uid ||
      data.loadedDateISO !== clock.dateISO ||
      data.fromDateISO !== range.fromDateISO ||
      data.toDateISO !== range.toDateISO
    ) {
      return null;
    }

    return {
      ...data,

      days: data.days.map((day) => ({
        ...day,

        slots: day.slots.map((slot) => {

          if (
            slot.status === 'available' &&
            hasCenterSlotPassed(
              day.dateISO,
              slot.startTime,
              clock
            )
          ) {
            return {
              ...slot,
              status: 'past' as const,
            };
          }

          return slot;
        }),
      })),
    };

  }, [
    data,
    clock,
    range.fromDateISO,
    range.toDateISO,
  ]);

  const selectedDay = useMemo(
    () =>
      currentData?.days.find(
        (day) =>
          day.dateISO === selectedDateISO
      ) ?? null,

    [currentData, selectedDateISO]
  );

  const timeline = useMemo(
    () =>
      selectedDay && currentData
        ? buildAgendaDayTimeline(
            selectedDay,
            currentData.appointments
          )
        : [],

    [selectedDay, currentData]
  );

  // ==================================================
  // RESOLVER ACCION DE INICIO
  // ==================================================

  useEffect(() => {

    if (!isFocused) {
      setPendingHomeAction(null);
      return;
    }

    if (
      !pendingHomeAction ||
      loading ||
      refreshing ||
      revalidating ||
      AppState.currentState !== 'active'
    ) {
      return;
    }

    if (error) {
      setPendingHomeAction(null);
      return;
    }

    if (
      !currentData ||
      viewMode !== 'day' ||
      selectedDateISO !== pendingHomeAction.dateISO
    ) {
      return;
    }

    const action = pendingHomeAction;

    // Ejecutar una sola vez.
    setPendingHomeAction(null);

    if (action.type === 'appointment') {

      const appointment =
        currentData.appointments.find(
          (item): item is FullCenterAppointment =>
            item.visibility === 'full' &&
            item.id === action.appointmentId &&
            item.dateISO === action.dateISO &&
            item.deleted === false
        );

      if (!appointment) {
        Alert.alert(
          'Cita no disponible',
          'La cita ya no está disponible en esta fecha.'
        );

        return;
      }

      setSelectedAppointment(appointment);
      return;
    }

    if (action.type === 'create') {

      const day = currentData.days.find(
        (item) => item.dateISO === action.dateISO
      );

      const slot = day?.slots.find(
        (item) => item.status === 'available'
      );

      if (!slot) {

        Alert.alert(
          'Sin horarios disponibles',
          'Selecciona otro día en la agenda para crear una cita.'
        );

        return;
      }

      setNewAppointment({
        dateISO: action.dateISO,
        startTime: slot.startTime,
      });
    }

  }, [
    isFocused,
    pendingHomeAction,
    loading,
    refreshing,
    revalidating,
    error,
    currentData,
    viewMode,
    selectedDateISO,
  ]);

  // ==================================================
  // NAVEGACIÓN DE FECHAS
  // ==================================================

  const changePeriod = (
    direction: -1 | 1
  ) => {

    setError(null);

    setSelectedDateISO((previous) => {

      if (viewMode === 'month') {
        return addMonthsToDateISO(
          previous,
          direction
        );
      }

      return addDaysToDateISO(
        previous,
        viewMode === 'week'
          ? direction * 7
          : direction
      );
    });
  };

  const changeView = (
    nextMode: AgendaViewMode
  ) => {

    if (nextMode === viewMode) {
      return;
    }

    setViewMode(nextMode);
  };

  const selectMonthDate = (
    dateISO: string
  ) => {

    if (
      dateISO.slice(0, 7) !==
      selectedDateISO.slice(0, 7)
    ) {
      setError(null);
    }

    setSelectedDateISO(dateISO);
  };

  const openDayFromCalendar = (
    dateISO: string
  ) => {

    setSelectedDateISO(dateISO);
    setViewMode('day');
  };

  const goToToday = () => {

    const today = getCenterTodayISO();

    setTodayISO(today);
    setSelectedDateISO(today);

    setRefreshVersion(
      (previous) => previous + 1
    );
  };

  const refreshAgenda = () => {

    forceRefreshRef.current = true;

    setRefreshing(true);

    setRefreshVersion(
      (previous) => previous + 1
    );
  };

  // ==================================================
  // ACCIONES DE CITAS
  // ==================================================

  const openNewAppointment = (
    dateISO: string,
    startTime: string
  ) => {

    setNewAppointment({
      dateISO,
      startTime,
    });
  };

  const openAppointment = (
    appointment: FullCenterAppointment
  ) => {

    setSelectedAppointment(appointment);
  };

  // ==================================================
  // REPRESENTAR ELEMENTO DE LA LÍNEA TEMPORAL
  // ==================================================

  const renderTimelineItem = (
    item: AgendaTimelineItem
  ) => {

    switch (item.type) {

      case 'appointment':

        return (
          <AgendaAppointmentCard
            appointment={item.appointment}
            onPress={openAppointment}
          />
        );

      case 'available':

        return (
          <AgendaAvailableSlot
            startTime={item.startTime}
            endTime={item.endTime}
            onPress={() =>
              openNewAppointment(
                selectedDateISO,
                item.startTime
              )
            }
          />
        );

      case 'break':

        return (
          <AgendaBreakBlock
            startTime={item.startTime}
            endTime={item.endTime}
          />
        );

      case 'past':

        return (
          <View style={styles.pastSlot}>

            <Text style={styles.pastSlotText}>
              Horario pasado
            </Text>

          </View>
        );

      case 'occupied':

        return (
          <View style={styles.occupiedSlot}>

            <Ionicons
              name="lock-closed-outline"
              size={16}
              color={colors.textMuted}
            />

            <Text style={styles.pastSlotText}>
              Horario ocupado
            </Text>

          </View>
        );
    }
  };

  // ==================================================
  // VISTA DIARIA
  // ==================================================

  const renderDayView = () => {

    if (!selectedDay) {

      return (
        <View style={styles.emptyState}>

          <Ionicons
            name="calendar-outline"
            size={32}
            color={colors.textMuted}
          />

          <Text style={styles.emptyTitle}>
            Horario no disponible
          </Text>

          <Text style={styles.emptyDescription}>
            No se ha podido recuperar el horario
            del día seleccionado.
          </Text>

        </View>
      );
    }

    return (
      <View style={styles.dayContent}>

        <AgendaDayStatus
          day={selectedDay}
        />

        {timeline.length > 0 ? (

          <View style={styles.timeline}>

            {timeline.map((item) => (

              <View
                key={item.key}
                style={styles.timelineRow}
              >

                <View style={styles.timeColumn}>

                  <Text style={styles.startTime}>
                    {item.startTime}
                  </Text>

                  <Text style={styles.endTime}>
                    {item.endTime}
                  </Text>

                </View>

                <View style={styles.timelineContent}>

                  {renderTimelineItem(item)}

                </View>

              </View>
            ))}

          </View>

        ) : (

          <View style={styles.emptyState}>

            <Ionicons
              name={
                selectedDay.source === 'vacation'
                  ? 'sunny-outline'
                  : 'calendar-outline'
              }
              size={36}
              color={colors.textMuted}
            />

            <Text style={styles.emptyTitle}>
              {selectedDay.closed
                ? 'Sin actividad programada'
                : 'No hay huecos disponibles'}
            </Text>

            <Text style={styles.emptyDescription}>
              {selectedDay.closed
                ? 'No hay citas registradas para este día.'
                : 'No existen tramos reservables en este horario.'}
            </Text>

          </View>
        )}

      </View>
    );
  };

  // ==================================================
  // CONTENIDO PRINCIPAL
  // ==================================================

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top,
        },
      ]}
    >

      <ScrollView
        showsVerticalScrollIndicator={false}

        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom:
              88 + insets.bottom,
          },
        ]}

        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshAgenda}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >

        <View style={styles.header}>

          <Text style={styles.title}>
            Agenda
          </Text>

          <Text style={styles.subtitle}>
            Gestiona las citas del centro
          </Text>

        </View>

        <AgendaViewSelector
          value={viewMode}
          onChange={changeView}
        />

        <AgendaDateNavigation
          title={title}
          subtitle={
            selectedDateISO === todayISO
              ? 'Hoy'
              : undefined
          }
          onPrevious={() => changePeriod(-1)}
          onNext={() => changePeriod(1)}
          onToday={goToToday}
        />

        {revalidating && currentData && !error ? (

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: 8,
              gap: 8,
            }}
          >

            <ActivityIndicator
              size="small"
              color={colors.primary}
            />

            <Text
              style={{
                fontSize: 12,
                color: colors.textMuted,
              }}
            >
              Actualizando agenda...
            </Text>

          </View>

        ) : null}

        {error && currentData ? (

          <View style={styles.errorContainer}>

            <Text style={styles.errorDescription}>
              No se ha podido actualizar la agenda.
              Se muestra la última información disponible.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={refreshAgenda}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>
                Actualizar
              </Text>
            </Pressable>

          </View>

        ) : null}

        <View
          pointerEvents={
            currentData && (revalidating || error)
              ? 'none'
              : 'auto'
          }
        >

        {(loading || (!currentData && !error)) ? (

          <View style={styles.loadingContainer}>

            <ActivityIndicator
              size="large"
              color={colors.primary}
            />

            <Text style={styles.loadingText}>
              Cargando agenda...
            </Text>

          </View>

        ) : error && !currentData ? (

          <View style={styles.errorContainer}>

            <Ionicons
              name="alert-circle-outline"
              size={30}
              color={colors.error}
            />

            <Text style={styles.errorTitle}>
              No se ha podido cargar la agenda
            </Text>

            <Text style={styles.errorDescription}>
              {error}
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={refreshAgenda}
              style={styles.retryButton}
            >

              <Text style={styles.retryText}>
                Reintentar
              </Text>

            </Pressable>

          </View>

        ) : viewMode === 'day' ? (

          renderDayView()

        ) : viewMode === 'week' && currentData ? (

          <AgendaWeekView
            fromDateISO={range.fromDateISO}
            selectedDateISO={selectedDateISO}
            todayISO={todayISO}
            days={currentData.days}
            appointments={currentData.appointments}

            onDayPress={(dateISO) => {
              setSelectedDateISO(dateISO);
              setViewMode('day');
            }}

            onSlotPress={openNewAppointment}

            onAppointmentPress={openAppointment}
          />

        ) : viewMode === 'month' && currentData ? (

          <AgendaMonthView
            selectedDateISO={selectedDateISO}
            todayISO={todayISO}
            days={currentData.days}
            appointments={currentData.appointments}

            onSelectDate={selectMonthDate}
            onOpenDay={openDayFromCalendar}
          />

        ) : (

          <View style={styles.emptyState}>

            <Ionicons
              name="calendar-outline"
              size={36}
              color={colors.primary}
            />

            <Text style={styles.emptyTitle}>
              {viewMode === 'week'
                ? 'Agenda semanal'
                : 'Agenda mensual'}
            </Text>

            <Text style={styles.emptyDescription}>
              Vista pendiente de implementación.
            </Text>

          </View>
        )}

      </View>

      </ScrollView>

      {selectedAppointment && (

        <AppointmentDetailModal
          key={selectedAppointment.id}
          appointment={selectedAppointment}
          onClose={closeAppointmentDetail}
          onChanged={handleAppointmentChanged}
          onClinicalAction={handleClinicalAppointmentAction}

          onEdit={(appointment) => {

            setSelectedAppointment(null);
            setEditingAppointment(appointment);

          }}
        />

      )}

      {editingAppointment && (

        <EditAppointmentModal
          key={editingAppointment.id}
          appointment={editingAppointment}

          onConflict={handleAppointmentChanged}

          onClose={() => {
            setEditingAppointment(null);
          }}

          onUpdated={(result) => {

            handleAppointmentChanged();

            if ('totalUpdated' in result) {

              Alert.alert(
                result.totalUpdated === 1
                  ? 'Cita actualizada'
                  : 'Citas actualizadas',

                result.totalSkipped > 0
                  ? `${result.totalUpdated} citas actualizadas. ` +
                    `${result.totalSkipped} citas conservan sus datos originales.`

                  : result.totalUpdated === 1
                    ? 'La cita se ha actualizado correctamente.'
                    : `Se han actualizado ${result.totalUpdated} citas correctamente.`
              );

              return;
            }

            Alert.alert(
              'Cita actualizada',
              'Los cambios se han guardado correctamente.'
            );

          }}
        />

      )}

      {newAppointment && (

        <CreateAppointmentModal
          initialDateISO={
            newAppointment.dateISO
          }
          initialStartTime={
            newAppointment.startTime
          }

          onClose={() =>
            setNewAppointment(null)
          }

          onCreated={(result) => {

            invalidateAdminAgendaCache();
            clearAdminHomeCache();

            forceRefreshRef.current = true;
            preserveDataRef.current = true;

            setNewAppointment(null);

            setRevalidating(true);
            setError(null);

            setRefreshVersion(
              (previous) => previous + 1
            );

            const successTitle =
              result.totalCreated === 1
                ? 'Cita creada'
                : 'Citas creadas';

            const successMessage =
              result.totalSkipped > 0
                ? `${result.totalCreated} citas guardadas. ` +
                  `${result.totalSkipped} fechas omitidas.`
                : result.totalCreated === 1
                  ? 'La cita se ha guardado correctamente.'
                  : `Se han guardado ${result.totalCreated} citas.`;

            const createdPatient = result.createdPatient;

            // Reserva de un paciente existente.
            if (!createdPatient) {

              Alert.alert(
                successTitle,
                successMessage
              );

              return;
            }

            // Operacion recuperada tras un reintento.
            // El codigo original no se almacena en texto legible.
            const linkingCode = createdPatient.linkingCode;

            if (!linkingCode) {

              Alert.alert(
                'Paciente y reserva creados',
                successMessage +
                  '\n\nLa ficha del paciente se ha creado correctamente.' +
                  '\n\nPuedes generar un nuevo código de vinculación desde el directorio de pacientes.'
              );

              return;
            }

            // Alta rapida confirmada por primera vez.
            Alert.alert(
              'Paciente y reserva creados',

              successMessage +
                '\n\nLa ficha del paciente se ha creado correctamente.' +
                '\n\nCÓDIGO DE VINCULACIÓN:' +
                `\n\n${linkingCode}` +
                '\n\nConserva este código antes de cerrar.',

              [
                {
                  text: 'Cerrar',
                  style: 'cancel',
                },
                {
                  text: 'Compartir código',

                  onPress: () => {

                    void Share.share({
                      message:
                        'Hola, tu centro de fisioterapia ya tiene preparada tu ficha.' +
                        '\n\nCuando esté disponible la vinculación de pacientes en la aplicación, podrás utilizar este código:' +
                        `\n\n${linkingCode}` +
                        '\n\nGuárdalo y no lo compartas con otras personas.',
                    })
                      .then((shareResult) => {

                        if (
                          shareResult.action ===
                          Share.dismissedAction
                        ) {

                          Alert.alert(
                            'Código de vinculación',
                            linkingCode
                          );
                        }
                      })
                      .catch(() => {

                        Alert.alert(
                          'No se ha podido compartir',
                          `Código de vinculación: ${linkingCode}`
                        );
                      });
                  },
                },
              ],
              {
                cancelable: false,
              }
            );
          }}
        />

      )}

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 20,
  },

  header: {
    gap: 6,
    paddingRight: 48,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 30,
    color: colors.text,
  },

  subtitle: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    color: colors.textSecondary,
  },

  dayContent: {
    gap: 18,
  },

  timeline: {
    gap: 10,
  },

  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },

  timeColumn: {
    width: 52,
    paddingTop: 12,
    alignItems: 'flex-start',
    gap: 4,
  },

  startTime: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 13,
    color: colors.text,
  },

  endTime: {
    fontSize: 11,
    color: colors.textMuted,
  },

  timelineContent: {
    flex: 1,
    minWidth: 0,
  },

  pastSlot: {
    minHeight: 54,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    opacity: 0.65,
  },

  occupiedSlot: {
    minHeight: 64,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    gap: 8,
  },

  pastSlotText: {
    fontSize: 12,
    color: colors.textMuted,
  },

  loadingContainer: {
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },

  loadingText: {
    fontSize: 13,
    color: colors.textSecondary,
  },

  emptyState: {
    minHeight: 180,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  emptyTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
    textAlign: 'center',
  },

  emptyDescription: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },

  errorContainer: {
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },

  errorDescription: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },

  retryButton: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 24,
    marginTop: 8,
  },

  retryText: {
    color: colors.onPrimary,
    fontSize: 13,
    fontWeight: '600',
  },

});
