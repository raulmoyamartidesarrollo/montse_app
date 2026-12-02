import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { colors } from '../../../theme/colors';

import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TIMEZONE,
} from '../../../types/centerAppointments';

import type {
  AppointmentStatus,
  FullCenterAppointment,
} from '../../../types/centerAppointments';

import {
  setCenterAppointmentStatus,
  deleteCenterAppointment,
} from '../../../services/centerAppointments';

import {
  formatCenterDate,
  getCenterTodayISO,
  addDaysToDateISO,
} from '../../../utils/centerScheduleDates';

import {
  AGENDA_STATUS_COLORS,
} from './AgendaAppointmentCard';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  appointment: FullCenterAppointment;
  onClose: () => void;
  onEdit: (appointment: FullCenterAppointment) => void;
  onChanged: () => void;
};

type ActionIcon = keyof typeof Ionicons.glyphMap;

// ==================================================
// UTILIDADES
// ==================================================

function formatPrice(priceCents: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
  }).format(priceCents / 100);
}

function getCurrentTime(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: APPOINTMENT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'No se ha podido completar la operación.';
}

// ==================================================
// COMPONENTE PRINCIPAL
// ==================================================

export default function AppointmentDetailModal({
  appointment,
  onClose,
  onEdit,
  onChanged,
}: Props) {

  const insets = useSafeAreaInsets();

  const mountedRef = useRef(true);
  const operationRef = useRef(false);
  const foregroundRef = useRef(
    AppState.currentState === 'active'
  );

  const [busy, setBusy] = useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [now, setNow] =
    useState(() => new Date());

  // Actualizar las acciones disponibles según la hora.

  useEffect(() => {

    mountedRef.current = true;

    const timer = setInterval(() => {
      setNow(new Date());
    }, 15000);

    const subscription = AppState.addEventListener(
      'change',
      (state) => {

        foregroundRef.current = state === 'active';

        if (state !== 'active') {

          // No conservar abierto un detalle privado
          // al abandonar la aplicación.

          onClose();

        } else {
          setNow(new Date());
        }
      }
    );

    return () => {
      mountedRef.current = false;
      clearInterval(timer);
      subscription.remove();
    };

  }, [onClose]);

  // ==================================================
  // PERMISOS SEGÚN ESTADO Y HORARIO
  // ==================================================

  const todayISO = getCenterTodayISO(now);

  const currentTime = getCurrentTime();

  const hasStarted =
    appointment.dateISO < todayISO ||
    (
      appointment.dateISO === todayISO &&
      appointment.startTime <= currentTime
    );

  const hasEnded =
    appointment.dateISO < todayISO ||
    (
      appointment.dateISO === todayISO &&
      appointment.endTime <= currentTime
    );

  const hasClinicalLinks =
    appointment.clinicalEpisodeId !== null ||
    appointment.clinicalSessionId !== null;

  const canEdit =
    !appointment.deleted &&
    appointment.dateISO >= todayISO &&
    appointment.dateISO <= addDaysToDateISO(todayISO, 365) &&
    (
      appointment.status === 'pending' ||
      appointment.status === 'confirmed'
    );

  const canConfirm =
    !appointment.deleted &&
    appointment.status === 'pending';

  const canStart =
    !appointment.deleted &&
    appointment.status === 'confirmed' &&
    hasStarted;

  const canComplete =
    !appointment.deleted &&
    hasStarted &&
    (
      appointment.status === 'confirmed' ||
      appointment.status === 'in_progress'
    );

  const canCancel =
    !appointment.deleted &&
    (
      appointment.status === 'pending' ||
      appointment.status === 'confirmed'
    );

  const canMarkNoShow =
    !appointment.deleted &&
    appointment.status === 'confirmed' &&
    hasEnded;

  const canDelete =
    !appointment.deleted &&
    !hasClinicalLinks &&
    (
      appointment.status === 'pending' ||
      appointment.status === 'confirmed' ||
      appointment.status === 'cancelled'
    );

  const statusColors =
    AGENDA_STATUS_COLORS[appointment.status];

  // ==================================================
  // CERRAR PANEL
  // ==================================================

  function requestClose() {

    if (operationRef.current) {
      return;
    }

    onClose();
  }

  // ==================================================
  // EJECUTAR OPERACIÓN
  // ==================================================

  async function executeOperation(
    operation: () => Promise<unknown>
  ) {

    if (
      operationRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    operationRef.current = true;

    setBusy(true);
    setError(null);

    try {

      await operation();

    } catch (operationError) {

      if (mountedRef.current) {
        setError(
          getErrorMessage(operationError)
        );
      }

      return;

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setBusy(false);
      }
    }

    // Actualizar la agenda incluso si el modal
    // se cerró al pasar a segundo plano.

    onChanged();
  }

  // ==================================================
  // CAMBIAR ESTADO
  // ==================================================

  function requestStatusChange(
    status: AppointmentStatus,
    title: string,
    message: string,
    destructive = false
  ) {

    if (operationRef.current) {
      return;
    }

    Alert.alert(
      title,
      message,
      [
        {
          text: 'Volver',
          style: 'cancel',
        },
        {
          text: 'Confirmar',
          style: destructive
            ? 'destructive'
            : 'default',

          onPress: () => {

            void executeOperation(() =>
              setCenterAppointmentStatus({
                appointmentId: appointment.id,
                status,
              })
            );

          },
        },
      ]
    );
  }

  // ==================================================
  // ELIMINAR CITA
  // ==================================================

  function requestDelete() {

    if (
      !canDelete ||
      operationRef.current
    ) {
      return;
    }

    Alert.alert(
      'Eliminar cita',
      'La cita desaparecerá de la agenda. Se conservará su registro interno de auditoría.',
      [
        {
          text: 'Volver',
          style: 'cancel',
        },
        {
          text: 'Eliminar',
          style: 'destructive',

          onPress: () => {

            void executeOperation(() =>
              deleteCenterAppointment({
                appointmentId: appointment.id,
              })
            );

          },
        },
      ]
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

      <View style={styles.overlay}>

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

            <View style={styles.flex}>

              <Text style={styles.title}>
                Detalle de cita
              </Text>

              <Text style={styles.mutedText}>
                Información y gestión de la reserva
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
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >

            {/* PACIENTE Y ESTADO */}

            <View style={styles.patientCard}>

              <View style={styles.patientIcon}>

                <Ionicons
                  name="person-outline"
                  size={28}
                  color={colors.primary}
                />

              </View>

              <View style={styles.flex}>

                <Text style={styles.patientName}>
                  {appointment.patientName}
                </Text>

                <Text style={styles.mutedText}>
                  {appointment.serviceName}
                </Text>

                <View
                  style={[
                    styles.badge,
                    {
                      backgroundColor:
                        statusColors?.background ??
                        colors.surfaceMuted,
                    },
                  ]}
                >

                  <Text
                    style={[
                      styles.badgeText,
                      {
                        color:
                          statusColors?.text ??
                          colors.text,
                      },
                    ]}
                  >

                    {APPOINTMENT_STATUS_LABELS[
                      appointment.status
                    ]}

                  </Text>

                </View>

              </View>

            </View>

            {/* INFORMACIÓN DE LA RESERVA */}

            <View style={styles.infoCard}>

              <InfoRow
                icon="calendar-outline"
                label="Fecha"
                value={formatCenterDate(
                  appointment.dateISO
                )}
              />

              <InfoRow
                icon="time-outline"
                label="Horario"
                value={
                  `${appointment.startTime} – ` +
                  appointment.endTime
                }
              />

              <InfoRow
                icon="hourglass-outline"
                label="Duración"
                value={
                  `${appointment.durationMinutes} minutos`
                }
              />

              <InfoRow
                icon="pricetag-outline"
                label="Precio"
                value={formatPrice(
                  appointment.priceCents
                )}
              />

              <InfoRow
                icon="person-circle-outline"
                label="Origen"
                value={
                  appointment.source === 'admin'
                    ? 'Administración'
                    : 'Paciente'
                }
              />

            </View>

            {/* RECURRENCIA */}

            {appointment.recurrenceId !== null && (

              <View style={styles.noticeCard}>

                <Ionicons
                  name="repeat-outline"
                  size={23}
                  color={colors.secondary}
                />

                <View style={styles.flex}>

                  <Text style={styles.sectionTitle}>
                    Cita recurrente
                  </Text>

                  <Text style={styles.mutedText}>
                    Esta cita pertenece a una serie
                    de sesiones programadas.
                  </Text>

                </View>

              </View>

            )}

            {/* OBSERVACIONES */}

            <View style={styles.infoCard}>

              <Text style={styles.sectionTitle}>
                Observaciones
              </Text>

              <Text style={styles.notesText}>
                {appointment.notes.trim() ||
                  'Sin observaciones.'}
              </Text>

            </View>

            {/* VINCULACIÓN CLÍNICA */}

            {hasClinicalLinks && (

              <View style={styles.noticeCard}>

                <Ionicons
                  name="shield-checkmark-outline"
                  size={23}
                  color={colors.secondary}
                />

                <View style={styles.flex}>

                  <Text style={styles.sectionTitle}>
                    Historial clínico vinculado
                  </Text>

                  <Text style={styles.mutedText}>
                    Esta cita está protegida frente
                    a la eliminación.
                  </Text>

                </View>

              </View>

            )}

            {/* ACCIONES */}

            <Text style={styles.sectionTitle}>
              Gestionar cita
            </Text>

            <View style={styles.actionList}>

              {canEdit && (

                <ActionButton
                  icon="create-outline"
                  label="Editar cita"
                  disabled={busy}
                  onPress={() => {

                    if (
                      !operationRef.current &&
                      foregroundRef.current
                    ) {
                      onEdit(appointment);
                    }

                  }}
                />

              )}

              {canConfirm && (

                <ActionButton
                  icon="checkmark-circle-outline"
                  label="Confirmar cita"
                  disabled={busy}
                  onPress={() =>
                    requestStatusChange(
                      'confirmed',
                      'Confirmar cita',
                      '¿Quieres confirmar esta reserva?'
                    )
                  }
                />

              )}

              {canStart && (

                <ActionButton
                  icon="play-circle-outline"
                  label="Iniciar sesión"
                  disabled={busy}
                  onPress={() =>
                    requestStatusChange(
                      'in_progress',
                      'Iniciar sesión',
                      'La cita pasará al estado En curso.'
                    )
                  }
                />

              )}

              {canComplete && (

                <ActionButton
                  icon="checkmark-done-outline"
                  label="Finalizar cita"
                  disabled={busy}
                  onPress={() =>
                    requestStatusChange(
                      'completed',
                      'Finalizar cita',
                      'La cita quedará registrada como finalizada.'
                    )
                  }
                />

              )}

              {canMarkNoShow && (

                <ActionButton
                  icon="person-remove-outline"
                  label="Marcar como no presentado"
                  disabled={busy}
                  onPress={() =>
                    requestStatusChange(
                      'no_show',
                      'Paciente no presentado',
                      '¿Confirmas que el paciente no ha acudido a la cita?'
                    )
                  }
                />

              )}

              {canCancel && (

                <ActionButton
                  icon="close-circle-outline"
                  label="Cancelar cita"
                  destructive
                  disabled={busy}
                  onPress={() =>
                    requestStatusChange(
                      'cancelled',
                      'Cancelar cita',
                      'Se cancelará la reserva y se liberará su horario si todavía es reservable.',
                      true
                    )
                  }
                />

              )}

              {canDelete && (

                <ActionButton
                  icon="trash-outline"
                  label="Eliminar cita"
                  destructive
                  disabled={busy}
                  onPress={requestDelete}
                />

              )}

              {!canEdit &&
                !canConfirm &&
                !canStart &&
                !canComplete &&
                !canMarkNoShow &&
                !canCancel &&
                !canDelete && (

                  <Text style={styles.mutedText}>
                    No hay acciones disponibles
                    para el estado actual.
                  </Text>

              )}

            </View>

            {busy && (

              <ActivityIndicator
                color={colors.primary}
                size="large"
              />

            )}

            {error && (

              <View style={styles.errorCard}>

                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.errorText}
                >
                  {error}
                </Text>

              </View>

            )}

          </ScrollView>

          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={requestClose}
            style={[
              styles.closeFooter,
              busy && styles.disabled,
            ]}
          >

            <Text style={styles.closeFooterText}>
              Cerrar
            </Text>

          </Pressable>

        </View>

      </View>

    </Modal>
  );
}

