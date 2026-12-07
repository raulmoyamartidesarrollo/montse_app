import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import {
  APPOINTMENT_STATUS_LABELS,
  DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
} from '../../../types/centerAppointments';

import type {
  FullCenterAppointment,
  PatientAppointmentCursor,
  PatientAppointmentView,
} from '../../../types/centerAppointments';

import {
  getPatientAppointments,
} from '../../../services/centerAppointments';

import {
  AGENDA_STATUS_COLORS,
} from '../agenda/AgendaAppointmentCard';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  clientId: string;

  revision?: number;

  onAppointmentPress?: (
    appointment: FullCenterAppointment
  ) => void;

  onCreateAppointment?: () => void;
};

type ContentProps = Props & {
  view: PatientAppointmentView;
};

// ==================================================
// FORMATEAR FECHA
// ==================================================

function formatAppointmentDate(
  dateISO: string
): string {

  const date = new Date(
    `${dateISO}T12:00:00Z`
  );

  return new Intl.DateTimeFormat(
    'es-ES',
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Madrid',
    }
  ).format(date);
}

// ==================================================
// TARJETA DE CITA
// ==================================================

function PatientAppointmentCard({
  appointment,
  onPress,
}: {
  appointment: FullCenterAppointment;

  onPress?: (
    appointment: FullCenterAppointment
  ) => void;
}) {

  const palette =
    AGENDA_STATUS_COLORS[appointment.status];

  const usage =
    appointment.sessionPackageUsage;

  const hasClinicalLinks =
    appointment.clinicalEpisodeId !== null ||
    appointment.clinicalSessionId !== null;

  return (
    <Pressable
      disabled={!onPress}
      accessibilityRole={
        onPress ? 'button' : undefined
      }
      accessibilityLabel={
        `${formatAppointmentDate(appointment.dateISO)}, ` +
        `${appointment.startTime}, ` +
        `${appointment.serviceName}, ` +
        APPOINTMENT_STATUS_LABELS[appointment.status]
      }
      onPress={() => onPress?.(appointment)}
      style={({ pressed }) => [
        styles.appointmentCard,
        {
          borderLeftColor: palette.accent,
        },
        pressed && styles.pressed,
      ]}
    >

      <View style={styles.appointmentContent}>

        <Text style={styles.appointmentDate}>
          {formatAppointmentDate(
            appointment.dateISO
          )}
        </Text>

        <View style={styles.timeRow}>

          <Ionicons
            name="time-outline"
            size={17}
            color={colors.primary}
          />

          <Text style={styles.appointmentTime}>
            {appointment.startTime}
            {' – '}
            {appointment.endTime}
          </Text>

          <Text style={styles.duration}>
            {appointment.durationMinutes} min
          </Text>

        </View>

        <Text style={styles.serviceName}>
          {appointment.serviceName}
        </Text>

        <View style={styles.badges}>

          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor:
                  palette.background,
              },
            ]}
          >

            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    palette.accent,
                },
              ]}
            />

            <Text
              style={[
                styles.statusText,
                {
                  color: palette.text,
                },
              ]}
            >
              {
                APPOINTMENT_STATUS_LABELS[
                  appointment.status
                ]
              }
            </Text>

          </View>

          {appointment.recurrenceId !== null && (
            <View style={styles.infoBadge}>

              <Ionicons
                name="repeat-outline"
                size={14}
                color={colors.textSecondary}
              />

              <Text style={styles.infoText}>
                Recurrente
              </Text>

            </View>
          )}

          {usage !== null && (
            <View style={styles.infoBadge}>

              <Ionicons
                name="ticket-outline"
                size={14}
                color={colors.primary}
              />

              <Text style={styles.infoText}>
                {usage.refund
                  ? 'Bono devuelto'
                  : 'Sesión de bono'}
              </Text>

            </View>
          )}

          {hasClinicalLinks && (
            <View style={styles.infoBadge}>

              <Ionicons
                name="document-text-outline"
                size={14}
                color={colors.primary}
              />

              <Text style={styles.infoText}>
                Vinculación clínica
              </Text>

            </View>
          )}

        </View>

      </View>

      {onPress && (
        <Ionicons
          name="chevron-forward"
          size={19}
          color={colors.textSecondary}
        />
      )}

    </Pressable>
  );
}

// ==================================================
// CONTENIDO DE CADA VISTA
// ==================================================

