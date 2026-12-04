import React, {
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  ActivityIndicator,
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

import MonthlyCalendar from '../schedules/MonthlyCalendar';

import {
  getCenterAvailability,
} from '../../../services/centerAppointments';

import {
  buildAppointmentCalendarAvailability,
} from '../../../utils/appointmentCalendarAvailability';

import {
  formatCenterDate,
  getCenterTodayISO,
  getMonthStartISO,
  getMonthEndISO,
} from '../../../utils/centerScheduleDates';

import type {
  AvailabilityDay,
} from '../../../types/centerAppointments';

// ==================================================
// TIPOS
// ==================================================

interface Props {
  label: string;

  value: string;

  onChange: (dateISO: string) => void;

  minimumDateISO: string;

  maximumDateISO: string;

  disabled?: boolean;

  originalAppointmentDateISO?: string;
}

interface LoadedAvailability {
  monthISO: string;

  days: AvailabilityDay[];
}

// ==================================================
// COMPONENTE
// ==================================================

export default function AppointmentDatePicker({
  label,
  value,
  onChange,
  minimumDateISO,
  maximumDateISO,
  disabled = false,
  originalAppointmentDateISO,
}: Props) {

  const insets = useSafeAreaInsets();

  const todayISO = getCenterTodayISO();

  const [visible, setVisible] =
    useState(false);

  const [monthISO, setMonthISO] =
    useState(getMonthStartISO(value));

  const [draftDateISO, setDraftDateISO] =
    useState(value);

  const [availability, setAvailability] =
    useState<LoadedAvailability | null>(null);

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [revision, setRevision] =
    useState(0);

  // ==================================================
  // CONSULTAR DISPONIBILIDAD DEL MES
  // ==================================================

  useEffect(() => {

    if (!visible) {
      return;
    }

    let active = true;

    setLoading(true);
    setError(null);
    setAvailability(null);

    getCenterAvailability({
      fromDateISO: getMonthStartISO(monthISO),
      toDateISO: getMonthEndISO(monthISO),
    })
      .then((response) => {

        if (!active) {
          return;
        }

        // Validar también que no existan
        // fechas duplicadas en la respuesta.

        buildAppointmentCalendarAvailability({
          monthISO,
          minimumDateISO,
          maximumDateISO,
          days: response.days,
          originalAppointmentDateISO,
        });

        setAvailability({
          monthISO,
          days: response.days,
        });

      })
      .catch((failure) => {

        if (!active) {
          return;
        }

        setError(
          failure instanceof Error
            ? failure.message
            : 'No se ha podido consultar la disponibilidad.'
        );

      })
      .finally(() => {

        if (active) {
          setLoading(false);
        }

      });

    return () => {
      active = false;
    };

  }, [
    visible,
    monthISO,
    revision,
    minimumDateISO,
    maximumDateISO,
    originalAppointmentDateISO,
  ]);

  // ==================================================
  // DISPONIBILIDAD DEL MES VISIBLE
  // ==================================================

  const currentAvailability =
    availability?.monthISO === monthISO
      ? availability
      : null;

  const calendar = useMemo(() => {

    return buildAppointmentCalendarAvailability({
      monthISO,
      minimumDateISO,
      maximumDateISO,

      days: currentAvailability?.days ?? [],

      originalAppointmentDateISO,
    });

  }, [
    monthISO,
    minimumDateISO,
    maximumDateISO,
    currentAvailability,
    originalAppointmentDateISO,
  ]);

  const selectedDay =
    currentAvailability?.days.find(
      (day) => day.dateISO === draftDateISO
    );

  const selectedMark =
    calendar.markedDates[draftDateISO];

  const canConfirm =
    !disabled &&
    !loading &&
    !error &&
    currentAvailability !== null &&
    calendar.selectableDates.has(draftDateISO);

  // ==================================================
  // ABRIR Y CERRAR
  // ==================================================

  function openPicker() {

    if (disabled) {
      return;
    }

    const initialDateISO =
      value < minimumDateISO
        ? minimumDateISO
        : value > maximumDateISO
          ? maximumDateISO
          : value;

    setDraftDateISO(initialDateISO);

    setMonthISO(
      getMonthStartISO(initialDateISO)
    );

    setAvailability(null);
    setError(null);
    setLoading(true);
    setVisible(true);
  }

  function closePicker() {
    setVisible(false);
    setAvailability(null);
    setError(null);
  }

  // ==================================================
  // NAVEGACION
  // ==================================================

  function changeMonth(nextMonthISO: string) {

    if (disabled || nextMonthISO === monthISO) {
      return;
    }

    setAvailability(null);
    setError(null);
    setLoading(true);

    setMonthISO(nextMonthISO);
  }

  function selectDate(dateISO: string) {

    if (
      disabled ||
      loading ||
      error ||
      !currentAvailability ||
      !calendar.selectableDates.has(dateISO)
    ) {
      return;
    }

    setDraftDateISO(dateISO);
  }

  function retryAvailability() {

    setAvailability(null);
    setError(null);
    setLoading(true);

    setRevision(
      (previous) => previous + 1
    );
  }

  function confirmDate() {

    if (!canConfirm) {
      return;
    }

    if (draftDateISO !== value) {
      onChange(draftDateISO);
    }

    closePicker();
  }

  // ==================================================
  // INFORMACION DE LA FECHA
  // ==================================================

  function renderSelectedDay() {

    if (
      loading ||
      error ||
      !selectedDay ||
      !selectedMark
    ) {
      return null;
    }

    const availableSlots =
      selectedDay.closed
        ? 0
        : selectedDay.slots.filter(
            (slot) => slot.status === 'available'
          ).length;

    return (
      <View style={styles.dayInformation}>

        <Text style={styles.dayTitle}>
          {formatCenterDate(draftDateISO)}
        </Text>

        <Text style={styles.dayDescription}>
          {selectedMark.label}
        </Text>

        {!selectedDay.closed &&
          selectedDay.periods.length > 0 && (

          <Text style={styles.dayDescription}>
            {selectedDay.periods
              .map(
                (period) =>
                  `${period.start} - ${period.end}`
              )
              .join(' / ')}
          </Text>

        )}

        {!selectedDay.closed && (

          <Text style={styles.availableText}>
            {availableSlots === 1
              ? '1 hora disponible'
              : `${availableSlots} horas disponibles`}
          </Text>

        )}

        {draftDateISO ===
          originalAppointmentDateISO && (

          <Text style={styles.dayDescription}>
            Fecha original de la cita.
          </Text>

        )}

      </View>
    );
  }

  // ==================================================
  // INTERFAZ
  // ==================================================

  return (
    <View style={styles.container}>

      <Text style={styles.label}>
        {label}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          `${label}: ${formatCenterDate(value)}`
        }
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={openPicker}
        style={[
          styles.input,
          disabled && styles.disabledInput,
        ]}
      >

        <Ionicons
          name="calendar-outline"
          size={21}
          color={colors.primary}
        />

        <Text style={styles.inputText}>
          {formatCenterDate(value, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </Text>

        {!disabled && (
          <Ionicons
            name="chevron-down"
            size={17}
            color={colors.textMuted}
          />
        )}

      </Pressable>

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={closePicker}
      >

        <View
          style={[
            styles.overlay,
            {
              paddingTop: Math.max(insets.top, 16),
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >

          <View
            style={styles.modalCard}
            accessibilityViewIsModal
          >

            <View style={styles.modalHeader}>

              <Ionicons
                name="calendar-outline"
                size={27}
                color={colors.primary}
              />

              <Text style={styles.modalTitle}>
                Seleccionar fecha
              </Text>

              <Text style={styles.modalDescription}>
                Consulta los días disponibles del centro.
              </Text>

            </View>

            <ScrollView
              style={styles.scrollContent}
              contentContainerStyle={styles.scrollContainer}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

              <MonthlyCalendar
                monthISO={monthISO}
                todayISO={todayISO}
                onMonthChange={changeMonth}
                onDayPress={selectDate}
                markedDates={calendar.markedDates}
                selectedDateISO={
                  calendar.selectableDates.has(draftDateISO)
                    ? draftDateISO
                    : undefined
                }
                disabled={disabled}
                daysDisabled={
                  loading ||
                  Boolean(error) ||
                  !currentAvailability
                }
                minimumDateISO={minimumDateISO}
                maximumDateISO={maximumDateISO}
                disabledDates={calendar.disabledDates}
                disableOutsideMonth
                limitMonthNavigation
              />

              {loading ? (

                <View style={styles.feedback}>

                  <ActivityIndicator
                    color={colors.primary}
                  />

                  <Text style={styles.feedbackText}>
                    Consultando disponibilidad...
                  </Text>

                </View>

              ) : error ? (

                <View style={styles.feedback}>

                  <Ionicons
                    name="alert-circle-outline"
                    size={24}
                    color={colors.error}
                  />

                  <Text style={styles.errorText}>
                    {error}
                  </Text>

                  <Pressable
                    accessibilityRole="button"
                    onPress={retryAvailability}
                    style={styles.retryButton}
                  >

                    <Text style={styles.retryText}>
                      Reintentar
                    </Text>

                  </Pressable>

                </View>

              ) : (

                <>

                  {currentAvailability &&
                    calendar.selectableDates.size === 0 && (

                    <View style={styles.feedback}>

                      <Text style={styles.feedbackText}>
                        No hay fechas disponibles en este mes.
                      </Text>

                    </View>

                  )}

                  {renderSelectedDay()}

                </>

              )}

              {/* LEYENDA */}

              <View style={styles.legend}>

                <LegendItem
                  color={colors.primary}
                  label="Disponible"
                />

                <LegendItem
                  color={colors.text}
                  label="Horario especial"
                />

                <LegendItem
                  color={colors.error}
                  label="Cerrado"
                />

                <LegendItem
                  color={colors.secondary}
                  label="Vacaciones"
                />

                <LegendItem
                  color="#547DA8"
                  label="Sin huecos"
                />

                <LegendItem
                  color={colors.textMuted}
                  label="No disponible"
                />

              </View>

            </ScrollView>

            <View style={styles.modalActions}>

              <Pressable
                accessibilityRole="button"
                onPress={closePicker}
                style={styles.cancelButton}
              >

                <Text style={styles.cancelText}>
                  Cancelar
                </Text>

              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: !canConfirm,
                }}
                disabled={!canConfirm}
                onPress={confirmDate}
                style={[
                  styles.confirmButton,
                  !canConfirm && styles.disabledInput,
                ]}
              >

                <Text style={styles.confirmText}>
                  Aceptar
                </Text>

              </Pressable>

            </View>

          </View>

        </View>

      </Modal>

    </View>
  );
}

// ==================================================
// ELEMENTO DE LEYENDA
// ==================================================

function LegendItem({
  color,
  label,
}: {
  color: string;
  label: string;
}) {

  return (
    <View style={styles.legendItem}>

      <View
        style={[
          styles.legendDot,
          { backgroundColor: color },
        ]}
      />

      <Text style={styles.legendText}>
        {label}
      </Text>

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    width: '100%',
  },

  label: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 8,
  },

  input: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    minHeight: 54,
    paddingHorizontal: 14,
    gap: 12,
  },

  disabledInput: {
    opacity: 0.45,
  },

  inputText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.text,
  },

  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.40)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },

  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 16,
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    alignSelf: 'center',
  },

  modalHeader: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },

  modalTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 18,
    color: colors.text,
  },

  modalDescription: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  scrollContent: {
    flexGrow: 0,
    flexShrink: 1,
  },

  scrollContainer: {
    gap: 12,
    paddingBottom: 4,
  },

  feedback: {
    alignItems: 'center',
    padding: 12,
    gap: 8,
  },

  feedbackText: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  errorText: {
    fontSize: 12,
    color: colors.error,
    textAlign: 'center',
  },

  retryButton: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },

  retryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },

  dayInformation: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },

  dayTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },

  dayDescription: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  availableText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },

  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 6,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },

  legendText: {
    fontSize: 10,
    color: colors.textSecondary,
  },

  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
  },

  cancelButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cancelText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.textSecondary,
  },

  confirmButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  confirmText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.white,
  },

});