// ==================================================
// COMPONENTES AUXILIARES
// ==================================================

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: ActionIcon;
  label: string;
  value: string;
}) {

  return (
    <View style={styles.infoRow}>

      <Ionicons
        name={icon}
        size={21}
        color={colors.primary}
      />

      <View style={styles.flex}>

        <Text style={styles.infoLabel}>
          {label}
        </Text>

        <Text style={styles.infoValue}>
          {value}
        </Text>

      </View>

    </View>
  );
}

function ActionButton({
  icon,
  label,
  disabled,
  destructive = false,
  onPress,
}: {
  icon: ActionIcon;
  label: string;
  disabled: boolean;
  destructive?: boolean;
  onPress: () => void;
}) {

  const color = destructive
    ? colors.error
    : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        disabled && styles.disabled,
      ]}
    >

      <Ionicons
        name={icon}
        size={23}
        color={color}
      />

      <Text
        style={[
          styles.actionLabel,
          { color },
        ]}
      >
        {label}
      </Text>

      <Ionicons
        name="chevron-forward"
        size={17}
        color={colors.textMuted}
      />

    </Pressable>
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

  flex: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 24,
    color: colors.text,
  },

  mutedText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },

  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scroll: {
    flexShrink: 1,
  },

  content: {
    gap: 16,
    paddingBottom: 24,
  },

  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 18,
  },

  patientIcon: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  patientName: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 17,
    color: colors.text,
  },

  badge: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 4,
  },

  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },

  infoCard: {
    padding: 16,
    gap: 16,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  infoLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },

  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },

  sectionTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
  },

  notesText: {
    fontSize: 13,
    lineHeight: 21,
    color: colors.textSecondary,
  },

  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: 14,
    backgroundColor: colors.secondaryContainer,
  },

  actionList: {
    gap: 8,
  },

  actionButton: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  actionLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },

  errorCard: {
    backgroundColor: colors.errorContainer,
    borderRadius: 12,
    padding: 14,
  },

  errorText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.error,
  },

  closeFooter: {
    minHeight: 50,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },

  closeFooterText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  disabled: {
    opacity: 0.45,
  },

});