function PatientAppointmentHistoryContent({
  clientId,
  view,
  onAppointmentPress,
}: ContentProps) {

  const [
    appointments,
    setAppointments,
  ] = useState<FullCenterAppointment[]>([]);

  const [
    nextCursor,
    setNextCursor,
  ] = useState<PatientAppointmentCursor | null>(
    null
  );

  const [loaded, setLoaded] = useState(false);

  const [loading, setLoading] = useState(true);

  const [error, setError] =
    useState<string | null>(null);

  const [failedAppend, setFailedAppend] =
    useState(false);

  const mountedRef = useRef(false);

  const loadingRef = useRef(false);

  const requestRef = useRef(0);

  const appointmentsRef =
    useRef<FullCenterAppointment[]>([]);

  const cursorRef =
    useRef<PatientAppointmentCursor | null>(
      null
    );

  // ================================================
  // CONSULTAR CITAS
  // ================================================

  const loadAppointments = useCallback(
    async (append: boolean) => {

      if (
        !mountedRef.current ||
        loadingRef.current
      ) {
        return;
      }

      const cursor =
        append ? cursorRef.current : null;

      if (append && cursor === null) {
        return;
      }

      const requestId =
        ++requestRef.current;

      loadingRef.current = true;

      setLoading(true);
      setError(null);
      setFailedAppend(false);

      if (!append) {

        appointmentsRef.current = [];
        cursorRef.current = null;

        setAppointments([]);
        setNextCursor(null);
        setLoaded(false);
      }

      const isCurrentRequest = () =>
        mountedRef.current &&
        requestRef.current === requestId;

      try {

        const response =
          await getPatientAppointments({
            clientId,
            view,
            pageSize:
              DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
            ...(cursor !== null
              ? { cursor }
              : {}),
          });

        if (!isCurrentRequest()) {
          return;
        }

        const previous =
          append
            ? appointmentsRef.current
            : [];

        const existingIds = new Set(
          previous.map((item) => item.id)
        );

        if (
          response.appointments.some(
            (item) => existingIds.has(item.id)
          )
        ) {
          throw new Error(
            'Se han recibido citas duplicadas.'
          );
        }

        const updated = [
          ...previous,
          ...response.appointments,
        ];

        appointmentsRef.current = updated;

        cursorRef.current =
          response.nextCursor;

        setAppointments(updated);

        setNextCursor(
          response.nextCursor
        );

        setLoaded(true);

      } catch {

        if (!isCurrentRequest()) {
          return;
        }

        setFailedAppend(append);

        setError(
          append
            ? 'No se han podido cargar más citas.'
            : 'No se han podido consultar las citas.'
        );

      } finally {

        if (isCurrentRequest()) {

          loadingRef.current = false;

          setLoading(false);
        }
      }
    },
    [clientId, view]
  );

  // ================================================
  // CICLO DE VIDA
  // ================================================

  useEffect(() => {

    mountedRef.current = true;

    void loadAppointments(false);

    return () => {

      mountedRef.current = false;

      requestRef.current += 1;

      loadingRef.current = false;
    };

  }, [loadAppointments]);

  // ================================================
  // PRESENTACION
  // ================================================

  return (
    <View style={styles.content}>

      <Pressable
        style={styles.refreshButton}
        disabled={loading}
        accessibilityRole="button"
        accessibilityState={{
          disabled: loading,
        }}
        onPress={() =>
          void loadAppointments(false)
        }
      >

        <Ionicons
          name="refresh-outline"
          size={17}
          color={
            loading
              ? colors.textMuted
              : colors.primary
          }
        />

        <Text
          style={[
            styles.actionText,
            loading && styles.disabledText,
          ]}
        >
          Actualizar citas
        </Text>

      </Pressable>

      {appointments.map((appointment) => (

        <PatientAppointmentCard
          key={appointment.id}
          appointment={appointment}
          onPress={onAppointmentPress}
        />

      ))}

      {loading && (
        <View style={styles.messageContainer}>

          <ActivityIndicator
            size="small"
            color={colors.primary}
          />

          <Text style={styles.message}>
            Consultando citas...
          </Text>

        </View>
      )}

      {error && !loading && (
        <View style={styles.messageContainer}>

          <Text style={styles.error}>
            {error}
          </Text>

          <Pressable
            style={styles.actionButton}
            accessibilityRole="button"
            onPress={() =>
              void loadAppointments(failedAppend)
            }
          >

            <Text style={styles.actionText}>
              Reintentar
            </Text>

          </Pressable>

          {failedAppend && (
            <Pressable
              style={styles.actionButton}
              accessibilityRole="button"
              onPress={() =>
                void loadAppointments(false)
              }
            >

              <Text style={styles.actionText}>
                Actualizar desde el principio
              </Text>

            </Pressable>
          )}

        </View>
      )}

      {loaded &&
        !loading &&
        !error &&
        appointments.length === 0 &&
        nextCursor === null && (

          <View style={styles.messageContainer}>

            <Ionicons
              name="calendar-outline"
              size={32}
              color={colors.textMuted}
            />

            <Text style={styles.message}>
              {view === 'upcoming'
                ? 'El paciente no tiene próximas citas.'
                : 'El paciente todavía no tiene historial de citas.'}
            </Text>

          </View>

      )}

      {loaded &&
        !loading &&
        !error &&
        appointments.length === 0 &&
        nextCursor !== null && (

          <View style={styles.messageContainer}>

            <Text style={styles.message}>
              Hay más citas pendientes de consultar.
            </Text>

          </View>

      )}

      {!loading &&
        !error &&
        nextCursor !== null && (

          <Pressable
            style={styles.actionButton}
            accessibilityRole="button"
            onPress={() =>
              void loadAppointments(true)
            }
          >

            <Text style={styles.actionText}>
              Cargar más citas
            </Text>

            <Ionicons
              name="chevron-down"
              size={17}
              color={colors.primary}
            />

          </Pressable>

      )}

      {loaded &&
        !loading &&
        !error &&
        appointments.length > 0 &&
        nextCursor === null && (

          <Text style={styles.endMessage}>
            No hay más citas
          </Text>

      )}

    </View>
  );
}

