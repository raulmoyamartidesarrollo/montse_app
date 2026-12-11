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

import type { QuickAppointmentPatientInput } from '../../../types/centerAppointments';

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
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { colors } from '../../../theme/colors';

import DatePicker from '../schedules/DatePicker';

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
  previewCenterAppointment,
  createCenterAppointment,
} from '../../../services/centerAppointments';

import {
  APPOINTMENT_RECURRENCE_INTERVALS,
  APPOINTMENT_PREVIEW_STATUS_LABELS,
  MAX_APPOINTMENT_NOTES_LENGTH,
} from '../../../types/centerAppointments';

import type {
  AppointmentRecurrenceInterval,
  AvailabilitySlot,
  PreviewCenterAppointmentInput,
  PreviewCenterAppointmentResponse,
  CreateCenterAppointmentInput,
  CreateCenterAppointmentResponse,
} from '../../../types/centerAppointments';

import {
  getCenterTodayISO,
  addDaysToDateISO,
  formatCenterDate,
} from '../../../utils/centerScheduleDates';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  initialDateISO: string;
  initialStartTime: string;

  initialPatient?: CenterClient;

  onClose: () => void;

  onCreated: (
    result: CreateCenterAppointmentResponse
  ) => void;
};

type SelectorMode =
  | 'patient'
  | 'service'
  | null;

type ConfirmedPreview = {
  input: PreviewCenterAppointmentInput;
  response: PreviewCenterAppointmentResponse;
  notes: string;
};

// ==================================================
// UTILIDADES
// ==================================================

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

function createRequestId(): string {
  return (
    'appointment-' +
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2) +
    '-' +
    Math.random().toString(36).slice(2)
  );
}

function getErrorMessage(
  error: unknown,
  fallback: string
): string {
  return error instanceof Error
    ? error.message
    : fallback;
}

// ==================================================
// COMPONENTE
// ==================================================

