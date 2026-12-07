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
  TextInput,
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
  getPatientSessionPackages,
  refundAppointmentSessionPackage,
} from '../../../services/sessionPackages';

import {
  formatCenterDate,
  getCenterTodayISO,
  addDaysToDateISO,
} from '../../../utils/centerScheduleDates';

import {
  AGENDA_STATUS_COLORS,
} from './AgendaAppointmentCard';

import {
  resolveAppointmentClinicalAction,
  type AppointmentClinicalAction,
} from '../../../utils/appointmentClinicalAction';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  appointment: FullCenterAppointment;
  onClose: () => void;
  onEdit: (appointment: FullCenterAppointment) => void;
  onChanged: () => void;
  onClinicalAction?: (
    action: Exclude<
      AppointmentClinicalAction,
      { type: 'unavailable' }
    >
  ) => void;
};

type ActionIcon = keyof typeof Ionicons.glyphMap;

type PackageDecisionStatus =
  | 'completed'
  | 'cancelled'
  | 'no_show';

type PackageDecision = {
  status: PackageDecisionStatus;
  title: string;
  message: string;
  remainingSessions: number | null;
  loading: boolean;
  error: string | null;
};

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
  onClinicalAction,
}: Props) {

  const insets = useSafeAreaInsets();

  const mountedRef = useRef(true);
  const operationRef = useRef(false);
  const foregroundRef = useRef(
    AppState.currentState === 'active'
  );

  const [busy, setBusy] = useState(false);

  const packageDecisionRef =
    useRef(false);

  const packageRequestRef =
    useRef(0);

  const [packageDecision, setPackageDecision] =
    useState<PackageDecision | null>(null);

  const refundDecisionRef = useRef(false);

  const [refundDecision, setRefundDecision] =
    useState(false);

  const [refundReason, setRefundReason] =
    useState('');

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

  const clinicalAction =
    resolveAppointmentClinicalAction(appointment);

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

  const packageUsage =
    appointment.sessionPackageUsage;

  const packageRefund =
    packageUsage?.refund ?? null;

  const hasPackageUsage =
    packageUsage != null;

  const canRefundPackage =
    !appointment.deleted &&
    packageUsage != null &&
    packageRefund === null &&
    (
      appointment.status === 'completed' ||
      appointment.status === 'cancelled' ||
      appointment.status === 'no_show'
    );

  const canDelete =
    !appointment.deleted &&
    !hasClinicalLinks &&
    !hasPackageUsage &&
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

  function closePackageDecision() {

    packageRequestRef.current += 1;
    packageDecisionRef.current = false;

    setPackageDecision(null);
    setError(null);
  }

  function closeRefundDecision() {

    if (operationRef.current) {
      return;
    }

    refundDecisionRef.current = false;

    setRefundDecision(false);
    setRefundReason('');
    setError(null);
  }

  function requestClose() {

    if (operationRef.current) {
      return;
    }

    if (packageDecisionRef.current) {
      closePackageDecision();
      return;
    }

    if (refundDecisionRef.current) {
      closeRefundDecision();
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

  async function loadPackageDecision(
    status: PackageDecisionStatus,
    title: string,
    message: string
  ) {

    if (
      operationRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    packageDecisionRef.current = true;

    const requestId =
      ++packageRequestRef.current;

    setError(null);

    setPackageDecision({
      status,
      title,
      message,
      remainingSessions: null,
      loading: true,
      error: null,
    });

    try {

      const result =
        await getPatientSessionPackages(
          appointment.clientId
        );

      if (
        !mountedRef.current ||
        !foregroundRef.current ||
        requestId !== packageRequestRef.current
      ) {
        return;
      }

      setPackageDecision({
        status,
        title,
        message,
        remainingSessions:
          result.summary.remainingSessions,
        loading: false,
        error: null,
      });

    } catch (packageError) {

      if (
        !mountedRef.current ||
        !foregroundRef.current ||
        requestId !== packageRequestRef.current
      ) {
        return;
      }

      setPackageDecision({
        status,
        title,
        message,
        remainingSessions: null,
        loading: false,
        error: getErrorMessage(packageError),
      });
    }
  }

  function confirmPackageDecision(
    consumeSessionPackage: boolean
  ) {

    if (
      !packageDecision ||
      !packageDecisionRef.current ||
      packageDecision.loading ||
      operationRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    if (
      consumeSessionPackage &&
      (
        packageDecision.error !== null ||
        packageDecision.remainingSessions === null ||
        packageDecision.remainingSessions <= 0
      )
    ) {
      return;
    }

    const status = packageDecision.status;

    const allowed =
      (status === 'completed' && canComplete) ||
      (status === 'cancelled' && canCancel) ||
      (status === 'no_show' && canMarkNoShow);

    if (!allowed) {
      setError(
        'Esta acción ya no está disponible para la cita.'
      );
      return;
    }

    void executeOperation(() =>
      setCenterAppointmentStatus({
        appointmentId: appointment.id,
        status,
        expectedVersion: appointment.version,
        consumeSessionPackage,
      })
    );
  }

  function requestStatusChange(
    status: AppointmentStatus,
    title: string,
    message: string,
    destructive = false
  ) {

    if (
      operationRef.current ||
      packageDecisionRef.current ||
      refundDecisionRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    if (
      status === 'completed' ||
      status === 'cancelled' ||
      status === 'no_show'
    ) {

      void loadPackageDecision(
        status,
        title,
        message
      );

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
                expectedVersion: appointment.version,
              })
            );

          },
        },
      ]
    );
  }

  // ==================================================
  // DEVOLVER SESION AL BONO
  // ==================================================

  function requestPackageRefund() {

    if (
      !canRefundPackage ||
      operationRef.current ||
      packageDecisionRef.current ||
      refundDecisionRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    refundDecisionRef.current = true;

    setRefundReason('');
    setError(null);
    setRefundDecision(true);
  }

  function confirmPackageRefund() {

    if (
      !canRefundPackage ||
      !packageUsage ||
      !refundDecisionRef.current ||
      operationRef.current ||
      !mountedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    const reason = refundReason.trim();

    if (
      reason.length === 0 ||
      reason.length > 300
    ) {

      setError(
        'Introduce un motivo de devolución válido.'
      );

      return;
    }

    void executeOperation(() =>
      refundAppointmentSessionPackage({
        appointmentId: appointment.id,

        expectedVersion: appointment.version,

        expectedMovementId:
          packageUsage.movementId,

        reason,
      })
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
            keyboardShouldPersistTaps="handled"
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

            {/* CONSUMO Y DEVOLUCION DE BONO */}

            {packageUsage && (

              <View style={styles.packageDecisionCard}>

                <View style={styles.noticeCard}>

                  <Ionicons
                    name={
                      packageRefund
                        ? 'refresh-circle-outline'
                        : 'checkmark-circle-outline'
                    }
                    size={25}
                    color={colors.secondary}
                  />

                  <View style={styles.flex}>

                    <Text style={styles.sectionTitle}>
                      {packageRefund
                        ? 'Sesión devuelta al bono'
                        : 'Sesión descontada del bono'}
                    </Text>

                    <Text style={styles.mutedText}>
                      {packageRefund
                        ? 'Se ha recuperado una sesión en el bono original del paciente.'
                        : 'Esta cita tiene una sesión de bono consumida.'}
                    </Text>

                  </View>

                </View>

                <InfoRow
                  icon="calendar-outline"
                  label="Fecha de consumo"
                  value={
                    new Date(
                      packageUsage.consumedAt
                    ).toLocaleString('es-ES', {
                      timeZone: APPOINTMENT_TIMEZONE,
                    })
                  }
                />

                {packageRefund && (

                  <>

                    <InfoRow
                      icon="calendar-outline"
                      label="Fecha de devolución"
                      value={
                        new Date(
                          packageRefund.refundedAt
                        ).toLocaleString('es-ES', {
                          timeZone: APPOINTMENT_TIMEZONE,
                        })
                      }
                    />

                    <View style={styles.flex}>

                      <Text style={styles.infoLabel}>
                        Motivo de la devolución
                      </Text>

                      <Text style={styles.notesText}>
                        {packageRefund.reason}
                      </Text>

                    </View>

                  </>

                )}

                <Text style={styles.mutedText}>
                  Esta cita conserva su historial de
                  movimientos del bono y está protegida
                  frente a la eliminación.
                </Text>

                {canRefundPackage &&
                  !refundDecision && (

                    <ActionButton
                      icon="return-down-back-outline"
                      label="Devolver sesión al bono"
                      disabled={busy}
                      onPress={requestPackageRefund}
                    />

                )}

              </View>

            )}

            {/* CONFIRMACION DE DEVOLUCION */}

            {refundDecision && canRefundPackage && (

              <View style={styles.packageDecisionCard}>

                <Text style={styles.sectionTitle}>
                  Devolver sesión al bono
                </Text>

                <Text style={styles.notesText}>
                  Se recuperará una sesión en el bono
                  original del paciente.
                </Text>

                <Text style={styles.mutedText}>
                  Esta operación no modifica el estado
                  ni el precio de la cita y no supone
                  una devolución económica.
                </Text>

                <View style={styles.packageBalanceCard}>

                  <Text style={styles.mutedText}>
                    Sesiones que se recuperarán
                  </Text>

                  <Text style={styles.packageBalanceValue}>
                    +1
                  </Text>

                </View>

                <Text style={styles.sectionTitle}>
                  Motivo de la devolución *
                </Text>

                <TextInput
                  accessibilityLabel="Motivo de la devolución"
                  style={styles.refundReasonInput}
                  value={refundReason}
                  onChangeText={setRefundReason}
                  placeholder="Introduce el motivo..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                  maxLength={300}
                  editable={!busy}
                  textAlignVertical="top"
                />

                <Text style={styles.mutedText}>
                  {refundReason.length}/300 caracteres
                </Text>

                <ActionButton
                  icon="checkmark-circle-outline"
                  label="Confirmar devolución"
                  disabled={
                    busy ||
                    refundReason.trim().length === 0
                  }
                  onPress={confirmPackageRefund}
                />

                <ActionButton
                  icon="arrow-back-outline"
                  label="Volver"
                  disabled={busy}
                  onPress={closeRefundDecision}
                />

              </View>

            )}

            {/* DECISIÓN DE CONSUMO */}

            {packageDecision && (

              <View style={styles.packageDecisionCard}>

                <Text style={styles.sectionTitle}>
                  {packageDecision.title}
                </Text>

                <Text style={styles.notesText}>
                  {packageDecision.message}
                </Text>

                {packageDecision.loading && (

                  <View style={styles.packageBalanceCard}>

                    <ActivityIndicator
                      color={colors.primary}
                    />

                    <Text style={styles.mutedText}>
                      Consultando bonos del paciente...
                    </Text>

                  </View>

                )}

                {packageDecision.error && (

                  <View style={styles.errorCard}>

                    <Text style={styles.errorText}>
                      No se ha podido consultar el saldo.
                    </Text>

                    <Text style={styles.errorText}>
                      {packageDecision.error}
                    </Text>

                    <ActionButton
                      icon="refresh-outline"
                      label="Volver a consultar"
                      disabled={busy}
                      onPress={() => {

                        void loadPackageDecision(
                          packageDecision.status,
                          packageDecision.title,
                          packageDecision.message
                        );

                      }}
                    />

                  </View>

                )}

                {packageDecision.remainingSessions !== null && (

                  <View style={styles.packageBalanceCard}>

                    <Text style={styles.mutedText}>
                      Sesiones disponibles
                    </Text>

                    <Text style={styles.packageBalanceValue}>
                      {packageDecision.remainingSessions}
                    </Text>

                    <Text style={styles.notesText}>
                      {packageDecision.remainingSessions > 0
                        ? 'Puedes elegir si quieres descontar una sesión del bono.'
                        : 'El paciente no tiene sesiones de bono disponibles.'}
                    </Text>

                  </View>

                )}

                {!packageDecision.loading && (

                  <>

                    <ActionButton
                      icon="checkmark-circle-outline"
                      label="Confirmar sin descontar bono"
                      disabled={busy}
                      onPress={() =>
                        confirmPackageDecision(false)
                      }
                    />

                    {packageDecision.remainingSessions !== null &&
                      packageDecision.remainingSessions > 0 &&
                      !packageDecision.error && (

                        <>

                          <ActionButton
                            icon="remove-circle-outline"
                            label="Confirmar y descontar 1 sesión"
                            disabled={busy}
                            onPress={() =>
                              confirmPackageDecision(true)
                            }
                          />

                          <Text style={styles.mutedText}>
                            Saldo después del consumo:{' '}
                            {packageDecision.remainingSessions - 1}
                            {' '}sesiones.
                          </Text>

                        </>

                    )}

                  </>

                )}

                <ActionButton
                  icon="arrow-back-outline"
                  label="Volver"
                  disabled={busy}
                  onPress={closePackageDecision}
                />

              </View>

            )}

            {/* ACCIONES */}

            {!packageDecision && !refundDecision && (

              <>

                <Text style={styles.sectionTitle}>
                  Gestionar cita
                </Text>

                <View style={styles.actionList}>

              {onClinicalAction &&
                clinicalAction.type !== 'unavailable' && (

                <ActionButton
                  icon={
                    clinicalAction.type === 'create'
                      ? 'medkit-outline'
                      : 'document-text-outline'
                  }
                  label={
                    clinicalAction.type === 'create'
                      ? 'Registrar sesión clínica'
                      : 'Ver sesión clínica'
                  }
                  disabled={busy}
                  onPress={() => {

                    if (
                      operationRef.current ||
                      !foregroundRef.current ||
                      packageDecision ||
                      refundDecision
                    ) {
                      return;
                    }

                    onClinicalAction(clinicalAction);

                  }}
                />

              )}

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

              </>

            )}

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

  packageDecisionCard: {
    padding: 16,
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  refundReasonInput: {
    minHeight: 105,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
  },

  packageBalanceCard: {
    padding: 16,
    gap: 8,
    alignItems: 'center',
    backgroundColor: colors.secondaryContainer,
    borderRadius: 14,
  },

  packageBalanceValue: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 32,
    color: colors.secondary,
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
