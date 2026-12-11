import {
  subscribeCenterClock,
} from '../../../services/centerClock';

import {
  isAppointmentSlotExpired,
  filterCurrentAppointmentSlots,
} from '../../../utils/appointmentSlotClock';

import {
  subscribeAvailabilityChanges,
} from '../../../services/availabilitySynchronization';

import {
  auth as synchronizationAuth,
} from '../../../lib/firebase';

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../../theme/colors';

import AppointmentDatePicker from './AppointmentDatePicker';

import {
  searchCenterClients,
  type CenterClient,
} from '../../../services/clients';

import {
  getCenterServices,
  type CenterService,
} from '../../../services/centerServices';

import {
  getCenterAvailability,
  updateCenterAppointment,
  previewCenterAppointmentSeries,
  updateCenterAppointmentSeries,
} from '../../../services/centerAppointments';

import {
  MAX_APPOINTMENT_NOTES_LENGTH,
  APPOINTMENT_PREVIEW_STATUS_LABELS,
} from '../../../types/centerAppointments';

import type {
  FullCenterAppointment,
  AvailabilitySlot,
  UpdateCenterAppointmentResponse,
  PreviewCenterAppointmentSeriesInput,
  PreviewCenterAppointmentSeriesResponse,
  UpdateCenterAppointmentSeriesInput,
  UpdateCenterAppointmentSeriesResponse,
} from '../../../types/centerAppointments';

import {
  getCenterTodayISO,
  addDaysToDateISO,
  formatCenterDate,
} from '../../../utils/centerScheduleDates';

type Props = {
  appointment: FullCenterAppointment;
  onClose: () => void;
  onConflict: () => void;
  onUpdated: (
    result:
      | UpdateCenterAppointmentResponse
      | UpdateCenterAppointmentSeriesResponse
  ) => void;
};

type SelectorMode = 'patient' | 'service' | null;

type EditScope = 'single' | 'following' | 'all';

type ConfirmedSeriesPreview = {
  input: PreviewCenterAppointmentSeriesInput;
  response: PreviewCenterAppointmentSeriesResponse;
};

function createSeriesRequestId(): string {
  return (
    'series-update-' +
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2) +
    '-' +
    Math.random().toString(36).slice(2)
  );
}

function formatPrice(
  priceCents: number
): string {
  return new Intl.NumberFormat(
    'es-ES',
    {
      style: 'currency',
      currency: 'EUR',
    }
  ).format(priceCents / 100);
}

function normalizeSearch(
  value: string
): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}