// ==================================================
// SELECTOR DE VISTA
// ==================================================

function PatientAppointmentHistoryPanel(
  props: Props
) {

  const [view, setView] =
    useState<PatientAppointmentView>(
      'upcoming'
    );

  const tabs: Array<{
    value: PatientAppointmentView;
    label: string;
  }> = [
    {
      value: 'upcoming',
      label: 'Próximas citas',
    },
    {
      value: 'history',
      label: 'Historial',
    },
  ];

  return (
    <View style={styles.container}>

      <View style={styles.header}>

        <View style={styles.headerIcon}>

          <Ionicons
            name="calendar-outline"
            size={24}
            color={colors.primary}
          />

        </View>

        <View style={styles.headerContent}>

          <Text style={styles.title}>
            Citas del paciente
          </Text>

          <Text style={styles.subtitle}>
            Próximas citas e historial de reservas
          </Text>

        </View>

      </View>

      <View style={styles.tabs}>

        {tabs.map((tab) => {

          const selected =
            view === tab.value;

          return (
            <Pressable
              key={tab.value}
              accessibilityRole="tab"
              accessibilityState={{
                selected,
              }}
              onPress={() =>
                setView(tab.value)
              }
              style={[
                styles.tab,
                selected && styles.selectedTab,
              ]}
            >

              <Text
                style={[
                  styles.tabText,
                  selected &&
                    styles.selectedTabText,
                ]}
              >
                {tab.label}
              </Text>

            </Pressable>
          );
        })}

      </View>

      <PatientAppointmentHistoryContent
        key={`${view}:${props.revision ?? 0}`}
        {...props}
        view={view}
      />

      {props.onCreateAppointment && (
        <Pressable
          style={styles.createButton}
          accessibilityRole="button"
          onPress={props.onCreateAppointment}
        >

          <Ionicons
            name="add-circle-outline"
            size={20}
            color={colors.primary}
          />

          <Text style={styles.actionText}>
            Nueva cita
          </Text>

        </Pressable>
      )}

    </View>
  );
}

// ==================================================
// AISLAR ESTADO POR PACIENTE
// ==================================================

export default function PatientAppointmentHistory(
  props: Props
) {

  return (
    <PatientAppointmentHistoryPanel
      key={props.clientId}
      {...props}
    />
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 18,
    overflow: 'hidden',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
  },

  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerContent: {
    flex: 1,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
  },

  subtitle: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },

  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 4,
    marginHorizontal: 14,
    gap: 4,
  },

  tab: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },

  selectedTab: {
    backgroundColor: colors.surface,
  },

  tabText: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  selectedTabText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    color: colors.primary,
  },

  content: {
    paddingHorizontal: 14,
    paddingBottom: 16,
  },

  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    paddingVertical: 14,
  },

  appointmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 13,
    borderLeftWidth: 4,
    padding: 13,
    marginBottom: 10,
    gap: 8,
  },

  appointmentContent: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },

  appointmentDate: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },

  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },

  appointmentTime: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },

  duration: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textMuted,
  },

  serviceName: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 13,
    color: colors.text,
  },

  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 5,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },

  statusText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 10,
  },

  infoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 5,
    gap: 4,
  },

  infoText: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
    color: colors.textSecondary,
  },

  messageContainer: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 10,
  },

  message: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  error: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.error,
    textAlign: 'center',
  },

  actionButton: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 11,
    paddingVertical: 13,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  actionText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.primary,
  },

  disabledText: {
    color: colors.textMuted,
  },

  endMessage: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    paddingTop: 12,
  },

  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    padding: 16,
  },

  pressed: {
    opacity: 0.75,
  },

});
