import {
  useAvailabilityAutoRefresh,
} from '../../hooks/useAvailabilityAutoRefresh';

import React, {
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Keyboard,
  TextInput,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';

import { Ionicons } from '@expo/vector-icons';

import type {
  NativeStackNavigationProp,
} from '@react-navigation/native-stack';

import type {
  AdminMoreStackParamList,
} from '../../navigation/AdminMoreNavigator';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { colors } from '../../theme/colors';

import type {
  CenterVacation,
  VacationDateRange,
  CenterVacationCursor,
  GetCenterVacationsInput,
} from '../../types/centerVacations';

import {
  getCenterVacations,
  createCenterVacation,
  deleteCenterVacation,
} from '../../services/centerVacations';

import {
  MAX_VACATION_REASON_LENGTH,
} from '../../types/centerVacations';

import {
  formatVacationRange,
  getVacationDurationDays,
  getVacationDatesInMonth,
  getVacationStatus,
  normalizeVacationRange,
  isDateInVacationRange,
  doVacationRangesOverlap,
} from '../../utils/centerVacationDates';

import {
  getCenterTodayISO,
  getMonthStartISO,
  getMonthEndISO,
  isValidDateISO,
} from '../../utils/centerScheduleDates';

import MonthlyCalendar, {
  type CalendarDayMark,
} from '../../components/admin/schedules/MonthlyCalendar';

import VacationCard from '../../components/admin/schedules/VacationCard';

type ViewMode = 'calendar' | 'list';

type VacationFilter = 'upcoming' | 'history';

type LoadMode = 'initial' | 'refresh' | 'more';

const PAGE_SIZE = 20;
const MONTH_PAGE_SIZE = 31;

export default function CenterVacationsScreen() {
  const navigation = useNavigation<
    NativeStackNavigationProp<AdminMoreStackParamList>
  >();

  const insets = useSafeAreaInsets();

  const [viewMode, setViewMode] =
    useState<ViewMode>('calendar');

  const [filter, setFilter] =
    useState<VacationFilter>('upcoming');

  const [monthISO, setMonthISO] =
    useState(() =>
      getMonthStartISO(getCenterTodayISO())
    );

  const [vacations, setVacations] =
    useState<CenterVacation[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [loadingMore, setLoadingMore] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [paginationError, setPaginationError] =
    useState<string | null>(null);

  const [hasMore, setHasMore] =
    useState(false);

  const [selectionAnchor, setSelectionAnchor] =
    useState<string | null>(null);

  const [selectedRange, setSelectedRange] =
    useState<VacationDateRange | undefined>();

  const [selectionError, setSelectionError] =
    useState<string | null>(null);

  const [reason, setReason] =
    useState('');

  const [saving, setSaving] =
    useState(false);

  const [saveSuccess, setSaveSuccess] =
    useState<string | null>(null);

  const [deletingVacationId, setDeletingVacationId] =
    useState<string | null>(null);

  const [deleteError, setDeleteError] =
    useState<string | null>(null);

  const deletingRef = useRef(false);

  const deleteAlertRef = useRef<object | null>(null);

  const savingRef = useRef(false);

  function isMutationLocked() {
    return (
      savingRef.current ||
      deletingRef.current ||
      deleteAlertRef.current !== null
    );
  }

  const cursorRef =
    useRef<CenterVacationCursor | null>(null);

  const queryBoundsRef =
    useRef<GetCenterVacationsInput | null>(null);

  const loadingRef = useRef(false);

  const focusedRef = useRef(false);

  const requestIdRef = useRef(0);

  const isBusy =
    loading ||
    refreshing ||
    loadingMore ||
    saving ||
    deletingVacationId !== null;

  const canConfirm =
    selectedRange !== undefined &&
    selectionAnchor === null &&
    selectedRange.startDateISO >= getCenterTodayISO() &&
    !isBusy &&
    !error &&
    !paginationError &&
    !selectionError;

  // ==================================================
  // MARCAR VACACIONES EN EL CALENDARIO
  // ==================================================

  const markedDates = useMemo<
    Record<string, CalendarDayMark>
  >(() => {
    const marks: Record<string, CalendarDayMark> = {};

    if (viewMode !== 'calendar') {
      return marks;
    }

    for (const vacation of vacations) {
      const dates = getVacationDatesInMonth(
        vacation,
        monthISO
      );

      for (const dateISO of dates) {
        marks[dateISO] = {
          status: 'vacation',
          label: vacation.reason || undefined,
        };
      }
    }

    return marks;
  }, [vacations, monthISO, viewMode]);

  // ==================================================
  // RECUPERAR VACACIONES DESDE FIREBASE
  // ==================================================

  const loadVacations = useCallback(
    async (mode: LoadMode = 'initial') => {
      if (!focusedRef.current) {
        return;
      }

      if (
        mode !== 'initial' &&
        loadingRef.current
      ) {
        return;
      }

      if (
        mode === 'more' &&
        (
          viewMode !== 'list' ||
          !cursorRef.current ||
          !queryBoundsRef.current
        )
      ) {
        return;
      }

      const requestId = ++requestIdRef.current;

      loadingRef.current = true;

      setLoading(mode === 'initial');
      setRefreshing(mode === 'refresh');
      setLoadingMore(mode === 'more');

      setError(null);
      setPaginationError(null);

      if (mode === 'initial') {
        setVacations([]);
        setHasMore(false);

        cursorRef.current = null;
        queryBoundsRef.current = null;
      }

      try {
        const todayISO = getCenterTodayISO();

        const bounds: GetCenterVacationsInput =
          mode === 'more'
            ? { ...queryBoundsRef.current }
            : viewMode === 'calendar'
              ? {
                  fromDateISO:
                    getMonthStartISO(monthISO),

                  toDateISO:
                    getMonthEndISO(monthISO),
                }
              : filter === 'upcoming'
                ? {
                    fromDateISO: todayISO,
                  }
                : {
                    endBeforeDateISO: todayISO,
                  };

        const cursor = cursorRef.current;

        const result = await getCenterVacations({
          ...bounds,

          ...(mode === 'more' && cursor
            ? {
                cursorStartDateISO:
                  cursor.startDateISO,

                cursorVacationId:
                  cursor.vacationId,
              }
            : {}),

          limit:
            viewMode === 'calendar'
              ? MONTH_PAGE_SIZE
              : PAGE_SIZE,
        });

        if (
          requestId !== requestIdRef.current ||
          !focusedRef.current
        ) {
          return;
        }

        if (
          viewMode === 'calendar' &&
          result.hasMore
        ) {
          throw new Error(
            'La consulta mensual contiene más periodos de los esperados.'
          );
        }

        if (mode === 'more') {
          setVacations((previous) => {
            const merged = new Map(
              previous.map((vacation) => [
                vacation.id,
                vacation,
              ])
            );

            for (const vacation of result.vacations) {
              merged.set(vacation.id, vacation);
            }

            return Array.from(merged.values()).sort(
              (a, b) =>
                a.startDateISO.localeCompare(
                  b.startDateISO
                ) || a.id.localeCompare(b.id)
            );
          });

        } else {
          setVacations(result.vacations);
        }

        queryBoundsRef.current = bounds;

        cursorRef.current = result.nextCursor;

        setHasMore(result.hasMore);

      } catch (loadError) {
        if (
          requestId !== requestIdRef.current ||
          !focusedRef.current
        ) {
          return;
        }

        console.error(
          '[CenterVacationsScreen]',
          loadError
        );

        if (mode === 'initial') {
          setError(
            'No se han podido recuperar las vacaciones del centro.'
          );
        } else {
          setPaginationError(
            mode === 'more'
              ? 'No se han podido cargar más periodos.'
              : 'No se han podido actualizar las vacaciones.'
          );
        }

      } finally {
        if (requestId === requestIdRef.current) {
          loadingRef.current = false;

          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [viewMode, filter, monthISO]
  );

  // ==================================================
  // SINCRONIZACION AUTOMATICA
  // ==================================================

  useAvailabilityAutoRefresh({

    isBusy: () =>
      loadingRef.current ||
      savingRef.current ||
      deletingRef.current,

    onRefresh: async () => {

      if (
        focusedRef.current &&
        navigation.isFocused()
      ) {

        await loadVacations('refresh');
      }
    },
  });

  // ==================================================
  // ACTUALIZAR AL ENTRAR EN LA PANTALLA
  // ==================================================

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;

      void loadVacations();

      return () => {
        focusedRef.current = false;
        loadingRef.current = false;
        deleteAlertRef.current = null;

        requestIdRef.current += 1;
      };
    }, [loadVacations])
  );

  function clearSelection() {
    if (isMutationLocked()) {
      return;
    }

    Keyboard.dismiss();

    setSelectionAnchor(null);
    setSelectedRange(undefined);
    setSelectionError(null);
    setReason('');
    setSaveSuccess(null);
  }

  function resetVacationQuery() {
    setDeleteError(null);

    requestIdRef.current += 1;

    loadingRef.current = false;

    cursorRef.current = null;
    queryBoundsRef.current = null;

    setVacations([]);
    setHasMore(false);
    setError(null);
    setPaginationError(null);

    setLoading(true);
    setRefreshing(false);
    setLoadingMore(false);

  }

  // ==================================================
  // CAMBIAR VISTA, FILTRO Y MES
  // ==================================================

  function handleViewModeChange(nextViewMode: ViewMode) {
    if (
      isMutationLocked() ||
      nextViewMode === viewMode ||
      !navigation.isFocused()
    ) {
      return;
    }

    clearSelection();
    resetVacationQuery();
    setViewMode(nextViewMode);
  }

  function handleFilterChange(nextFilter: VacationFilter) {
    if (
      isMutationLocked() ||
      viewMode !== 'list' ||
      nextFilter === filter ||
      !navigation.isFocused()
    ) {
      return;
    }

    resetVacationQuery();
    setFilter(nextFilter);
  }

  function handleMonthChange(nextMonthISO: string) {
    if (
      isMutationLocked() ||
      viewMode !== 'calendar' ||
      !isValidDateISO(nextMonthISO) ||
      !navigation.isFocused()
    ) {
      return;
    }

    const normalizedMonth =
      getMonthStartISO(nextMonthISO);

    if (normalizedMonth === monthISO) {
      return;
    }

    resetVacationQuery();
    setMonthISO(normalizedMonth);
  }

  function handleCalendarDayPress(dateISO: string) {
    if (
      isMutationLocked() ||
      isBusy ||
      loadingRef.current ||
      error ||
      paginationError ||
      !navigation.isFocused() ||
      !isValidDateISO(dateISO) ||
      dateISO < getCenterTodayISO() ||
      getMonthStartISO(dateISO) !== monthISO
    ) {
      return;
    }

    setSelectionError(null);
    setSaveSuccess(null);

    const todayISO = getCenterTodayISO();

    const existingVacation = vacations.find(
      (vacation) =>
        isDateInVacationRange(
          dateISO,
          vacation
        )
    );

    // No seleccionar días ocupados.

    if (existingVacation) {
      setSelectionError(
        'Este día pertenece a un periodo de vacaciones existente.'
      );

      return;
    }

    // Primera pulsación:
    // comenzar un nuevo periodo.

    if (
      selectionAnchor === null ||
      selectionAnchor < todayISO
    ) {
      setSelectionAnchor(dateISO);

      setSelectedRange({
        startDateISO: dateISO,
        endDateISO: dateISO,
      });

      return;
    }

    // Segunda pulsación:
    // completar el periodo.

    const range = normalizeVacationRange(
      selectionAnchor,
      dateISO
    );

    const hasOverlap = vacations.some(
      (vacation) =>
        doVacationRangesOverlap(
          range,
          vacation
        )
    );

    if (hasOverlap) {
      setSelectionError(
        'El periodo seleccionado coincide con otras vacaciones del centro.'
      );

      return;
    }

    setSelectedRange(range);
    setSelectionAnchor(null);
  }

  async function handleConfirmVacation() {
    if (
      !canConfirm ||
      !selectedRange ||
      isMutationLocked() ||
      loadingRef.current ||
      !navigation.isFocused()
    ) {
      return;
    }

    const range = { ...selectedRange };

    const vacationReason = reason.trim();

    if (
      range.startDateISO < getCenterTodayISO() ||
      range.endDateISO < range.startDateISO
    ) {
      setSelectionError(
        'Selecciona un periodo de vacaciones válido desde hoy.'
      );

      return;
    }

    if (
      vacationReason.length >
      MAX_VACATION_REASON_LENGTH
    ) {
      setSelectionError(
        'El motivo de las vacaciones es demasiado largo.'
      );

      return;
    }

    savingRef.current = true;

    Keyboard.dismiss();

    setSaving(true);
    setSelectionError(null);
    setSaveSuccess(null);

    let creationRequested = false;

    try {
      // Comprobar el rango completo, no solamente
      // las vacaciones del mes visible.

      const result = await getCenterVacations({
        fromDateISO: range.startDateISO,
        toDateISO: range.endDateISO,
        limit: 1,
      });

      if (!navigation.isFocused()) {
        return;
      }

      if (
        result.vacations.length > 0 ||
        result.hasMore
      ) {
        setSelectionError(
          'El periodo seleccionado coincide con otras vacaciones del centro.'
        );

        return;
      }

      // El backend vuelve a comprobar los
      // solapamientos dentro de la transacción.

      creationRequested = true;

      await createCenterVacation({
        startDateISO: range.startDateISO,
        endDateISO: range.endDateISO,
        reason: vacationReason,
      });

      // Limpiar únicamente después de confirmar
      // que Firebase ha guardado correctamente.

      setSelectionAnchor(null);
      setSelectedRange(undefined);
      setReason('');
      setSelectionError(null);

      setSaveSuccess(
        'Las vacaciones se han guardado correctamente.'
      );

      if (navigation.isFocused()) {
        await loadVacations('refresh');
      }

    } catch (saveError) {
      const code =
        typeof saveError === 'object' &&
        saveError !== null &&
        'code' in saveError
          ? String(saveError.code)
          : '';

      if (code === 'functions/already-exists') {
        setSelectionError(
          'El periodo seleccionado coincide con otras vacaciones del centro.'
        );
      } else if (
        code === 'functions/permission-denied'
      ) {
        setSelectionError(
          'No tienes permisos para gestionar las vacaciones.'
        );
      } else if (
        code === 'functions/unauthenticated'
      ) {
        setSelectionError(
          'Tu sesión ha caducado. Vuelve a iniciar sesión.'
        );
      } else if (
        code === 'functions/failed-precondition'
      ) {
        setSelectionError(
          'No se puede guardar este periodo. Revisa las fechas y actualiza las vacaciones.'
        );
      } else {
        setSelectionError(
          creationRequested
            ? 'No se ha podido confirmar el guardado. Actualiza el calendario antes de volver a intentarlo.'
            : 'No se ha podido comprobar el periodo. Revisa tu conexión.'
        );
      }

    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // ==================================================
  // EDITAR VACACIONES EXISTENTES
  // ==================================================

  function handleEditVacation(
    vacation: CenterVacation
  ) {
    if (
      isBusy ||
      isMutationLocked() ||
      loadingRef.current ||
      error ||
      paginationError ||
      !navigation.isFocused()
    ) {
      return;
    }

    const status = getVacationStatus(
      vacation,
      getCenterTodayISO()
    );

    if (status === 'past') {
      return;
    }

    navigation.navigate(
      'CenterVacationForm',
      {
        vacation,
      }
    );
  }

  // ==================================================
  // ELIMINAR VACACIONES EXISTENTES
  // ==================================================

  async function handleDeleteVacation(
    vacation: CenterVacation
  ) {
    if (
      isMutationLocked() ||
      loadingRef.current ||
      !navigation.isFocused() ||
      getVacationStatus(
        vacation,
        getCenterTodayISO()
      ) !== 'upcoming'
    ) {
      return;
    }

    deletingRef.current = true;

    Keyboard.dismiss();

    setDeletingVacationId(vacation.id);
    setDeleteError(null);
    setSaveSuccess(null);

    try {
      await deleteCenterVacation({
        vacationId: vacation.id,
      });

      // Retirar el periodo eliminado del estado local.

      setVacations((previous) =>
        previous.filter(
          (item) => item.id !== vacation.id
        )
      );

    } catch (deleteFailure) {
      const code =
        typeof deleteFailure === 'object' &&
        deleteFailure !== null &&
        'code' in deleteFailure
          ? String(deleteFailure.code)
          : '';

      if (code === 'functions/not-found') {
        setVacations((previous) =>
          previous.filter(
            (item) => item.id !== vacation.id
          )
        );

      } else if (
        code === 'functions/permission-denied'
      ) {
        setDeleteError(
          'No tienes permisos para eliminar vacaciones.'
        );

      } else if (
        code === 'functions/unauthenticated'
      ) {
        setDeleteError(
          'Tu sesión ha caducado. Vuelve a iniciar sesión.'
        );

      } else if (
        code === 'functions/failed-precondition'
      ) {
        setDeleteError(
          'No se pueden eliminar estas vacaciones. Comprueba su estado actual.'
        );

      } else {
        setDeleteError(
          'No se ha podido confirmar la eliminación. Revisa el listado actualizado antes de volver a intentarlo.'
        );
      }

    } finally {
      try {
        if (navigation.isFocused()) {
          await loadVacations('initial');
        }
      } finally {
        deletingRef.current = false;
        setDeletingVacationId(null);
      }
    }
  }

  function confirmDeleteVacation(
    vacation: CenterVacation
  ) {
    if (
      isBusy ||
      isMutationLocked() ||
      loadingRef.current ||
      error ||
      paginationError ||
      !navigation.isFocused() ||
      getVacationStatus(
        vacation,
        getCenterTodayISO()
      ) !== 'upcoming'
    ) {
      return;
    }

    const alertToken = {};

    deleteAlertRef.current = alertToken;

    function releaseAlert() {
      if (deleteAlertRef.current === alertToken) {
        deleteAlertRef.current = null;
      }
    }

    Keyboard.dismiss();

    Alert.alert(
      'Eliminar vacaciones',
      `${formatVacationRange(vacation)}.\n\n¿Quieres eliminar este periodo de vacaciones? Esta acción no se puede deshacer. Las citas existentes no se modificarán.`,
      [
        {
          text: 'Cancelar',
          style: 'cancel',
          onPress: releaseAlert,
        },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            if (
              deleteAlertRef.current !== alertToken
            ) {
              return;
            }

            releaseAlert();

            if (navigation.isFocused()) {
              void handleDeleteVacation(vacation);
            }
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: releaseAlert,
      }
    );
  }

  function handleRefresh() {
    if (
      isMutationLocked() ||
      loadingRef.current ||
      !navigation.isFocused()
    ) {
      return;
    }

    void loadVacations(
      error ? 'initial' : 'refresh'
    );
  }

  function handleLoadMore() {
    if (
      isMutationLocked() ||
      viewMode !== 'list' ||
      !hasMore ||
      loadingRef.current ||
      !navigation.isFocused()
    ) {
      return;
    }

    void loadVacations('more');
  }

  return (
    <View style={styles.container}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 110,
          paddingHorizontal: 20,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            enabled={!isBusy}
          />
        }
      >
        {/* CABECERA */}

        <View style={styles.header}>
          <Pressable
            style={styles.backButton}
            onPress={() => {
              if (!isMutationLocked()) {
                navigation.goBack();
              }
            }}
            disabled={saving || deletingVacationId !== null}
            accessibilityRole="button"
            accessibilityLabel="Volver"
          >
            <Ionicons
              name="arrow-back"
              size={24}
              color={colors.text}
            />
          </Pressable>

          <Text style={styles.title}>
            Vacaciones
          </Text>
        </View>

        <Text style={styles.subtitle}>
          Gestiona los periodos de vacaciones del centro.
        </Text>

        {/* INFORMACIÓN */}

        <View style={styles.infoCard}>
          <View style={styles.infoIcon}>
            <Ionicons
              name="sunny-outline"
              size={26}
              color={colors.secondary}
            />
          </View>

          <View style={styles.infoContent}>
            <Text style={styles.infoTitle}>
              Vacaciones del centro
            </Text>

            <Text style={styles.infoDescription}>
              Configura los periodos completos de cierre
              por vacaciones, desde un único día hasta
              varias semanas o meses.
            </Text>
          </View>
        </View>

        {/* SELECTOR DE VISTA */}

        <View style={styles.filterContainer}>
          <Pressable
            style={[
              styles.filterButton,
              viewMode === 'calendar' &&
                styles.filterButtonActive,
            ]}
            onPress={() =>
              handleViewModeChange('calendar')
            }
            accessibilityRole="button"
            accessibilityState={{
              selected: viewMode === 'calendar',
            }}
          >
            <Ionicons
              name="calendar-outline"
              size={19}
              color={
                viewMode === 'calendar'
                  ? colors.white
                  : colors.textSecondary
              }
            />

            <Text style={[
              styles.filterText,
              viewMode === 'calendar' &&
                styles.filterTextActive,
            ]}>
              Calendario
            </Text>
          </Pressable>

          <Pressable
            style={[
              styles.filterButton,
              viewMode === 'list' &&
                styles.filterButtonActive,
            ]}
            onPress={() =>
              handleViewModeChange('list')
            }
            accessibilityRole="button"
            accessibilityState={{
              selected: viewMode === 'list',
            }}
          >
            <Ionicons
              name="list-outline"
              size={20}
              color={
                viewMode === 'list'
                  ? colors.white
                  : colors.textSecondary
              }
            />

            <Text style={[
              styles.filterText,
              viewMode === 'list' &&
                styles.filterTextActive,
            ]}>
              Listado
            </Text>
          </Pressable>
        </View>

        {/* CALENDARIO */}

        {viewMode === 'calendar' && (
          <View style={styles.calendarContainer}>
            <MonthlyCalendar
              monthISO={monthISO}
              todayISO={getCenterTodayISO()}
              minimumDateISO={getCenterTodayISO()}
              markedDates={markedDates}
              selectedRange={selectedRange}
              disabled={saving || deletingVacationId !== null}
              onMonthChange={handleMonthChange}
              onDayPress={handleCalendarDayPress}
              daysDisabled={
                isBusy ||
                !!error ||
                !!paginationError
              }
            />

            <View style={styles.calendarLegend}>
              <View style={styles.legendDot} />

              <Text style={styles.legendText}>
                Vacaciones del centro
              </Text>
            </View>
          </View>
        )}

        {/* SELECCIÓN DE VACACIONES */}

        {viewMode === 'calendar' && (
          <View style={styles.selectionCard}>

            <View style={styles.selectionHeader}>
              <Ionicons
                name="calendar-outline"
                size={23}
                color={colors.primary}
              />

              <Text style={styles.selectionTitle}>
                Seleccionar vacaciones
              </Text>
            </View>

            <Text style={styles.selectionDescription}>
              {selectionAnchor !== null
                ? 'Selecciona el último día de vacaciones.'
                : selectedRange
                  ? 'Periodo seleccionado. Pulsa otro día para comenzar una nueva selección.'
                  : 'Pulsa sobre un día libre para seleccionar la fecha inicial.'}
            </Text>

            {selectedRange && (
              <View style={styles.selectionSummary}>
                <Text style={styles.selectionRange}>
                  {formatVacationRange(selectedRange)}
                </Text>

                <Text style={styles.selectionDuration}>
                  {getVacationDurationDays(selectedRange)}
                  {' '}
                  {getVacationDurationDays(selectedRange) === 1
                    ? 'día'
                    : 'días'}
                </Text>
              </View>
            )}

            {selectedRange && (
              <View style={styles.reasonContainer}>
                <Text style={styles.reasonLabel}>
                  MOTIVO (OPCIONAL)
                </Text>

                <TextInput
                  style={styles.reasonInput}
                  value={reason}
                  onChangeText={(value) => {
                    if (!isMutationLocked()) {
                      setReason(value);
                    }
                  }}
                  editable={!saving && deletingVacationId === null}
                  placeholder="Ej. Vacaciones de verano"
                  placeholderTextColor={colors.textMuted}
                  maxLength={MAX_VACATION_REASON_LENGTH}
                  multiline
                  textAlignVertical="top"
                  accessibilityLabel="Motivo de las vacaciones"
                />

                <Text style={styles.characterCount}>
                  {reason.length}/{MAX_VACATION_REASON_LENGTH}
                </Text>
              </View>
            )}

            {selectedRange && (
              <Pressable
                style={[
                  styles.confirmButton,
                  !canConfirm &&
                    styles.confirmButtonDisabled,
                ]}
                disabled={!canConfirm}
                onPress={() =>
                  void handleConfirmVacation()
                }
                accessibilityRole="button"
                accessibilityState={{
                  disabled: !canConfirm,
                  busy: saving,
                }}
              >
                {saving ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.white}
                  />
                ) : (
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={23}
                    color={colors.white}
                  />
                )}

                <Text style={styles.confirmButtonText}>
                  {saving
                    ? 'Guardando vacaciones...'
                    : 'Confirmar vacaciones'}
                </Text>
              </Pressable>
            )}

            {!!saveSuccess && (
              <View
                style={styles.successCard}
                accessibilityLiveRegion="polite"
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={24}
                  color={colors.secondary}
                />

                <Text style={styles.successText}>
                  {saveSuccess}
                </Text>
              </View>
            )}

            {!!selectionError && (
              <View
                style={styles.selectionErrorCard}
                accessibilityLiveRegion="polite"
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={21}
                  color={colors.error}
                />

                <Text style={styles.selectionErrorText}>
                  {selectionError}
                </Text>
              </View>
            )}

            {(selectedRange || selectionError) && (
              <Pressable
                style={[
                  styles.clearSelectionButton,
                  saving && { opacity: 0.45 },
                ]}
                disabled={saving || deletingVacationId !== null}
                onPress={clearSelection}
                accessibilityRole="button"
              >
                <Ionicons
                  name="close-circle-outline"
                  size={20}
                  color={colors.primary}
                />

                <Text style={styles.clearSelectionText}>
                  Limpiar selección
                </Text>
              </Pressable>
            )}

          </View>
        )}

        {/* FILTROS DEL LISTADO */}

        {viewMode === 'list' && (
          <View style={styles.filterContainer}>
            <Pressable
              style={[
                styles.filterButton,
                filter === 'upcoming' &&
                  styles.filterButtonActive,
              ]}
              onPress={() =>
                handleFilterChange('upcoming')
              }
              accessibilityRole="button"
              accessibilityState={{
                selected: filter === 'upcoming',
              }}
            >
              <Text style={[
                styles.filterText,
                filter === 'upcoming' &&
                  styles.filterTextActive,
              ]}>
                Próximas
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.filterButton,
                filter === 'history' &&
                  styles.filterButtonActive,
              ]}
              onPress={() =>
                handleFilterChange('history')
              }
              accessibilityRole="button"
              accessibilityState={{
                selected: filter === 'history',
              }}
            >
              <Text style={[
                styles.filterText,
                filter === 'history' &&
                  styles.filterTextActive,
              ]}>
                Histórico
              </Text>
            </Pressable>
          </View>
        )}

        {/* ESTADO DE CARGA */}

        {loading && !refreshing && (
          <View style={styles.stateCard}>
            <ActivityIndicator
              size="small"
              color={colors.primary}
            />

            <Text style={styles.stateText}>
              Cargando vacaciones...
            </Text>
          </View>
        )}

        {/* ERROR */}

        {!loading && error && (
          <View style={styles.stateCard}>
            <Ionicons
              name="alert-circle-outline"
              size={30}
              color={colors.error}
            />

            <Text style={styles.errorText}>
              {error}
            </Text>

            <Pressable
              style={styles.retryButton}
              onPress={() =>
                void loadVacations()
              }
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>
                Volver a intentar
              </Text>
            </Pressable>
          </View>
        )}

        {/* ERROR DE ELIMINACIÓN */}

        {!!deleteError && (
          <View
            style={[
              styles.selectionErrorCard,
              { marginTop: 16 },
            ]}
            accessibilityLiveRegion="polite"
          >
            <Ionicons
              name="alert-circle-outline"
              size={21}
              color={colors.error}
            />

            <Text style={styles.selectionErrorText}>
              {deleteError}
            </Text>
          </View>
        )}

        {/* VACACIONES */}

        {!loading && !error && (
          <View style={styles.results}>
            <Text style={styles.sectionTitle}>
              {viewMode === 'calendar'
                ? 'VACACIONES DEL MES'
                : filter === 'upcoming'
                  ? 'VACACIONES ACTUALES Y FUTURAS'
                  : 'HISTÓRICO DE VACACIONES'}
            </Text>

            {vacations.length === 0 ? (
              <View style={styles.stateCard}>
                <Ionicons
                  name="calendar-outline"
                  size={34}
                  color={colors.textMuted}
                />

                <Text style={styles.emptyTitle}>
                  {viewMode === 'calendar'
                    ? 'Sin vacaciones este mes'
                    : filter === 'upcoming'
                      ? 'No hay vacaciones programadas'
                      : 'No hay vacaciones anteriores'}
                </Text>

                <Text style={styles.stateText}>
                  Los periodos de vacaciones del centro
                  aparecerán aquí.
                </Text>
              </View>
            ) : (
              vacations.map((vacation) => (
                <VacationCard
                  key={vacation.id}
                  vacation={vacation}
                  onEdit={() =>
                    handleEditVacation(vacation)
                  }
                  onDelete={() =>
                    confirmDeleteVacation(vacation)
                  }
                  deleting={
                    deletingVacationId === vacation.id
                  }
                  disabled={
                    isBusy ||
                    !!error ||
                    !!paginationError
                  }
                />
              ))
            )}

            {!!paginationError && (
              <Text style={styles.errorText}>
                {paginationError}
              </Text>
            )}

            {viewMode === 'list' && hasMore && (
              <Pressable
                style={[
                  styles.loadMoreButton,
                  isBusy && { opacity: 0.45 },
                ]}
                disabled={isBusy}
                onPress={handleLoadMore}
                accessibilityRole="button"
                accessibilityState={{
                  disabled: isBusy,
                  busy: loadingMore,
                }}
              >
                {loadingMore && (
                  <ActivityIndicator
                    size="small"
                    color={colors.primary}
                  />
                )}

                <Text style={styles.loadMoreText}>
                  {loadingMore
                    ? 'Cargando vacaciones...'
                    : 'Cargar más vacaciones'}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 28,
    color: colors.text,
    flex: 1,
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 12,
    lineHeight: 21,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.secondaryContainer,
    borderRadius: 18,
    padding: 16,
    marginTop: 24,
    gap: 12,
  },
  infoIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  infoContent: {
    flex: 1,
  },
  infoTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.secondary,
  },
  infoDescription: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: colors.secondary,
    marginTop: 6,
  },
  filterContainer: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    padding: 5,
    gap: 5,
    marginTop: 22,
  },
  filterButton: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 8,
    gap: 7,
  },
  filterButtonActive: {
    backgroundColor: colors.primary,
  },
  filterText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.textSecondary,
  },
  filterTextActive: {
    color: colors.white,
  },
  calendarContainer: {
    marginTop: 18,
  },
  calendarLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 16,
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 4,
    backgroundColor: colors.secondaryContainer,
    borderWidth: 1,
    borderColor: colors.secondary,
  },
  legendText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
  },
  selectionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 18,
    padding: 16,
    marginTop: 18,
    gap: 12,
  },
  selectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectionTitle: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },
  selectionDescription: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  selectionSummary: {
    backgroundColor: colors.primaryContainer,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  selectionRange: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
  },
  selectionDuration: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.secondary,
  },
  reasonContainer: {
    gap: 8,
    marginTop: 4,
  },
  reasonLabel: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  reasonInput: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    padding: 14,
    minHeight: 85,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.text,
  },
  characterCount: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'right',
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 14,
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  confirmButtonDisabled: {
    opacity: 0.45,
  },
  confirmButtonText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.white,
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.secondaryContainer,
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  successText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    lineHeight: 20,
    color: colors.secondary,
  },
  selectionErrorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.errorContainer,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  selectionErrorText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: colors.error,
  },
  clearSelectionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    gap: 8,
  },
  clearSelectionText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.primary,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.secondaryContainer,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 10,
  },
  statusText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 11,
    color: colors.secondary,
  },
  loadMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 14,
    minHeight: 52,
    paddingHorizontal: 16,
    marginTop: 16,
  },
  loadMoreText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.primary,
  },
  results: {
    marginTop: 28,
  },
  sectionTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 11,
    letterSpacing: 1,
    color: colors.textMuted,
    marginBottom: 12,
  },
  stateCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  stateText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptyTitle: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 15,
    color: colors.text,
    textAlign: 'center',
  },
  errorText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.error,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  retryText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.onPrimary,
  },
  vacationCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 12,
  },
  vacationTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },
  duration: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.secondary,
    marginTop: 8,
  },
  reason: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 8,
    lineHeight: 20,
  },
});