export default function CreateAppointmentModal({
  initialDateISO,
  initialStartTime,
  initialPatient,
  onClose,
  onCreated,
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

  const pendingRequestRef =
    useRef<CreateCenterAppointmentInput | null>(null);

  // ==================================================
  // ESTADO DEL FORMULARIO
  // ==================================================

  const [clients, setClients] =
    useState<CenterClient[]>([]);

  const patientLocked = initialPatient !== undefined;

  const [selectedPatient, setSelectedPatient] =
    useState<CenterClient | null>(
      initialPatient ?? null
    );

  const [quickPatient, setQuickPatient] =
    useState<QuickAppointmentPatientInput | null>(null);

  const [quickPatientForm, setQuickPatientForm] =
    useState<QuickAppointmentPatientInput | null>(null);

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
    useState(initialPatient?.id ?? '');

  const [serviceId, setServiceId] =
    useState('');

  const [dateISO, setDateISO] =
    useState(initialDateISO);

  const [startTime, setStartTime] =
    useState(initialStartTime);

  const [notes, setNotes] =
    useState('');

  const [slots, setSlots] =
    useState<AvailabilitySlot[]>([]);

  const [slotsDateISO, setSlotsDateISO] =
    useState('');

  const [selector, setSelector] =
    useState<SelectorMode>(null);

  const [search, setSearch] =
    useState('');

  const [recurring, setRecurring] =
    useState(false);

  const [intervalWeeks, setIntervalWeeks] =
    useState<AppointmentRecurrenceInterval>(1);

  const [endType, setEndType] =
    useState<'count' | 'date'>('count');

  const [count, setCount] =
    useState('4');

  const [endDateISO, setEndDateISO] =
    useState(
      addDaysToDateISO(initialDateISO, 7)
    );

  const [loading, setLoading] =
    useState(true);

  const [loadingSlots, setLoadingSlots] =
    useState(true);

  const [loadVersion, setLoadVersion] =
    useState(0);

  const [slotVersion, setSlotVersion] =
    useState(0);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [loadError, setLoadError] =
    useState<string | null>(null);

  const [slotError, setSlotError] =
    useState<string | null>(null);

  const [preview, setPreview] =
    useState<ConfirmedPreview | null>(null);

  const [uncertainSave, setUncertainSave] =
    useState(false);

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
          uncertainSave ||
          pendingRequestRef.current !== null
        ) {
          return;
        }

        availabilityRefreshPendingRef.current = false;

        if (preview) {

          setPreview(null);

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
    preview,
    uncertainSave,
  ]);

  // Procesar cambios recibidos mientras habia
  // una operacion en curso.

  useEffect(() => {

    if (
      !availabilityRefreshPendingRef.current ||
      operationRef.current ||
      busy ||
      uncertainSave ||
      pendingRequestRef.current !== null
    ) {
      return;
    }

    availabilityRefreshPendingRef.current = false;

    if (preview) {

      setPreview(null);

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
    preview,
    uncertainSave,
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
  // RECUPERAR PACIENTES Y SERVICIOS
  // ==================================================

  useEffect(() => {

    let active = true;

    setLoading(true);
    setLoadError(null);

    getCenterServices()
      .then((serviceList) => {

        if (!active) {
          return;
        }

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
      .catch((loadFailure) => {

        if (active) {
          setLoadError(
            getErrorMessage(
              loadFailure,
              'No se han podido cargar los datos.'
            )
          );
        }

      })
      .finally(() => {

        if (active) {
          setLoading(false);
        }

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
            getErrorMessage(
              searchError,
              'No se ha podido buscar pacientes.'
            )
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

  }, [selector, search, patientSearchVersion]);

  async function loadMorePatients() {

    if (
      selector !== 'patient' ||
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
          getErrorMessage(
            searchError,
            'No se han podido cargar más pacientes.'
          )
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
  // RECUPERAR HUECOS DISPONIBLES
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

        if (!isCurrentRequest()) {
          return;
        }

        const day = response.days.find(
          (item) => item.dateISO === dateISO
        );

        if (!day) {
          throw new Error(
            'No se ha encontrado el horario del día.'
          );
        }

        const available = day.closed
          ? []
          : day.slots.filter(
              (slot) => slot.status === 'available'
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
      .catch((availabilityError) => {

        if (isCurrentRequest()) {
          setSlotError(
            getErrorMessage(
              availabilityError,
              'No se han podido consultar los huecos.'
            )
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

  }, [dateISO, slotVersion]);

  // ==================================================
  // DATOS SELECCIONADOS
  // ==================================================

  const selectedClient =
    selectedPatient?.id === clientId
      ? selectedPatient
      : undefined;

  const selectedPatientName = quickPatient
    ? `${quickPatient.name} ${quickPatient.surname}`.trim()
    : selectedClient
      ? `${selectedClient.name} ${selectedClient.surname}`.trim()
      : '';

  const selectedService = services.find(
    (service) => service.serviceId === serviceId
  );

  const filteredClients = clients;

  const filteredServices = useMemo(() => {

    const query = normalizeSearch(search);

    return services.filter((service) =>
      normalizeSearch(service.name).includes(query)
    );

  }, [services, search]);

  const originalSlot =
    undefined;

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
      uncertainSave ||
      pendingRequestRef.current !== null
    ) {
      return;
    }

    if (
      startTime &&
      !false &&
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
      preview &&
      !false &&
      isAppointmentSlotExpired(
        preview.input.dateISO,
        preview.input.startTime,
        clockNow
      )
    ) {

      setPreview(null);

      setError(
        'La previsualizacion ha caducado. Comprueba nuevamente la disponibilidad.'
      );
    }

  }, [
    clockNow,
    dateISO,
    startTime,
    busy,
    uncertainSave,
    preview,
  ]);


  const canPreview =
    !loading &&
    !loadingSlots &&
    !loadError &&
    !slotError &&
    !busy &&
    slotsDateISO === dateISO &&
    Boolean(selectedClient || quickPatient) &&
    (
      !patientLocked ||
      (
        selectedClient?.id === initialPatient?.id &&
        selectedClient?.status === 'active' &&
        selectedClient?.deleted === false &&
        quickPatient === null
      )
    ) &&
    Boolean(selectedService) &&
    Boolean(selectedSlot);

  // ==================================================
  // MODIFICAR FECHA
  // ==================================================

  function changeDate(value: string) {

    if (
      operationRef.current ||
      value === dateISO
    ) {
      return;
    }

    setDateISO(value);
    setStartTime('');
    setSlots([]);
    setSlotsDateISO('');
    setLoadingSlots(true);
    setError(null);

    if (endDateISO <= value) {
      setEndDateISO(
        addDaysToDateISO(value, 7)
      );
    }
  }

  // ==================================================
  // CERRAR FORMULARIO
  // ==================================================

  function requestClose() {

    if (operationRef.current) {
      return;
    }

    if (uncertainSave) {

      Alert.alert(
        'Guardado pendiente de confirmar',
        'No sabemos si Firebase ha guardado las citas. Reintenta la misma operación antes de cerrar.'
      );

      return;
    }

    if (quickPatientForm) {
      setQuickPatientForm(null);
      return;
    }

    if (selector) {
      setSelector(null);
      setSearch('');
      return;
    }

    if (
      clientId ||
      quickPatient ||
      serviceId ||
      notes.trim() ||
      recurring
    ) {

      Alert.alert(
        'Descartar nueva cita',
        'Se perderán los datos del formulario.',
        [
          {
            text: 'Continuar',
            style: 'cancel',
          },
          {
            text: 'Descartar',
            style: 'destructive',
            onPress: () => {
              if (!operationRef.current) {
                onClose();
              }
            },
          },
        ]
      );

      return;
    }

    onClose();
  }

  // ==================================================
  // PREVISUALIZAR RESERVA
  // ==================================================

  async function checkAvailability() {

    if (
      !canPreview ||
      operationRef.current ||
      availabilityRefreshPendingRef.current ||
      availabilityLoadingRef.current ||
      isAppointmentSlotExpired(
        dateISO,
        startTime
      )
    ) {
      return;
    }

    const input: PreviewCenterAppointmentInput = {
      ...(quickPatient
        ? { newClient: { ...quickPatient } }
        : { clientId }),
      serviceId,
      dateISO,
      startTime,
    };

    if (
      dateISO < todayISO ||
      dateISO > maximumDateISO
    ) {
      setError(
        'La fecha está fuera del periodo permitido.'
      );
      return;
    }

    if (recurring) {

      if (endType === 'count') {

        const total = Number(count);

        if (
          !/^\d+$/.test(count) ||
          !Number.isSafeInteger(total) ||
          total < 2 ||
          total > 52
        ) {
          setError(
            'Introduce entre 2 y 52 sesiones.'
          );
          return;
        }

        const lastDate = addDaysToDateISO(
          dateISO,
          (total - 1) * intervalWeeks * 7
        );

        if (lastDate > maximumDateISO) {
          setError(
            'La última sesión supera el límite de un año.'
          );
          return;
        }

        input.recurrence = {
          intervalWeeks,
          end: {
            type: 'count',
            count: total,
          },
        };

      } else {

        const firstRepeat = addDaysToDateISO(
          dateISO,
          intervalWeeks * 7
        );

        if (
          endDateISO < firstRepeat ||
          endDateISO > maximumDateISO
        ) {
          setError(
            'La fecha final debe permitir al menos dos sesiones y no superar un año.'
          );
          return;
        }

        input.recurrence = {
          intervalWeeks,
          end: {
            type: 'date',
            endDateISO,
          },
        };
      }
    }

    operationRef.current = true;
    setBusy(true);
    setError(null);

    try {

      const response =
        await previewCenterAppointment(input);

      if (!mountedRef.current) {
        return;
      }

      pendingRequestRef.current = null;

      setPreview({
        input,
        response,
        notes: notes.trim(),
      });

    } catch (previewError) {

      if (mountedRef.current) {
        setError(
          getErrorMessage(
            previewError,
            'No se ha podido comprobar la disponibilidad.'
          )
        );
      }

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }
  }

  // ==================================================
  // CONFIRMAR CREACIÓN
  // ==================================================

  async function confirmCreation() {

    if (
      !preview ||
      operationRef.current ||
      preview.response.summary.available === 0 ||
      (
        pendingRequestRef.current === null &&
        (
          availabilityRefreshPendingRef.current ||
      availabilityLoadingRef.current ||
          (
            !false &&
            isAppointmentSlotExpired(
              preview.input.dateISO,
              preview.input.startTime
            )
          )
        )
      )
    ) {
      return;
    }

    const acceptedDates =
      preview.response.occurrences
        .filter((item) => item.available)
        .map((item) => item.dateISO);

    const payload =
      pendingRequestRef.current ?? {
        ...preview.input,
        notes: preview.notes,
        requestId: createRequestId(),

        allowPartial:
          preview.response.summary.conflicts > 0,

        acceptedDates,
      };

    pendingRequestRef.current = payload;

    operationRef.current = true;
    setBusy(true);
    setError(null);

    let result: CreateCenterAppointmentResponse;

    try {

      result = await createCenterAppointment(
        payload
      );

    } catch (saveError) {

      if (!mountedRef.current) {
        return;
      }

      const code =
        typeof saveError === 'object' &&
        saveError !== null &&
        'code' in saveError
          ? String(saveError.code)
          : '';

      // Un error explícito de validación o conflicto
      // permite volver a preparar la reserva.

      const definitiveErrors = [
        'functions/aborted',
        'functions/already-exists',
        'functions/failed-precondition',
        'functions/invalid-argument',
        'functions/not-found',
      ];

      if (definitiveErrors.includes(code)) {

        pendingRequestRef.current = null;
        setUncertainSave(false);
        setPreview(null);

        setSlotVersion(
          (previous) => previous + 1
        );

      } else {

        // Si la respuesta se pierde, conservamos
        // exactamente el mismo payload y requestId.

        setUncertainSave(true);
      }

      setError(
        getErrorMessage(
          saveError,
          'No se ha podido confirmar el guardado.'
        )
      );

      return;

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }

    if (mountedRef.current) {

      pendingRequestRef.current = null;
      setUncertainSave(false);

      onCreated(result);
    }
  }

  // ==================================================
  // VOLVER A EDITAR
  // ==================================================

  function modifyReservation() {

    if (
      operationRef.current ||
      uncertainSave
    ) {
      return;
    }

    pendingRequestRef.current = null;

    setPreview(null);
    setError(null);

    setSlotVersion(
      (previous) => previous + 1
    );
  }

  // ==================================================
  // SELECTORES
  // ==================================================

  function openSelector(
    mode: SelectorMode
  ) {
    if (operationRef.current) {
      return;
    }

    setQuickPatientForm(null);
    setSearch('');
    setSelector(mode);
  }

  function openQuickPatientForm() {

    if (operationRef.current) return;

    const query = search.trim();

    const isPhone =
      /^[+0-9\s()-]+$/.test(query) &&
      /[0-9]/.test(query);

    const parts = isPhone
      ? []
      : query.split(/\s+/).filter(Boolean);

    setQuickPatientForm({
      name: parts[0] ?? '',
      surname: parts.slice(1).join(' '),
      phone: isPhone ? query : '',
      email: '',
    });
  }

  function selectQuickPatient() {

    if (
      !quickPatientForm ||
      operationRef.current
    ) {
      return;
    }

    const name = quickPatientForm.name.trim();
    const surname = quickPatientForm.surname.trim();
    const phone = (quickPatientForm.phone ?? '').trim();
    const email = (quickPatientForm.email ?? '')
      .trim()
      .toLowerCase();

    if (!name || !surname) {
      Alert.alert(
        'Campos obligatorios',
        'Introduce el nombre y los apellidos del paciente.'
      );
      return;
    }

    if (
      name.length > 100 ||
      surname.length > 150 ||
      phone.length > 30 ||
      email.length > 200
    ) {
      Alert.alert(
        'Datos incorrectos',
        'Revisa la longitud de los campos.'
      );
      return;
    }

    if (
      phone &&
      !/^\+?[0-9\s()-]{7,30}$/.test(phone)
    ) {
      Alert.alert(
        'Teléfono incorrecto',
        'Introduce un número de teléfono válido.'
      );
      return;
    }

    if (
      email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      Alert.alert(
        'Correo incorrecto',
        'Introduce un correo electrónico válido.'
      );
      return;
    }

    setQuickPatient({
      name,
      surname,
      phone,
      email,
    });

    setSelectedPatient(null);
    setClientId('');
    setQuickPatientForm(null);
    setSelector(null);
    setSearch('');
    setError(null);
  }

  function renderQuickPatientForm() {

    if (!quickPatientForm) return null;

    const fields = [
      {
        key: 'name',
        label: 'Nombre *',
        placeholder: 'Nombre del paciente',
        maxLength: 100,
        keyboardType: 'default',
      },
      {
        key: 'surname',
        label: 'Apellidos *',
        placeholder: 'Apellidos del paciente',
        maxLength: 150,
        keyboardType: 'default',
      },
      {
        key: 'phone',
        label: 'Teléfono (opcional)',
        placeholder: 'Número de teléfono',
        maxLength: 30,
        keyboardType: 'phone-pad',
      },
      {
        key: 'email',
        label: 'Correo electrónico (opcional)',
        placeholder: 'Correo electrónico',
        maxLength: 200,
        keyboardType: 'email-address',
      },
    ] as const;

    return (
      <View style={styles.section}>

        <Text style={styles.sectionTitle}>
          Nuevo paciente
        </Text>

        <View style={styles.infoCard}>
          <Text style={styles.mutedText}>
            La ficha del paciente se creará automáticamente
            cuando confirmes la reserva.
          </Text>
        </View>

        {fields.map((field) => (

          <View
            key={field.key}
            style={styles.section}
          >

            <Text style={styles.label}>
              {field.label}
            </Text>

            <TextInput
              style={styles.input}
              value={quickPatientForm[field.key] ?? ''}
              placeholder={field.placeholder}
              placeholderTextColor={colors.textMuted}
              maxLength={field.maxLength}
              keyboardType={field.keyboardType}
              autoCorrect={false}
              autoCapitalize={
                field.key === 'name' ||
                field.key === 'surname'
                  ? 'words'
                  : 'none'
              }
              accessibilityLabel={field.label}
              onChangeText={(value) => {
                setQuickPatientForm((previous) =>
                  previous
                    ? {
                        ...previous,
                        [field.key]: value,
                      }
                    : null
                );
              }}
            />

          </View>

        ))}

        <Pressable
          accessibilityRole="button"
          style={styles.primaryButton}
          onPress={selectQuickPatient}
        >
          <Text style={styles.primaryButtonText}>
            Seleccionar nuevo paciente
          </Text>
        </Pressable>

      </View>
    );
  }

  function renderSelector() {

    if (
      selector === 'patient' &&
      quickPatientForm
    ) {
      return renderQuickPatientForm();
    }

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

                    setQuickPatient(null);
                    setQuickPatientForm(null);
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
                        Paciente inactivo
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

            {!patientSearchLoading &&
              !patientSearchError &&
              patientSearchCompleted &&
              filteredClients.length === 0 &&
              !patientSearchHasMore && (

                <Pressable
                  accessibilityRole="button"
                  style={styles.option}
                  onPress={openQuickPatientForm}
                >

                  <Ionicons
                    name="person-add-outline"
                    size={22}
                    color={colors.primary}
                  />

                  <View style={styles.optionContent}>

                    <Text style={styles.optionTitle}>
                      Crear nuevo paciente
                    </Text>

                    <Text style={styles.mutedText}>
                      Registrar una ficha al confirmar la cita
                    </Text>

                  </View>

                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.textMuted}
                  />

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
  // FORMULARIO PRINCIPAL
  // ==================================================

  function renderForm() {

    return (
      <View style={styles.section}>

        <Text style={styles.label}>
          Paciente
        </Text>

        <Pressable
          style={styles.selector}
          accessibilityRole="button"
          disabled={busy || patientLocked}
          accessibilityState={{
            disabled: busy || patientLocked,
          }}
          onPress={() => {
            if (!patientLocked) {
              openSelector('patient');
            }
          }}
        >

          <Ionicons
            name="person-outline"
            size={20}
            color={colors.primary}
          />

          <Text style={styles.selectorText}>
            {selectedPatientName ||
              'Seleccionar paciente'}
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

        {quickPatient && (

          <View style={styles.infoCard}>
            <Text style={styles.availableText}>
              Nuevo paciente
            </Text>

            <Text style={styles.mutedText}>
              Se registrará automáticamente al confirmar
              la reserva.
            </Text>

            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={styles.option}
              onPress={() => {
                if (operationRef.current) return;

                setSearch('');
                setSelector('patient');
                setQuickPatientForm({ ...quickPatient });
              }}
            >
              <Ionicons
                name="create-outline"
                size={20}
                color={colors.primary}
              />

              <Text style={styles.optionTitle}>
                Editar datos del nuevo paciente
              </Text>
            </Pressable>

          </View>

        )}

        <Text style={styles.label}>
          Servicio
        </Text>

        <Pressable
          style={styles.selector}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => openSelector('service')}
        >

          <Ionicons
            name="medical-outline"
            size={20}
            color={colors.primary}
          />

          <Text style={styles.selectorText}>
            {selectedService?.name ??
              'Seleccionar servicio'}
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
          disabled={busy}
          minimumDateISO={todayISO}
          maximumDateISO={maximumDateISO}
        />

        <Text style={styles.label}>
          Hora disponible
        </Text>

        {loadingSlots ? (

          <ActivityIndicator
            color={colors.primary}
          />

        ) : slotError ? (

          <View style={styles.section}>

            <Text style={styles.errorText}>
              {slotError}
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setSlotVersion(
                  (previous) => previous + 1
                )
              }
              style={styles.secondaryButton}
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
                label={slot.startTime}
                selected={
                  startTime === slot.startTime
                }
                disabled={busy}
                onPress={() =>
                  setStartTime(slot.startTime)
                }
              />

            ))}

          </View>

        ) : (

          <Text style={styles.mutedText}>
            No hay horas disponibles para esta fecha.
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
              {selectedService?.priceCents != null
                ? formatPrice(selectedService.priceCents)
                : '—'}
            </Text>

          </View>

        </View>

        <Text style={styles.label}>
          Observaciones (opcional)
        </Text>

        <TextInput
          style={[
            styles.input,
            styles.notesInput,
          ]}
          value={notes}
          onChangeText={setNotes}
          editable={!busy}
          multiline
          maxLength={MAX_APPOINTMENT_NOTES_LENGTH}
          placeholder="Añadir observaciones..."
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Observaciones"
        />

        <Text style={styles.characterCount}>
          {notes.length}/{MAX_APPOINTMENT_NOTES_LENGTH}
        </Text>

        <View style={styles.recurrenceCard}>

          <View style={styles.switchRow}>

            <Ionicons
              name="repeat-outline"
              size={24}
              color={colors.primary}
            />

            <View style={styles.optionContent}>

              <Text style={styles.sectionTitle}>
                Repetir cita
              </Text>

              <Text style={styles.mutedText}>
                Programar varias sesiones
              </Text>

            </View>

            <Switch
              value={recurring}
              disabled={busy}
              onValueChange={setRecurring}
              trackColor={{
                false: colors.disabled,
                true: colors.secondaryContainer,
              }}
              thumbColor={
                recurring
                  ? colors.secondary
                  : colors.surface
              }
            />

          </View>

          {recurring && (

            <View style={styles.section}>

              <Text style={styles.label}>
                Frecuencia
              </Text>

              <View style={styles.chips}>

                {APPOINTMENT_RECURRENCE_INTERVALS.map(
                  (interval) => (

                    <Chip
                      key={interval}
                      label={
                        interval === 1
                          ? 'Cada semana'
                          : `Cada ${interval} semanas`
                      }
                      selected={
                        intervalWeeks === interval
                      }
                      disabled={busy}
                      onPress={() =>
                        setIntervalWeeks(interval)
                      }
                    />

                  )
                )}

              </View>

              <Text style={styles.label}>
                Finalizar repetición
              </Text>

              <View style={styles.chips}>

                <Chip
                  label="Por sesiones"
                  selected={endType === 'count'}
                  disabled={busy}
                  onPress={() =>
                    setEndType('count')
                  }
                />

                <Chip
                  label="Por fecha"
                  selected={endType === 'date'}
                  disabled={busy}
                  onPress={() =>
                    setEndType('date')
                  }
                />

              </View>

              {endType === 'count' ? (

                <>

                  <Text style={styles.label}>
                    Número total de sesiones
                  </Text>

                  <TextInput
                    style={styles.input}
                    value={count}
                    onChangeText={setCount}
                    editable={!busy}
                    keyboardType="number-pad"
                    maxLength={2}
                    accessibilityLabel="Número de sesiones"
                  />

                  <Text style={styles.mutedText}>
                    Entre 2 y 52, incluyendo la primera cita.
                  </Text>

                </>

              ) : (

                <DatePicker
                  label="Última fecha permitida"
                  value={endDateISO}
                  onChange={setEndDateISO}
                  disabled={busy}
                  minimumDateISO={dateISO}
                  maximumDateISO={maximumDateISO}
                />

              )}

            </View>

          )}

        </View>

      </View>
    );
  }

  // ==================================================
  // PREVISUALIZACIÓN
  // ==================================================

  function renderPreview() {

    if (!preview) {
      return null;
    }

    const { response } = preview;

    return (
      <View style={styles.section}>

        <Text style={styles.sectionTitle}>
          Confirmar reserva
        </Text>

        <View style={styles.infoCard}>

          <Text style={styles.optionTitle}>
            {selectedPatientName}
          </Text>

          {preview.input.newClient && (
            <Text style={styles.availableText}>
              Se creará una nueva ficha de paciente
            </Text>
          )}

          <Text style={styles.mutedText}>
            {response.serviceName} · 60 minutos
          </Text>

          <Text style={styles.infoValue}>
            {formatPrice(response.priceCents)}
            {' por sesión'}
          </Text>

        </View>

        <View style={styles.summaryRow}>

          <SummaryCounter
            value={response.summary.total}
            label="Solicitadas"
          />

          <SummaryCounter
            value={response.summary.available}
            label="Disponibles"
          />

          <SummaryCounter
            value={response.summary.conflicts}
            label="Conflictos"
          />

        </View>

        {response.occurrences.map((item) => (

          <View
            key={`${item.dateISO}-${item.startTime}`}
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
              size={23}
              color={
                item.available
                  ? colors.secondary
                  : colors.error
              }
            />

            <View style={styles.optionContent}>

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

            </View>

          </View>

        ))}

        <View style={styles.infoCard}>

          <View style={styles.infoRow}>

            <Text style={styles.infoLabel}>
              Total de citas disponibles
            </Text>

            <Text style={styles.infoValue}>
              {formatPrice(
                response.priceCents *
                response.summary.available
              )}
            </Text>

          </View>

        </View>

        {response.summary.conflicts > 0 && (

          <View style={styles.warningCard}>

            <Text style={styles.warningText}>
              {response.summary.available > 0
                ? 'Puedes guardar únicamente las citas disponibles o modificar la reserva.'
                : 'No hay citas disponibles. Modifica la fecha, la hora o la frecuencia.'}
            </Text>

          </View>

        )}

        {uncertainSave && (

          <View style={styles.warningCard}>

            <Text style={styles.warningText}>
              No se ha podido confirmar el resultado
              del guardado. Reintenta la misma operación
              para evitar duplicados.
            </Text>

          </View>

        )}

      </View>
    );
  }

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
                  : preview
                    ? 'Confirmar citas'
                    : 'Nueva cita'}
              </Text>

              <Text style={styles.mutedText}>
                Gestiona las reservas del centro
              </Text>

            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              disabled={busy}
              onPress={requestClose}
              style={styles.closeButton}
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
            contentContainerStyle={
              styles.scrollContent
            }
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >

            {loading ? (

              <View style={styles.loading}>

                <ActivityIndicator
                  size="large"
                  color={colors.primary}
                />

                <Text style={styles.mutedText}>
                  Cargando servicios...
                </Text>

              </View>

            ) : loadError ? (

              <View style={styles.section}>

                <Text style={styles.errorText}>
                  {loadError}
                </Text>

                <Pressable
                  accessibilityRole="button"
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

            ) : preview ? (

              renderPreview()

            ) : (

              renderForm()

            )}

            {error && (

              <View
                accessibilityLiveRegion="polite"
                style={styles.warningCard}
              >

                <Text style={styles.errorText}>
                  {error}
                </Text>

              </View>

            )}

          </ScrollView>

          <View style={styles.actions}>

            {selector ? (

              <Pressable
                accessibilityRole="button"
                style={styles.secondaryButton}
                onPress={() => {

                  if (quickPatientForm) {
                    setQuickPatientForm(null);
                    return;
                  }

                  setSelector(null);
                  setSearch('');
                }}
              >

                <Text style={styles.secondaryButtonText}>
                  Volver
                </Text>

              </Pressable>

            ) : (

              <>

                <Pressable
                  accessibilityRole="button"
                  disabled={busy || uncertainSave}
                  onPress={
                    preview
                      ? modifyReservation
                      : requestClose
                  }
                  style={[
                    styles.secondaryButton,

                    (busy || uncertainSave) &&
                      styles.disabledButton,
                  ]}
                >

                  <Text style={styles.secondaryButtonText}>
                    {preview
                      ? 'Modificar'
                      : 'Cancelar'}
                  </Text>

                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={
                    preview
                      ? busy ||
                        preview.response.summary.available === 0
                      : !canPreview
                  }
                  onPress={
                    preview
                      ? confirmCreation
                      : checkAvailability
                  }
                  style={[
                    styles.primaryButton,

                    (
                      preview
                        ? busy ||
                          preview.response.summary.available === 0
                        : !canPreview
                    ) && styles.disabledButton,
                  ]}
                >

                  {busy ? (

                    <ActivityIndicator
                      color={colors.onPrimary}
                    />

                  ) : (

                    <Text style={styles.primaryButtonText}>

                      {uncertainSave
                        ? 'Reintentar guardado'
                        : preview
                          ? preview.response.summary.conflicts > 0
                            ? `Guardar ${preview.response.summary.available} disponibles`
                            : preview.response.summary.total === 1
                              ? 'Crear cita'
                              : `Crear ${preview.response.summary.total} citas`
                          : 'Comprobar disponibilidad'}

                    </Text>

                  )}

                </Pressable>

              </>

            )}

          </View>

        </View>

      </KeyboardAvoidingView>

    </Modal>
  );
}

// ==================================================
// COMPONENTES AUXILIARES
// ==================================================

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

function SummaryCounter({
  value,
  label,
}: {
  value: number;
  label: string;
}) {

  return (
    <View style={styles.summaryCounter}>

      <Text style={styles.summaryValue}>
        {value}
      </Text>

      <Text style={styles.mutedText}>
        {label}
      </Text>

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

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
