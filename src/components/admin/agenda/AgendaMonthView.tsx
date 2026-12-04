import React, { useMemo } from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import type {
  AvailabilityDay,
  CenterAgendaAppointment,
} from '../../../types/centerAppointments';

import {
  getMonthCalendarDays,
  formatCenterDate,
} from '../../../utils/centerScheduleDates';

import {
  getAgendaDayCounters,
} from '../../../utils/agendaTimeline';

import AgendaDayStatus from './AgendaDayStatus';

// ==================================================
// CONFIGURACIÓN
// ==================================================

const WEEK_DAYS = [
  'L',
  'M',
  'X',
  'J',
  'V',
  'S',
  'D',
];

const MONTH_COLORS = {
  appointments: '#7595BF',
  empty: '#C9C3BA',
  closed: '#C98680',
  vacation: '#D5A642',
  special: '#A58ABC',
};

// ==================================================
// TIPOS
// ==================================================

type Props = {
  selectedDateISO: string;
  todayISO: string;

  days: AvailabilityDay[];
  appointments: CenterAgendaAppointment[];

  onSelectDate: (dateISO: string) => void;
  onOpenDay: (dateISO: string) => void;
};

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaMonthView({
  selectedDateISO,
  todayISO,
  days,
  appointments,
  onSelectDate,
  onOpenDay,
}: Props) {

  const calendarDays = useMemo(
    () => getMonthCalendarDays(selectedDateISO),
    [selectedDateISO]
  );

  const weeks = useMemo(
    () =>
      Array.from(
        { length: 6 },
        (_, index) =>
          calendarDays.slice(
            index * 7,
            index * 7 + 7
          )
      ),
    [calendarDays]
  );

  const daysByDate = useMemo(
    () =>
      new Map(
        days.map((day) => [
          day.dateISO,
          day,
        ])
      ),
    [days]
  );

  const appointmentsByDate = useMemo(() => {

    const result = new Map<
      string,
      CenterAgendaAppointment[]
    >();

    for (const appointment of appointments) {

      if (
        appointment.visibility === 'full' &&
        appointment.deleted
      ) {
        continue;
      }

      const existing =
        result.get(appointment.dateISO) ?? [];

      existing.push(appointment);

      result.set(
        appointment.dateISO,
        existing
      );
    }

    return result;

  }, [appointments]);

  const selectedDay =
    daysByDate.get(selectedDateISO);

  const selectedAppointments =
    appointmentsByDate.get(selectedDateISO) ?? [];

  const counters = selectedDay
    ? getAgendaDayCounters(
        selectedDay,
        selectedAppointments
      )
    : null;

  // ==================================================
  // RESUMEN DEL DÍA
  // ==================================================

  const selectedTitle = formatCenterDate(
    selectedDateISO,
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }
  );

  // ==================================================
  // CALENDARIO
  // ==================================================

  return (
    <View style={styles.container}>

      <View style={styles.calendar}>

        {/* CABECERA DE DÍAS */}

        <View style={styles.weekRow}>

          {WEEK_DAYS.map((label, index) => (
            <View
              key={index}
              style={styles.weekDayCell}
            >
              <Text style={styles.weekDayLabel}>
                {label}
              </Text>
            </View>
          ))}

        </View>

        {/* SEMANAS DEL MES */}

        {weeks.map((week, weekIndex) => (

          <View
            key={weekIndex}
            style={styles.weekRow}
          >

            {week.map((cell, cellIndex) => {

              if (!cell) {
                return (
                  <View
                    key={`empty-${cellIndex}`}
                    style={styles.cellWrapper}
                  />
                );
              }

              const day =
                daysByDate.get(cell.dateISO);

              const dayAppointments =
                appointmentsByDate.get(
                  cell.dateISO
                ) ?? [];

              const activeAppointments =
                dayAppointments.filter(
                  (appointment) =>
                    appointment.visibility === 'restricted' ||
                    appointment.status !== 'cancelled'
                );

              const selected =
                cell.dateISO === selectedDateISO;

              const isToday =
                cell.dateISO === todayISO;

              const isVacation =
                day?.source === 'vacation';

              const isSpecial =
                day?.source === 'special';

              const isClosed =
                day?.closed === true;

              const isUnconfigured =
                day?.source === 'unconfigured';

              const hasAppointments =
                activeAppointments.length > 0;

              const statusLabel =
                !day
                  ? 'Sin información de horario'
                  : isVacation
                    ? 'Vacaciones'
                    : isUnconfigured
                      ? 'Horario no configurado'
                      : isClosed
                        ? 'Centro cerrado'
                        : isSpecial
                          ? 'Horario especial'
                          : 'Día de apertura';

              return (
                <View
                  key={cell.dateISO}
                  style={styles.cellWrapper}
                >

                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={
                      `${formatCenterDate(cell.dateISO)}, ` +
                      `${statusLabel}, ` +
                      `${activeAppointments.length} citas`
                    }
                    onPress={() =>
                      onSelectDate(cell.dateISO)
                    }
                    style={({ pressed }) => [

                      styles.dayCell,

                      !cell.isCurrentMonth &&
                        styles.outsideMonth,

                      isClosed &&
                        styles.closedCell,

                      isVacation &&
                        styles.vacationCell,

                      isToday &&
                        styles.todayCell,

                      selected &&
                        styles.selectedCell,

                      pressed &&
                        styles.pressedCell,
                    ]}
                  >

                    <Text
                      style={[
                        styles.dayNumber,

                        !cell.isCurrentMonth &&
                          styles.outsideMonthText,

                        isToday &&
                          styles.todayNumber,

                        selected &&
                          styles.selectedNumber,
                      ]}
                    >
                      {cell.day}
                    </Text>

                    <View style={styles.indicators}>

                      {day && (
                        <>
                          {isVacation ? (

                            <Ionicons
                              name="sunny-outline"
                              size={12}
                              color={
                                MONTH_COLORS.vacation
                              }
                            />

                          ) : isUnconfigured ? (

                            <Ionicons
                              name="help-circle-outline"
                              size={12}
                              color={colors.textMuted}
                            />

                          ) : isClosed ? (

                            <Ionicons
                              name="close-circle-outline"
                              size={12}
                              color={
                                MONTH_COLORS.closed
                              }
                            />

                          ) : isSpecial ? (

                            <View
                              style={[
                                styles.dot,
                                {
                                  backgroundColor:
                                    MONTH_COLORS.special,
                                },
                              ]}
                            />

                          ) : !hasAppointments ? (

                            <View
                              style={[
                                styles.dot,
                                {
                                  backgroundColor:
                                    MONTH_COLORS.empty,
                                },
                              ]}
                            />

                          ) : null}
                        </>
                      )}

                      {hasAppointments && (
                        <View
                          style={[
                            styles.dot,
                            {
                              backgroundColor:
                                MONTH_COLORS.appointments,
                            },
                          ]}
                        />
                      )}

                    </View>

                  </Pressable>

                </View>
              );
            })}

          </View>
        ))}

        {/* LEYENDA */}

        <View style={styles.legend}>

          <LegendItem
            label="Con citas"
            color={MONTH_COLORS.appointments}
          />

          <LegendItem
            label="Sin citas"
            color={MONTH_COLORS.empty}
          />

          <LegendItem
            label="Cerrado"
            color={MONTH_COLORS.closed}
          />

          <LegendItem
            label="Vacaciones"
            color={MONTH_COLORS.vacation}
          />

          <LegendItem
            label="Horario especial"
            color={MONTH_COLORS.special}
          />

        </View>

      </View>

      {/* RESUMEN DEL DÍA SELECCIONADO */}

      <View style={styles.summary}>

        <View style={styles.summaryHeader}>

          <View style={styles.summaryIcon}>

            <Ionicons
              name="calendar-outline"
              size={22}
              color={colors.primary}
            />

          </View>

          <View style={styles.summaryTitleContainer}>

            <Text style={styles.summaryCaption}>
              Día seleccionado
            </Text>

            <Text style={styles.summaryTitle}>
              {selectedTitle.charAt(0).toUpperCase() +
                selectedTitle.slice(1)}
            </Text>

          </View>

        </View>

        {/* ESTADO DEL CENTRO */}

        {selectedDay ? (

          <AgendaDayStatus
            day={selectedDay}
          />

        ) : (

          <Text style={styles.noData}>
            Horario no disponible para esta fecha.
          </Text>

        )}

        {/* CONTADORES DE CITAS */}

        {counters && (

          <View style={styles.counters}>

            <Counter
              value={
                counters.total -
                counters.cancelled
              }
              label="Citas"
            />

            <View style={styles.counterDivider} />

            <Counter
              value={counters.available}
              label="Disponibles"
            />

            <View style={styles.counterDivider} />

            <Counter
              value={counters.cancelled}
              label="Canceladas"
            />

          </View>

        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir agenda diaria"
          onPress={() =>
            onOpenDay(selectedDateISO)
          }
          style={({ pressed }) => [
            styles.openDayButton,
            pressed && styles.pressedButton,
          ]}
        >

          <Text style={styles.openDayText}>
            Ver agenda del día
          </Text>

          <Ionicons
            name="chevron-forward"
            size={18}
            color={colors.onPrimary}
          />

        </Pressable>

      </View>

    </View>
  );
}

// ==================================================
// COMPONENTES AUXILIARES
// ==================================================

function LegendItem({
  label,
  color,
}: {
  label: string;
  color: string;
}) {

  return (
    <View style={styles.legendItem}>

      <View
        style={[
          styles.dot,
          {
            backgroundColor: color,
          },
        ]}
      />

      <Text style={styles.legendLabel}>
        {label}
      </Text>

    </View>
  );
}

function Counter({
  value,
  label,
}: {
  value: number;
  label: string;
}) {

  return (
    <View style={styles.counter}>

      <Text style={styles.counterValue}>
        {value}
      </Text>

      <Text style={styles.counterLabel}>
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
    gap: 18,
  },

  calendar: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 10,
    gap: 5,
  },

  weekRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },

  weekDayCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },

  weekDayLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
  },

  cellWrapper: {
    flex: 1,
    minWidth: 0,
    padding: 2,
  },

  dayCell: {
    minHeight: 48,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: 'transparent',
  },

  outsideMonth: {
    opacity: 0.45,
  },

  closedCell: {
    backgroundColor: colors.surfaceMuted,
  },

  vacationCell: {
    backgroundColor: '#FFF4D8',
  },

  todayCell: {
    borderColor: colors.primary,
  },

  selectedCell: {
    backgroundColor: colors.secondaryContainer,
    borderColor: colors.secondary,
  },

  pressedCell: {
    opacity: 0.65,
  },

  dayNumber: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.text,
  },

  outsideMonthText: {
    color: colors.textMuted,
  },

  todayNumber: {
    color: colors.primary,
    fontWeight: '700',
  },

  selectedNumber: {
    color: colors.secondary,
    fontWeight: '700',
  },

  indicators: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 12,
    gap: 3,
  },

  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },

  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 14,
    paddingBottom: 5,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  legendLabel: {
    fontSize: 10,
    color: colors.textSecondary,
  },

  summary: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    gap: 16,
  },

  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  summaryIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  summaryTitleContainer: {
    flex: 1,
    gap: 4,
  },

  summaryCaption: {
    fontSize: 11,
    color: colors.textMuted,
  },

  summaryTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },

  counters: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },

  counter: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },

  counterValue: {
    fontSize: 23,
    fontWeight: '700',
    color: colors.text,
  },

  counterLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  counterDivider: {
    width: 1,
    height: 32,
    backgroundColor: colors.surfaceBorder,
  },

  noData: {
    fontSize: 12,
    color: colors.textMuted,
  },

  openDayButton: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },

  openDayText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.onPrimary,
  },

  pressedButton: {
    opacity: 0.75,
  },

});