export default function EditAppointmentModal({
  appointment,
  onClose,
  onConflict,
  onUpdated,
}: Props) {

  const insets = useSafeAreaInsets();

  const [clockNow, setClockNow] =
    useState(() => new Date());

  const todayISO = getCenterTodayISO(clockNow);

  const maximumDateISO =
    addDaysToDateISO(todayISO, 365);

  const mountedRef = useRef(true);
  const operationRef = useRef(false);

  const availabilityRefreshPendingRef =
    useRef(false);

  const availabilityGenerationRef = useRef(0);
  const availabilityLoadingRef = useRef(true);

  const pendingSeriesRequestRef =
    useRef<UpdateCenterAppointmentSeriesInput | null>(null);

  const [scope, setScope] =
    useState<EditScope>('single');

  const [seriesPreview, setSeriesPreview] =
    useState<ConfirmedSeriesPreview | null>(null);

  const [uncertainSeriesSave, setUncertainSeriesSave] =
    useState(false);

  const canEditSeries =
    appointment.recurrenceId !== null &&
    appointment.clinicalEpisodeId === null &&
    appointment.clinicalSessionId === null;

  const editingSeries = scope !== 'single';

  const patientLocked =
    appointment.clinicalEpisodeId !== null ||
    appointment.clinicalSessionId !== null ||
    appointment.recurrenceId !== null;

  const editable =
    !appointment.deleted &&
    (
      appointment.status === 'pending' ||
      appointment.status === 'confirmed'
    );

  const [clients, setClients] =
    useState<CenterClient[]>([]);

  const [selectedPatient, setSelectedPatient] =
    useState<CenterClient | null>(null);

  const [patientSearchLoading, setPatientSearchLoading] =
    useState(false);

  const [patientSearchError, setPatientSearchError] =
    useState<string | null>(null);

  const [patientSearchCursor, setPatientSearchCursor] =
    useState<string | null>(null);

  const [patientSearchHasMore, setPatientSearchHasMore] =
    useState(false);

  const [patientSearchCompleted, setPatientSearchCompleted] =
    useState(false);

  const [patientSearchVersion, setPatientSearchVersion] =
    useState(0);

  const patientSearchRequestRef = useRef(0);

  const patientSearchBusyRef = useRef(false);

  const [services, setServices] =
    useState<CenterService[]>([]);

  const [clientId, setClientId] =
    useState(appointment.clientId);

  const [serviceId, setServiceId] =
    useState(appointment.serviceId);

  const [dateISO, setDateISO] =
    useState(appointment.dateISO);

  const [startTime, setStartTime] =
    useState(appointment.startTime);

  const [notes, setNotes] =
    useState(appointment.notes);

  const [slots, setSlots] =
    useState<AvailabilitySlot[]>([]);

  const [slotsDateISO, setSlotsDateISO] =
    useState('');

  const [selector, setSelector] =
    useState<SelectorMode>(null);

  const [search, setSearch] =
    useState('');

  const [loading, setLoading] =
    useState(true);

  const [loadingSlots, setLoadingSlots] =
    useState(true);

  const [busy, setBusy] =
    useState(false);

  const [hasVersionConflict, setHasVersionConflict] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [loadError, setLoadError] =
    useState<string | null>(null);

  const [slotError, setSlotError] =
    useState<string | null>(null);

  const [loadVersion, setLoadVersion] =
    useState(0);

  const [slotVersion, setSlotVersion] =
    useState(0);

  // ==================================================
  // SINCRONIZACION DE DISPONIBILIDAD
  // ==================================================

  useEffect(() => {

    const unsubscribe =
      subscribeAvailabilityChanges((change) => {

        if (
          !mountedRef.current ||
          change.uid !==
            synchronizationAuth.currentUser?.uid
        ) {
          return;
        }

        availabilityGenerationRef.current += 1;

        availabilityLoadingRef.current = true;

        availabilityRefreshPendingRef.current = true;

        // No modificar una operacion en curso.
        // Tampoco perder una peticion cuyo resultado
        // pueda haber quedado pendiente de confirmar.

        if (
          operationRef.current ||
          uncertainSeriesSave ||
          pendingSeriesRequestRef.current !== null
        ) {
          return;
        }

        availabilityRefreshPendingRef.current = false;

        if (seriesPreview) {

          setSeriesPreview(null);

          setError(
            'La disponibilidad ha cambiado. Comprueba de nuevo los horarios antes de confirmar.'
          );
        }

        setLoadingSlots(true);

        setSlotVersion(
          previous => previous + 1
        );
      });

    return unsubscribe;

  }, [
    seriesPreview,
    uncertainSeriesSave,
  ]);

  // Procesar cambios recibidos mientras habia
  // una operacion en curso.

  useEffect(() => {

    if (
      !availabilityRefreshPendingRef.current ||
      operationRef.current ||
      busy ||
      uncertainSeriesSave ||
      pendingSeriesRequestRef.current !== null
    ) {
      return;
    }

    availabilityRefreshPendingRef.current = false;

    if (seriesPreview) {

      setSeriesPreview(null);

      setError(
        'La disponibilidad ha cambiado. Comprueba de nuevo los horarios antes de confirmar.'
      );
    }

    setLoadingSlots(true);

    setSlotVersion(
      previous => previous + 1
    );

  }, [
    busy,
    seriesPreview,
    uncertainSeriesSave,
  ]);

  // ==================================================
  // CICLO DE VIDA
  // ==================================================

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ==================================================
  // PACIENTES Y SERVICIOS
  // ==================================================

  useEffect(() => {

    let active = true;

    setLoading(true);
    setLoadError(null);

    getCenterServices()
      .then((serviceList) => {

        if (!active) return;

        setServices(
          serviceList.filter(
            (service) =>
              service.active === true &&
              service.durationMinutes === 60 &&
              service.priceCents !== null &&
              Number.isSafeInteger(service.priceCents) &&
              service.priceCents >= 0 &&
              service.priceCents <= 1000000
          )
        );
      })
      .catch((failure) => {
        if (active) {
          setLoadError(
            failure instanceof Error
              ? failure.message
              : 'No se han podido cargar los datos.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };

  }, [loadVersion]);

  // ==================================================
  // BUSQUEDA REMOTA DE PACIENTES
  // ==================================================

  useEffect(() => {

    const requestId = ++patientSearchRequestRef.current;

    let active = true;

    patientSearchBusyRef.current = false;

    setClients([]);
    setPatientSearchCursor(null);
    setPatientSearchHasMore(false);
    setPatientSearchError(null);
    setPatientSearchCompleted(false);
    setPatientSearchLoading(false);

    const query = search.trim();

    if (
      selector !== 'patient' ||
      patientLocked ||
      editingSeries ||
      !editable ||
      Array.from(query).length < 2
    ) {
      return;
    }

    setPatientSearchLoading(true);

    const timer = setTimeout(async () => {

      patientSearchBusyRef.current = true;

      try {

        const result = await searchCenterClients({
          query,
          pageSize: 20,
        });

        if (
          !active ||
          !mountedRef.current ||
          patientSearchRequestRef.current !== requestId
        ) {
          return;
        }

        setClients(
          result.clients.filter(
            (client) => client.deleted === false
          )
        );

        setPatientSearchCursor(
          result.pagination.nextCursor
        );

        setPatientSearchHasMore(
          result.pagination.hasMore
        );

        setPatientSearchCompleted(true);

      } catch (searchError) {

        if (
          active &&
          mountedRef.current &&
          patientSearchRequestRef.current === requestId
        ) {
          setPatientSearchError(
            (searchError instanceof Error ? searchError.message : 'No se ha podido buscar pacientes.')
          );
        }

      } finally {

        if (
          active &&
          mountedRef.current &&
          patientSearchRequestRef.current === requestId
        ) {
          patientSearchBusyRef.current = false;
          setPatientSearchLoading(false);
        }

      }

    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
      patientSearchRequestRef.current += 1;
      patientSearchBusyRef.current = false;
    };

  }, [selector, search, patientSearchVersion, patientLocked, editingSeries, editable]);

  async function loadMorePatients() {

    if (
      selector !== 'patient' ||
      patientLocked ||
      editingSeries ||
      !editable ||
      patientSearchBusyRef.current ||
      patientSearchLoading ||
      !patientSearchHasMore ||
      !patientSearchCursor
    ) {
      return;
    }

    const requestId = patientSearchRequestRef.current;

    patientSearchBusyRef.current = true;

    setPatientSearchLoading(true);
    setPatientSearchError(null);

    try {

      const result = await searchCenterClients({
        query: search.trim(),
        pageSize: 20,
        cursor: patientSearchCursor,
      });

      if (
        !mountedRef.current ||
        patientSearchRequestRef.current !== requestId
      ) {
        return;
      }

      setClients((previous) => {

        const patients = new Map(
          previous.map((client) => [client.id, client])
        );

        for (const client of result.clients) {
          if (client.deleted === false) {
            patients.set(client.id, client);
          }
        }

        return Array.from(patients.values());
      });

      setPatientSearchCursor(
        result.pagination.nextCursor
      );

      setPatientSearchHasMore(
        result.pagination.hasMore
      );

    } catch (searchError) {

      if (
        mountedRef.current &&
        patientSearchRequestRef.current === requestId
      ) {
        setPatientSearchError(
          (searchError instanceof Error ? searchError.message : 'No se han podido cargar más pacientes.')
        );
      }

    } finally {

      if (
        mountedRef.current &&
        patientSearchRequestRef.current === requestId
      ) {
        patientSearchBusyRef.current = false;
        setPatientSearchLoading(false);
      }

    }
  }

  // ==================================================
  // DISPONIBILIDAD
  // ==================================================

  useEffect(() => {

    let active = true;

    const generation =
      ++availabilityGenerationRef.current;

    availabilityLoadingRef.current = true;

    const isCurrentRequest = () => (
      active &&
      mountedRef.current &&
      generation === availabilityGenerationRef.current
    );

    setLoadingSlots(true);
    setSlots([]);
    setSlotsDateISO('');
    setSlotError(null);

    getCenterAvailability({
      fromDateISO: dateISO,
      toDateISO: dateISO,
    })
      .then((response) => {

        if (!isCurrentRequest()) return;

        const day = response.days.find(
          (item) => item.dateISO === dateISO
        );

        if (!day) {
          throw new Error(
            'No se ha encontrado el horario.'
          );
        }

        const available: AvailabilitySlot[] =
          day.closed
            ? []
            : day.slots.filter(
                (slot) => slot.status === 'available'
              );

        // Conservar el horario original.
        // No representa un nuevo hueco libre.

        if (
          dateISO === appointment.dateISO &&
          !available.some(
            (slot) =>
              slot.startTime === appointment.startTime
          )
        ) {
          available.push({
            startTime: appointment.startTime,
            endTime: appointment.endTime,
            status: 'occupied',
          });
        }

        available.sort(
          (a, b) =>
            a.startTime.localeCompare(b.startTime)
        );

        setSlots(available);
        setSlotsDateISO(dateISO);

        setStartTime((previous) =>
          available.some(
            (slot) => slot.startTime === previous
          )
            ? previous
            : ''
        );

      })
      .catch((failure) => {
        if (isCurrentRequest()) {
          setSlotError(
            failure instanceof Error
              ? failure.message
              : 'No se han podido consultar los horarios.'
          );
        }
      })
      .finally(() => {
        if (isCurrentRequest()) {
          availabilityLoadingRef.current = false;
          setLoadingSlots(false);
        }
      });

    return () => {
      active = false;
    };

  }, [
    dateISO,
    slotVersion,
    appointment.dateISO,
    appointment.startTime,
    appointment.endTime,
  ]);

  // ==================================================
  // DATOS SELECCIONADOS
  // ==================================================

  const selectedClient =
    selectedPatient?.id === clientId
      ? selectedPatient
      : undefined;

  const selectedService = services.find(
    (service) => service.serviceId === serviceId
  );

  const patientName =
    selectedClient
      ? `${selectedClient.name} ${selectedClient.surname}`
      : clientId === appointment.clientId
        ? appointment.patientName
        : 'Seleccionar paciente';

  const serviceName =
    serviceId === appointment.serviceId
      ? appointment.serviceName
      : selectedService?.name ?? 'Seleccionar servicio';

  const priceCents =
    serviceId === appointment.serviceId
      ? appointment.priceCents
      : selectedService?.priceCents;

  const filteredClients = clients;

  const filteredServices = useMemo(() => {

    const query = normalizeSearch(search);

    return services.filter((service) =>
      normalizeSearch(service.name).includes(query)
    );

  }, [services, search]);

  const hasChanges =
    clientId !== appointment.clientId ||
    serviceId !== appointment.serviceId ||
    dateISO !== appointment.dateISO ||
    startTime !== appointment.startTime ||
    notes.trim() !== appointment.notes;

  const originalSlot =
    dateISO === appointment.dateISO
      ? appointment.startTime
      : undefined;

  const currentSlots = useMemo(
    () => filterCurrentAppointmentSlots(
      slots,
      dateISO,
      clockNow,
      originalSlot
    ),
    [slots, dateISO, clockNow, originalSlot]
  );

  const selectedSlot = currentSlots.find(
    (slot) => slot.startTime === startTime
  );

  // Un unico reloj compartido.
  // No realizar consultas a Firebase cada minuto.
  useEffect(() => {

    setClockNow(new Date());

    return subscribeCenterClock(() => {
      setClockNow(new Date());
    });

  }, []);

  // Invalidar horarios y previsualizaciones vencidos.
  // No interrumpir operaciones ni reintentos inciertos.
  useEffect(() => {

    if (
      operationRef.current ||
      busy ||
      uncertainSeriesSave ||
      pendingSeriesRequestRef.current !== null
    ) {
      return;
    }

    if (
      startTime &&
      !(
          dateISO === appointment.dateISO &&
          startTime === appointment.startTime
        ) &&
      isAppointmentSlotExpired(
        dateISO,
        startTime,
        clockNow
      )
    ) {

      setStartTime('');

      setError(
        'El horario seleccionado ya ha pasado. Selecciona otro horario.'
      );
    }

    if (
      seriesPreview &&
      !(
          seriesPreview.input.dateISO === appointment.dateISO &&
          seriesPreview.input.startTime === appointment.startTime
        ) &&
      isAppointmentSlotExpired(
        seriesPreview.input.dateISO,
        seriesPreview.input.startTime,
        clockNow
      )
    ) {

      setSeriesPreview(null);

      setError(
        'La previsualizacion ha caducado. Comprueba nuevamente la disponibilidad.'
      );
    }

  }, [
    clockNow,
    dateISO,
    startTime,
    busy,
    uncertainSeriesSave,
    seriesPreview,
  ]);


  const canSave =
    editable &&
    !hasVersionConflict &&
    (hasChanges || editingSeries) &&
    (!editingSeries || canEditSeries) &&
    !loading &&
    !loadingSlots &&
    !loadError &&
    !slotError &&
    !busy &&
    dateISO >= todayISO &&
    dateISO <= maximumDateISO &&
    slotsDateISO === dateISO &&
    (
      clientId === appointment.clientId ||
      (
        Boolean(selectedClient) &&
        selectedClient?.status === 'active' &&
        selectedClient?.deleted === false
      )
    ) &&
    (
      !patientLocked ||
      clientId === appointment.clientId
    ) &&
    (
      (
        !editingSeries &&
        serviceId === appointment.serviceId
      ) ||
      Boolean(selectedService)
    ) &&
    Boolean(selectedSlot);

  // ==================================================
  // ACCIONES
  // ==================================================

  function changeDate(value: string) {

    if (
      operationRef.current ||
      value === dateISO
    ) return;

    setDateISO(value);

    setStartTime(
      value === appointment.dateISO
        ? appointment.startTime
        : ''
    );

    setSlots([]);
    setSlotsDateISO('');
    setLoadingSlots(true);
    setError(null);
  }

  function openSelector(mode: SelectorMode) {

    if (operationRef.current) return;

    if (mode === 'patient' && patientLocked) {
      return;
    }

    setSearch('');
    setSelector(mode);
  }

  function requestClose() {

    if (operationRef.current) return;

    if (hasVersionConflict) {
      onConflict();
      return;
    }

    if (uncertainSeriesSave) {
      Alert.alert(
        'Guardado pendiente de confirmar',
        'No se ha podido confirmar el resultado. Reintenta la misma operación antes de cerrar.'
      );
      return;
    }

    if (seriesPreview) {
      modifySeriesReservation();
      return;
    }

    if (selector) {
      setSelector(null);
      setSearch('');
      return;
    }

    if (!hasChanges && !editingSeries) {
      onClose();
      return;
    }

    Alert.alert(
      'Descartar cambios',
      'Los cambios realizados no se guardarán.',
      [
        {
          text: 'Continuar editando',
          style: 'cancel',
        },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            if (!operationRef.current) onClose();
          },
        },
      ]
    );
  }

  async function checkSeriesAvailability() {

    if (
      !canSave ||
      !canEditSeries ||
      scope === 'single' ||
      operationRef.current ||
      availabilityRefreshPendingRef.current ||
      availabilityLoadingRef.current ||
      (
        !(
          dateISO === appointment.dateISO &&
          startTime === appointment.startTime
        ) &&
        isAppointmentSlotExpired(
          dateISO,
          startTime
        )
      )
    ) {
      return;
    }

    const input: PreviewCenterAppointmentSeriesInput = {
      appointmentId: appointment.id,
      scope,
      serviceId,
      dateISO,
      startTime,
      notes: notes.trim(),
    };

    operationRef.current = true;
    setBusy(true);
    setError(null);

    try {

      const response =
        await previewCenterAppointmentSeries(input);

      if (!mountedRef.current) return;

      if (
        response.recurrenceId !==
        appointment.recurrenceId
      ) {
        throw new Error(
          'La serie de la cita ha cambiado.'
        );
      }

      pendingSeriesRequestRef.current = null;

      setSeriesPreview({
        input,
        response,
      });

    } catch (failure) {

      if (mountedRef.current) {
        setError(
          failure instanceof Error
            ? failure.message
            : 'No se ha podido comprobar la serie.'
        );
      }

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }
  }

  async function confirmSeriesUpdate() {

    if (
      !seriesPreview ||
      operationRef.current ||
      seriesPreview.response.summary.available === 0 ||
      (
        pendingSeriesRequestRef.current === null &&
        (
          availabilityRefreshPendingRef.current ||
      availabilityLoadingRef.current ||
          (
            !(
          seriesPreview.input.dateISO === appointment.dateISO &&
          seriesPreview.input.startTime === appointment.startTime
        ) &&
            isAppointmentSlotExpired(
              seriesPreview.input.dateISO,
              seriesPreview.input.startTime
            )
          )
        )
      )
    ) {
      return;
    }

    const acceptedAppointmentIds =
      seriesPreview.response.occurrences
        .filter((item) => item.available)
        .map((item) => item.appointmentId);

    const payload: UpdateCenterAppointmentSeriesInput =
      pendingSeriesRequestRef.current ?? {
        ...seriesPreview.input,

        previewFingerprint:
          seriesPreview.response.previewFingerprint,

        allowPartial:
          seriesPreview.response.summary.conflicts > 0,

        acceptedAppointmentIds,

        requestId: createSeriesRequestId(),
      };

    pendingSeriesRequestRef.current = payload;

    operationRef.current = true;
    setBusy(true);
    setError(null);

    let result: UpdateCenterAppointmentSeriesResponse;

    try {

      result = await updateCenterAppointmentSeries(
        payload
      );

    } catch (failure) {

      if (!mountedRef.current) return;

      const code =
        typeof failure === 'object' &&
        failure !== null &&
        'code' in failure
          ? String(failure.code)
          : '';

      const definitiveErrors = [
        'functions/aborted',
        'functions/already-exists',
        'functions/failed-precondition',
        'functions/invalid-argument',
        'functions/not-found',
      ];

      if (definitiveErrors.includes(code)) {

        pendingSeriesRequestRef.current = null;

        setSeriesPreview(null);
        setUncertainSeriesSave(false);

        setSlotVersion(
          (previous) => previous + 1
        );

      } else {

        setUncertainSeriesSave(true);
      }

      setError(
        failure instanceof Error
          ? failure.message
          : 'No se ha podido confirmar la modificación.'
      );

      return;

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }

    if (mountedRef.current) {

      pendingSeriesRequestRef.current = null;

      setUncertainSeriesSave(false);

      onUpdated(result);
    }
  }

  function modifySeriesReservation() {

    if (
      operationRef.current ||
      uncertainSeriesSave
    ) {
      return;
    }

    pendingSeriesRequestRef.current = null;

    setSeriesPreview(null);
    setError(null);

    setSlotVersion(
      (previous) => previous + 1
    );
  }

  async function saveAppointment() {

    if (
      !canSave ||
      operationRef.current ||
      availabilityRefreshPendingRef.current ||
      availabilityLoadingRef.current ||
      (
        !(
          dateISO === appointment.dateISO &&
          startTime === appointment.startTime
        ) &&
        isAppointmentSlotExpired(
          dateISO,
          startTime
        )
      )
    ) return;

    operationRef.current = true;
    setBusy(true);
    setError(null);

    let result: UpdateCenterAppointmentResponse;

    try {

      result = await updateCenterAppointment({
        appointmentId: appointment.id,

        expectedVersion: appointment.version,

        clientId,
        serviceId,
        dateISO,
        startTime,
        notes: notes.trim(),
      });

    } catch (failure) {

      if (mountedRef.current) {

        const code =
          typeof failure === 'object' &&
          failure !== null &&
          'code' in failure
            ? String(failure.code)
            : '';

        if (code === 'functions/aborted') {

          setHasVersionConflict(true);

          setError(
            'La cita ha cambiado desde que abriste el formulario. ' +
            'Actualiza la agenda antes de volver a editarla.'
          );

          return;
        }

        setError(
          failure instanceof Error
            ? failure.message
            : 'No se ha podido confirmar la modificación.'
        );

        setSlotVersion(
          (previous) => previous + 1
        );
      }

      return;

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }

    if (mountedRef.current) {
      onUpdated(result);
    }
  }

  // ==================================================
  // SELECTORES REUTILIZADOS
  // ==================================================

  function renderSelector() {

    return (
      <View style={styles.section}>

        <Text style={styles.sectionTitle}>
          {selector === 'patient'
            ? 'Seleccionar paciente'
            : 'Seleccionar servicio'}
        </Text>

        <TextInput
          style={styles.input}
          value={search}
          onChangeText={(value) => {

            if (selector === 'patient') {

              patientSearchRequestRef.current += 1;

              setClients([]);
              setPatientSearchCompleted(false);
              setPatientSearchCursor(null);
              setPatientSearchHasMore(false);
              setPatientSearchError(null);
              setPatientSearchLoading(
                Array.from(value.trim()).length >= 2
              );
            }

            setSearch(value);
          }}
          maxLength={100}
          placeholder={
            selector === 'patient'
              ? 'Buscar nombre, apellidos o teléfono...'
              : 'Buscar servicio...'
          }
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          accessibilityLabel="Buscar"
        />

        {selector === 'patient' ? (

          <>

            {Array.from(search.trim()).length < 2 && (
              <Text style={styles.mutedText}>
                Introduce al menos dos caracteres para buscar pacientes.
              </Text>
            )}

            {filteredClients.map((client) => {

              const selectable =
                editable &&
                !patientLocked &&
                !editingSeries &&
                client.status === 'active' &&
                client.deleted === false;

              return (

                <Pressable
                  key={client.id}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: !selectable,
                    selected: client.id === clientId,
                  }}
                  disabled={!selectable}
                  onPress={() => {

                    if (!selectable) return;

                    setSelectedPatient(client);
                    setClientId(client.id);
                    setSelector(null);
                    setSearch('');
                  }}
                  style={[
                    styles.option,
                    !selectable && styles.disabledButton,
                  ]}
                >

                  <Ionicons
                    name="person-outline"
                    size={20}
                    color={colors.primary}
                  />

                  <View style={styles.optionContent}>

                    <Text style={styles.optionTitle}>
                      {client.name} {client.surname}
                    </Text>

                    {client.phone ? (
                      <Text style={styles.mutedText}>
                        {client.phone}
                      </Text>
                    ) : null}

                    {!selectable && (
                      <Text style={styles.errorText}>
                        Paciente no disponible para selección
                      </Text>
                    )}

                  </View>

                  {client.id === clientId && (
                    <Ionicons
                      name="checkmark-circle"
                      size={21}
                      color={colors.secondary}
                    />
                  )}

                </Pressable>
              );
            })}

            {patientSearchLoading && (
              <View style={styles.infoCard}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.mutedText}>
                  Buscando pacientes...
                </Text>
              </View>
            )}

            {patientSearchError && (
              <View style={styles.warningCard}>

                <Text style={styles.errorText}>
                  {patientSearchError}
                </Text>

                <Pressable
                  accessibilityRole="button"
                  style={styles.secondaryButton}
                  onPress={() =>
                    setPatientSearchVersion(
                      (previous) => previous + 1
                    )
                  }
                >
                  <Text style={styles.secondaryButtonText}>
                    Repetir búsqueda
                  </Text>
                </Pressable>

              </View>
            )}

            {!patientSearchLoading &&
              !patientSearchError &&
              patientSearchCompleted &&
              filteredClients.length === 0 &&
              !patientSearchHasMore && (

                <Text style={styles.mutedText}>
                  No se han encontrado pacientes.
                </Text>

            )}

            {!patientSearchLoading &&
              !patientSearchError &&
              patientSearchHasMore && (

                <Pressable
                  accessibilityRole="button"
                  style={styles.secondaryButton}
                  onPress={() => void loadMorePatients()}
                >
                  <Text style={styles.secondaryButtonText}>
                    Cargar más pacientes
                  </Text>
                </Pressable>

            )}

          </>

        ) : (

          filteredServices.length > 0 ? (

            filteredServices.map((service) => (

              <Pressable
                key={service.serviceId}
                accessibilityRole="button"
                onPress={() => {
                  setServiceId(service.serviceId);
                  setSelector(null);
                  setSearch('');
                }}
                style={styles.option}
              >

                <Ionicons
                  name="medical-outline"
                  size={20}
                  color={colors.primary}
                />

                <View style={styles.optionContent}>

                  <Text style={styles.optionTitle}>
                    {service.name}
                  </Text>

                  <Text style={styles.mutedText}>
                    60 min · {formatPrice(service.priceCents!)}
                  </Text>

                </View>

                {service.serviceId === serviceId && (
                  <Ionicons
                    name="checkmark-circle"
                    size={21}
                    color={colors.secondary}
                  />
                )}

              </Pressable>
            ))

          ) : (

            <Text style={styles.mutedText}>
              No hay servicios activos de 60 minutos.
            </Text>

          )
        )}

      </View>
    );
  }

  

  // ==================================================
  // FORMULARIO
  // ==================================================

  function renderForm() {

    return (
      <View style={styles.section}>

        {appointment.recurrenceId !== null && (

          <View style={styles.recurrenceCard}>

            <View style={styles.switchRow}>

              <Ionicons
                name="repeat-outline"
                size={24}
                color={colors.primary}
              />

              <View style={styles.optionContent}>

                <Text style={styles.sectionTitle}>
                  Cita recurrente
                </Text>

                <Text style={styles.mutedText}>
                  Selecciona las sesiones que quieres modificar.
                </Text>

              </View>

            </View>

            <Chip
              label="Solo esta cita"
              selected={scope === 'single'}
              disabled={busy || !editable}
              onPress={() => {
                setScope('single');
                setError(null);
              }}
            />

            <Chip
              label="Esta cita y las siguientes"
              selected={scope === 'following'}
              disabled={
                busy || !editable || !canEditSeries
              }
              onPress={() => {
                setScope('following');
                setError(null);
              }}
            />

            <Chip
              label="Toda la serie"
              selected={scope === 'all'}
              disabled={
                busy || !editable || !canEditSeries
              }
              onPress={() => {
                setScope('all');
                setError(null);
              }}
            />

            <Text style={styles.mutedText}>
              {scope === 'single'
                ? 'Los cambios solo afectarán a esta sesión.'
                : 'Solo se modificarán las citas futuras editables. Las citas finalizadas, pasadas o vinculadas al historial clínico quedarán intactas.'}
            </Text>

            {editingSeries && (
              <View style={styles.warningCard}>
                <Text style={styles.warningText}>
                  El servicio, la hora y las observaciones
                  se aplicarán a todas las citas disponibles
                  del alcance seleccionado.
                </Text>
              </View>
            )}

          </View>

        )}

        {!editable && (
          <Text style={styles.errorText}>
            Esta cita no se puede modificar.
          </Text>
        )}

        <Text style={styles.label}>
          Paciente
        </Text>

        <Pressable
          style={styles.selector}
          disabled={busy || patientLocked || !editable}
          onPress={() => openSelector('patient')}
          accessibilityRole="button"
        >
          <Ionicons
            name="person-outline"
            size={20}
            color={colors.primary}
          />

          <Text style={styles.selectorText}>
            {patientName}
          </Text>

          <Ionicons
            name={
              patientLocked
                ? 'lock-closed-outline'
                : 'chevron-down'
            }
            size={17}
            color={colors.textMuted}
          />
        </Pressable>

        {patientLocked && (
          <Text style={styles.mutedText}>
            No se puede cambiar el paciente de una
            cita vinculada al historial clínico o a
            una serie recurrente.
          </Text>
        )}

        {clientId !== appointment.clientId &&
          !selectedClient && (
          <Text style={styles.errorText}>
            El paciente seleccionado no figura entre
            los pacientes activos recuperados.
          </Text>
        )}

        <Text style={styles.label}>
          Servicio
        </Text>

        <Pressable
          style={styles.selector}
          disabled={busy || !editable}
          onPress={() => openSelector('service')}
          accessibilityRole="button"
        >
          <Ionicons
            name="medical-outline"
            size={20}
            color={colors.primary}
          />

          <Text style={styles.selectorText}>
            {serviceName}
          </Text>

          <Ionicons
            name="chevron-down"
            size={17}
            color={colors.textMuted}
          />
        </Pressable>

        <AppointmentDatePicker
          label="Fecha de la cita"
          value={dateISO}
          onChange={changeDate}
          disabled={busy || !editable}
          minimumDateISO={todayISO}
          maximumDateISO={maximumDateISO}
          originalAppointmentDateISO={appointment.dateISO}
        />

        <Text style={styles.label}>
          Hora de la cita
        </Text>

        {loadingSlots ? (

          <ActivityIndicator color={colors.primary} />

        ) : slotError ? (

          <View style={styles.section}>

            <Text style={styles.errorText}>
              {slotError}
            </Text>

            <Pressable
              style={styles.secondaryButton}
              onPress={() =>
                setSlotVersion(
                  (previous) => previous + 1
                )
              }
            >
              <Text style={styles.secondaryButtonText}>
                Reintentar
              </Text>
            </Pressable>

          </View>

        ) : currentSlots.length > 0 ? (

          <View style={styles.chips}>

            {currentSlots.map((slot) => (

              <Chip
                key={slot.startTime}
                label={
                  dateISO === appointment.dateISO &&
                  slot.startTime === appointment.startTime
                    ? `${slot.startTime} · Actual`
                    : slot.startTime
                }
                selected={startTime === slot.startTime}
                disabled={busy || !editable}
                onPress={() =>
                  setStartTime(slot.startTime)
                }
              />

            ))}

          </View>

        ) : (

          <Text style={styles.mutedText}>
            No hay horarios disponibles.
          </Text>

        )}

        <View style={styles.infoCard}>

          <View style={styles.infoRow}>

            <Ionicons
              name="time-outline"
              size={20}
              color={colors.primary}
            />

            <Text style={styles.infoLabel}>
              Duración
            </Text>

            <Text style={styles.infoValue}>
              60 minutos
            </Text>

          </View>

          <View style={styles.infoRow}>

            <Ionicons
              name="pricetag-outline"
              size={20}
              color={colors.primary}
            />

            <Text style={styles.infoLabel}>
              Precio por sesión
            </Text>

            <Text style={styles.infoValue}>
              {editingSeries
                ? 'Según servicio'
                : priceCents != null
                  ? formatPrice(priceCents)
                  : '—'}
            </Text>

          </View>

        </View>

        <Text style={styles.label}>
          Observaciones
        </Text>

        <TextInput
          style={[
            styles.input,
            styles.notesInput,
          ]}
          value={notes}
          onChangeText={setNotes}
          editable={!busy && editable}
          multiline
          maxLength={MAX_APPOINTMENT_NOTES_LENGTH}
          placeholder="Añadir observaciones..."
          placeholderTextColor={colors.textMuted}
        />

        <Text style={styles.characterCount}>
          {notes.length}/{MAX_APPOINTMENT_NOTES_LENGTH}
        </Text>

      </View>
    );
  }

  // ==================================================
  // PREVISUALIZACIÓN DE SERIES
  // ==================================================

  function renderSeriesPreview() {

    if (!seriesPreview) return null;

    const { response } = seriesPreview;

    return (
      <View style={styles.section}>

        <Text style={styles.sectionTitle}>
          Confirmar modificación de citas
        </Text>

        <View style={styles.infoCard}>

          <Text style={styles.optionTitle}>
            {patientName}
          </Text>

          <Text style={styles.mutedText}>
            {serviceName} · 60 minutos
          </Text>

        </View>

        <View style={styles.summaryRow}>

          {[
            {
              label: 'Afectadas',
              value: response.summary.total,
            },
            {
              label: 'Disponibles',
              value: response.summary.available,
            },
            {
              label: 'Conflictos',
              value: response.summary.conflicts,
            },
          ].map((item) => (

            <View
              key={item.label}
              style={styles.summaryCounter}
            >

              <Text style={styles.summaryValue}>
                {item.value}
              </Text>

              <Text style={styles.mutedText}>
                {item.label}
              </Text>

            </View>

          ))}

        </View>

        {response.occurrences.map((item) => (

          <View
            key={item.appointmentId}
            style={[
              styles.occurrence,

              item.available
                ? styles.availableOccurrence
                : styles.conflictOccurrence,
            ]}
          >

            <Ionicons
              name={
                item.available
                  ? 'checkmark-circle-outline'
                  : 'alert-circle-outline'
              }
              size={24}
              color={
                item.available
                  ? colors.secondary
                  : colors.error
              }
            />

            <View style={styles.optionContent}>

              <Text style={styles.mutedText}>
                Horario original
              </Text>

              <Text style={styles.optionTitle}>
                {formatCenterDate(
                  item.originalDateISO,
                  {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  }
                )}
              </Text>

              <Text style={styles.mutedText}>
                {item.originalStartTime}
                {' – '}
                {item.originalEndTime}
              </Text>

              <Ionicons
                name="arrow-down-outline"
                size={18}
                color={colors.textMuted}
              />

              <Text style={styles.mutedText}>
                Nuevo horario
              </Text>

              <Text style={styles.optionTitle}>
                {formatCenterDate(
                  item.dateISO,
                  {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  }
                )}
              </Text>

              <Text style={styles.mutedText}>
                {item.startTime} – {item.endTime}
              </Text>

              <Text
                style={
                  item.available
                    ? styles.availableText
                    : styles.errorText
                }
              >
                {
                  APPOINTMENT_PREVIEW_STATUS_LABELS[
                    item.status
                  ]
                }
              </Text>

              {!item.available && (
                <Text style={styles.mutedText}>
                  Conservará su horario original.
                </Text>
              )}

            </View>

          </View>

        ))}

        {response.summary.conflicts > 0 && (

          <View style={styles.warningCard}>

            <Text style={styles.warningText}>
              {response.summary.available > 0
                ? 'Puedes guardar únicamente las modificaciones disponibles. Las citas con conflictos conservarán todos sus datos originales.'
                : 'No hay modificaciones disponibles. Vuelve al formulario para cambiar la propuesta.'}
            </Text>

          </View>

        )}

        {uncertainSeriesSave && (

          <View style={styles.warningCard}>

            <Text style={styles.warningText}>
              No se ha podido confirmar el resultado.
              Reintenta el guardado para recuperar
              la misma operación sin repetir los cambios.
            </Text>

          </View>

        )}

      </View>
    );
  }

  const primaryDisabled =
    seriesPreview
      ? busy ||
        seriesPreview.response.summary.available === 0
      : !canSave;

  // ==================================================
  // INTERFAZ
  // ==================================================

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={requestClose}
    >

      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              paddingBottom:
                Math.max(insets.bottom, 16),
            },
          ]}
        >

          <View style={styles.handle} />

          <View style={styles.header}>

            <View style={styles.optionContent}>

              <Text style={styles.title}>
                {selector
                  ? 'Seleccionar'
                  : seriesPreview
                    ? 'Confirmar cambios'
                    : 'Editar cita'}
              </Text>

              <Text style={styles.mutedText}>
                Modifica los datos de la reserva
              </Text>

            </View>

            <Pressable
              style={styles.closeButton}
              disabled={busy}
              onPress={requestClose}
              accessibilityLabel="Cerrar"
              accessibilityRole="button"
            >
              <Ionicons
                name="close"
                size={23}
                color={colors.text}
              />
            </Pressable>

          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >

            {hasVersionConflict ? (

              <View style={styles.section}>

                <View style={styles.warningCard}>

                  <Ionicons
                    name="alert-circle-outline"
                    size={28}
                    color={colors.error}
                  />

                  <Text style={styles.sectionTitle}>
                    La cita ha cambiado
                  </Text>

                  <Text style={styles.warningText}>
                    La cita ha sido modificada desde que
                    abriste este formulario.
                    Tus cambios no se han confirmado.
                  </Text>

                  <Text style={styles.warningText}>
                    Actualiza la agenda para recuperar
                    los datos actuales. Los cambios
                    pendientes de este formulario
                    se descartarán.
                  </Text>

                </View>

                <Pressable
                  style={styles.primaryButton}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    if (!operationRef.current) {
                      onConflict();
                    }
                  }}
                >

                  <Text style={styles.primaryButtonText}>
                    Actualizar agenda
                  </Text>

                </Pressable>

              </View>

            ) : loading ? (

              <View style={styles.loading}>

                <ActivityIndicator
                  size="large"
                  color={colors.primary}
                />

                <Text style={styles.mutedText}>
                  Cargando datos de la cita...
                </Text>

              </View>

            ) : loadError ? (

              <View style={styles.section}>

                <Text style={styles.errorText}>
                  {loadError}
                </Text>

                <Pressable
                  style={styles.secondaryButton}
                  onPress={() =>
                    setLoadVersion(
                      (previous) => previous + 1
                    )
                  }
                >
                  <Text style={styles.secondaryButtonText}>
                    Reintentar
                  </Text>
                </Pressable>

              </View>

            ) : selector ? (

              renderSelector()

            ) : seriesPreview ? (

              renderSeriesPreview()

            ) : (

              renderForm()

            )}

            {error && (

              <View
                style={styles.warningCard}
                accessibilityLiveRegion="polite"
              >
                <Text style={styles.errorText}>
                  {error}
                </Text>
              </View>

            )}

          </ScrollView>

          {!hasVersionConflict && (

          <View style={styles.actions}>

            <Pressable
              style={styles.secondaryButton}
              disabled={busy || uncertainSeriesSave}
              onPress={
                seriesPreview
                  ? modifySeriesReservation
                  : requestClose
              }
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>
                {selector
                  ? 'Volver'
                  : seriesPreview
                    ? 'Modificar'
                    : 'Cancelar'}
              </Text>
            </Pressable>

            {!selector && (

              <Pressable
                style={[
                  styles.primaryButton,
                  primaryDisabled &&
                    styles.disabledButton,
                ]}
                disabled={primaryDisabled}
                onPress={
                  seriesPreview
                    ? confirmSeriesUpdate
                    : editingSeries
                      ? checkSeriesAvailability
                      : saveAppointment
                }
                accessibilityRole="button"
              >

                {busy ? (

                  <ActivityIndicator
                    color={colors.onPrimary}
                  />

                ) : (

                  <Text style={styles.primaryButtonText}>
                    {uncertainSeriesSave
                      ? 'Reintentar guardado'
                      : seriesPreview
                        ? seriesPreview.response.summary.conflicts > 0
                          ? `Guardar ${seriesPreview.response.summary.available} disponibles`
                          : `Actualizar ${seriesPreview.response.summary.available} citas`
                        : editingSeries
                          ? 'Comprobar disponibilidad'
                          : 'Guardar cambios'}
                  </Text>

                )}

              </Pressable>

            )}

          </View>

          )}

        </View>

      </KeyboardAvoidingView>

    </Modal>
  );
}

function Chip({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        selected,
        disabled,
      }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.chip,
        selected && styles.selectedChip,
      ]}
    >

      <Text
        style={[
          styles.chipText,
          selected && styles.selectedChipText,
        ]}
      >
        {label}
      </Text>

    </Pressable>
  );
}



const styles = StyleSheet.create({

  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.42)',
  },

  sheet: {
    maxHeight: '94%',
    backgroundColor: colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
  },

  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    backgroundColor: colors.tertiary,
    marginBottom: 16,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 18,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 24,
    color: colors.text,
  },

  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },

  scroll: {
    flexShrink: 1,
  },

  scrollContent: {
    paddingBottom: 24,
    gap: 16,
  },

  section: {
    gap: 12,
  },

  sectionTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },

  label: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.textSecondary,
  },

  selector: {
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },

  selectorText: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
  },

  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 14,
  },

  notesInput: {
    minHeight: 90,
    textAlignVertical: 'top',
  },

  characterCount: {
    fontSize: 10,
    textAlign: 'right',
    color: colors.textMuted,
  },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  optionContent: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  optionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },

  mutedText: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },

  infoCard: {
    backgroundColor: colors.surfaceMuted,
    padding: 15,
    borderRadius: 14,
    gap: 12,
  },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  infoLabel: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
  },

  infoValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  chip: {
    minHeight: 42,
    paddingHorizontal: 13,
    paddingVertical: 10,
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },

  selectedChip: {
    backgroundColor: colors.secondaryContainer,
    borderColor: colors.secondary,
  },

  chipText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },

  selectedChipText: {
    color: colors.secondary,
  },

  recurrenceCard: {
    padding: 14,
    gap: 16,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  summaryRow: {
    flexDirection: 'row',
    gap: 8,
  },

  summaryCounter: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 4,
  },

  summaryValue: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },

  occurrence: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },

  availableOccurrence: {
    backgroundColor: '#EFF5EC',
    borderColor: '#D5E4D0',
  },

  conflictOccurrence: {
    backgroundColor: '#FFF1EF',
    borderColor: '#F0D5D1',
  },

  availableText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondary,
  },

  errorText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.error,
  },

  warningCard: {
    backgroundColor: '#FFF3D9',
    padding: 14,
    borderRadius: 12,
  },

  warningText: {
    fontSize: 12,
    lineHeight: 19,
    color: '#795B27',
  },

  loading: {
    minHeight: 180,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },

  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },

  primaryButton: {
    flex: 2,
    minHeight: 50,
    borderRadius: 13,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },

  primaryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    color: colors.onPrimary,
  },

  secondaryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 13,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },

  secondaryButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },

  disabledButton: {
    opacity: 0.45,
  },

});

