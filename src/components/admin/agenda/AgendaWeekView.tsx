import React, { useMemo } from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import {
  APPOINTMENT_STATUS_LABELS,
} from '../../../types/centerAppointments';

import type {
  AvailabilityDay,
  CenterAgendaAppointment,
  FullCenterAppointment,
} from '../../../types/centerAppointments';

import {
  addDaysToDateISO,
  formatCenterDate,
} from '../../../utils/centerScheduleDates';

import {
  agendaTimeToMinutes,
  buildAgendaDayTimeline,
} from '../../../utils/agendaTimeline';

import {
  AGENDA_STATUS_COLORS,
} from './AgendaAppointmentCard';

// ==================================================
// CONFIGURACIÓN VISUAL
// ==================================================

const HOUR_HEIGHT = 76;
const TIME_COLUMN_WIDTH = 46;
const MIN_DAY_WIDTH = 58;

const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 20;

const WEEK_DAYS = [
  'Lun',
  'Mar',
  'Mié',
  'Jue',
  'Vie',
  'Sáb',
  'Dom',
];

// ==================================================
// TIPOS
// ==================================================

type Props = {
  fromDateISO: string;
  selectedDateISO: string;
  todayISO: string;

  days: AvailabilityDay[];
  appointments: CenterAgendaAppointment[];

  onDayPress: (dateISO: string) => void;

  onSlotPress: (
    dateISO: string,
    startTime: string
  ) => void;

  onAppointmentPress: (
    appointment: FullCenterAppointment
  ) => void;
};

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaWeekView({
  fromDateISO,
  selectedDateISO,
  todayISO,
  days,
  appointments,
  onDayPress,
  onSlotPress,
  onAppointmentPress,
}: Props) {

  const { width } = useWindowDimensions();

  const dayWidth = Math.max(
    MIN_DAY_WIDTH,
    Math.floor(
      (width - 40 - TIME_COLUMN_WIDTH) / 7
    )
  );

  const week = useMemo(() => {

    return WEEK_DAYS.map((label, index) => {

      const dateISO = addDaysToDateISO(
        fromDateISO,
        index
      );

      const day = days.find(
        (item) => item.dateISO === dateISO
      );

      const dayAppointments = appointments.filter(
        (item) => item.dateISO === dateISO
      );

      return {
        label,
        dateISO,
        day,
        appointments: dayAppointments,

        timeline: day
          ? buildAgendaDayTimeline(
              day,
              dayAppointments
            )
          : [],
      };
    });

  }, [
    fromDateISO,
    days,
    appointments,
  ]);

  // ==================================================
  // CALCULAR RANGO HORARIO
  // ==================================================

  const bounds = useMemo(() => {

    const starts: number[] = [];
    const ends: number[] = [];

    for (const column of week) {

      for (const period of column.day?.periods ?? []) {
        starts.push(
          agendaTimeToMinutes(period.start)
        );

        ends.push(
          agendaTimeToMinutes(period.end)
        );
      }

      for (const appointment of column.appointments) {
        starts.push(
          agendaTimeToMinutes(
            appointment.startTime
          )
        );

        ends.push(
          agendaTimeToMinutes(
            appointment.endTime
          )
        );
      }
    }

    const startHour = starts.length
      ? Math.floor(Math.min(...starts) / 60)
      : DEFAULT_START_HOUR;

    const endHour = ends.length
      ? Math.ceil(Math.max(...ends) / 60)
      : DEFAULT_END_HOUR;

    return {
      startHour,

      endHour: Math.max(
        startHour + 1,
        endHour
      ),
    };

  }, [week]);

  const totalHours =
    bounds.endHour - bounds.startHour;

  const timelineHeight =
    totalHours * HOUR_HEIGHT;

  const hours = Array.from(
    { length: totalHours },
    (_, index) => bounds.startHour + index
  );

  const getTop = (time: string): number =>
    (
      agendaTimeToMinutes(time) -
      bounds.startHour * 60
    ) / 60 * HOUR_HEIGHT;

  const getHeight = (
    startTime: string,
    endTime: string
  ): number =>
    (
      agendaTimeToMinutes(endTime) -
      agendaTimeToMinutes(startTime)
    ) / 60 * HOUR_HEIGHT;

  // ==================================================
  // REPRESENTAR CALENDARIO
  // ==================================================

  return (
    <View style={styles.container}>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator
        nestedScrollEnabled
      >

        <View>

          {/* CABECERA DE LA SEMANA */}

          <View style={styles.headerRow}>

            <View style={styles.timeHeader} />

            {week.map((column) => {

              const selected =
                column.dateISO === selectedDateISO;

              const isToday =
                column.dateISO === todayISO;

              return (
                <Pressable
                  key={column.dateISO}
                  accessibilityRole="button"
                  accessibilityLabel={
                    formatCenterDate(column.dateISO)
                  }
                  accessibilityState={{ selected }}
                  onPress={() =>
                    onDayPress(column.dateISO)
                  }
                  style={[
                    styles.dayHeader,
                    { width: dayWidth },

                    selected &&
                      styles.selectedDayHeader,
                  ]}
                >

                  <Text
                    style={[
                      styles.weekDayLabel,

                      selected &&
                        styles.selectedText,
                    ]}
                  >
                    {column.label}
                  </Text>

                  <Text
                    style={[
                      styles.dayNumber,

                      isToday &&
                        styles.todayNumber,

                      selected &&
                        styles.selectedText,
                    ]}
                  >
                    {Number(column.dateISO.slice(-2))}
                  </Text>

                  {column.day && (
                    column.day.closed ||
                    column.day.source === 'special' ||
                    column.day.source === 'vacation' ||
                    column.day.source === 'unconfigured'
                  ) && (
                    <View
                      accessibilityLabel={
                        column.day.source === 'vacation'
                          ? 'Vacaciones'
                          : column.day.source === 'unconfigured'
                            ? 'Horario no configurado'
                            : column.day.closed
                              ? column.day.source === 'special'
                                ? 'Cierre excepcional'
                                : 'Centro cerrado'
                              : 'Horario especial'
                      }
                      style={[
                        styles.closedDot,

                        column.day.source === 'vacation' &&
                          styles.vacationDot,

                        column.day.source === 'special' &&
                          !column.day.closed &&
                          styles.specialDot,

                        column.day.source === 'unconfigured' &&
                          styles.unconfiguredDot,
                      ]}
                    />
                  )}

                </Pressable>
              );
            })}

          </View>

          {/* CUERPO DE LA SEMANA */}

          <View style={styles.body}>

            {/* EJE HORARIO */}

            <View
              style={[
                styles.timeAxis,
                { height: timelineHeight },
              ]}
            >

              {hours.map((hour, index) => (
                <Text
                  key={hour}
                  style={[
                    styles.hourLabel,
                    {
                      top: index * HOUR_HEIGHT + 5,
                    },
                  ]}
                >
                  {String(hour).padStart(2, '0')}:00
                </Text>
              ))}

            </View>

            {/* COLUMNAS DE LOS DÍAS */}

            {week.map((column) => {

              const closed = column.day?.closed;

              const cancelledAppointments =
                column.appointments.filter(
                  (appointment) =>
                    appointment.visibility === 'full' &&
                    appointment.status === 'cancelled'
                );

              return (
                <View
                  key={column.dateISO}
                  style={[
                    styles.dayColumn,

                    {
                      width: dayWidth,
                      height: timelineHeight,
                    },

                    column.dateISO === todayISO &&
                      styles.todayColumn,

                    closed && styles.closedColumn,
                  ]}
                >

                  {/* LÍNEAS HORARIAS */}

                  {hours.map((hour, index) => (
                    <View
                      key={hour}
                      pointerEvents="none"
                      style={[
                        styles.hourLine,
                        {
                          top: index * HOUR_HEIGHT,
                        },
                      ]}
                    />
                  ))}

                  {/* DÍAS CERRADOS */}

                  {closed && (
                    <View
                      pointerEvents="none"
                      style={styles.closedOverlay}
                    >

                      <Ionicons
                        name={
                          column.day?.source === 'vacation'
                            ? 'sunny-outline'
                            : 'lock-closed-outline'
                        }
                        size={17}
                        color={colors.textMuted}
                      />

                      <Text style={styles.closedLabel}>
                        {column.day?.source === 'vacation'
                          ? 'Vacaciones'
                          : column.day?.source === 'unconfigured'
                            ? 'Sin horario'
                            : column.day?.source === 'special'
                              ? 'Cierre especial'
                              : 'Cerrado'}
                      </Text>

                    </View>
                  )}

                  {/* DÍAS SIN INFORMACIÓN */}

                  {!column.day && (
                    <Text style={styles.closedLabel}>
                      Sin datos
                    </Text>
                  )}

                  {/* HUECOS Y DESCANSOS */}

                  {column.timeline
                    .filter(
                      (item) =>
                        item.type !== 'appointment'
                    )
                    .map((item) => {

                      const position = {
                        top: getTop(item.startTime) + 2,

                        height: Math.max(
                          1,
                          getHeight(
                            item.startTime,
                            item.endTime
                          ) - 4
                        ),
                      };

                      if (item.type === 'available') {

                        return (
                          <Pressable
                            key={item.key}
                            accessibilityRole="button"
                            accessibilityLabel={
                              `Añadir cita, ${column.dateISO}, ${item.startTime}`
                            }
                            onPress={() =>
                              onSlotPress(
                                column.dateISO,
                                item.startTime
                              )
                            }
                            style={[
                              styles.positionedBlock,
                              styles.availableBlock,
                              position,
                            ]}
                          >

                            <Ionicons
                              name="add"
                              size={19}
                              color={colors.primary}
                            />

                          </Pressable>
                        );
                      }

                      return (
                        <View
                          key={item.key}
                          pointerEvents="none"
                          style={[
                            styles.positionedBlock,

                            item.type === 'break'
                              ? styles.breakBlock
                              : styles.unavailableBlock,

                            position,
                          ]}
                        >

                          {item.type === 'break' && (
                            <Text
                              numberOfLines={1}
                              style={styles.breakLabel}
                            >
                              Descanso
                            </Text>
                          )}

                          {item.type === 'occupied' && (
                            <Ionicons
                              name="lock-closed-outline"
                              size={13}
                              color={colors.textMuted}
                            />
                          )}

                        </View>
                      );
                    })}

                  {/* CITAS EXISTENTES */}

                  {column.timeline.map((item) => {

                    if (item.type !== 'appointment') {
                      return null;
                    }

                    const appointment =
                      item.appointment;

                    const position = {
                      top: getTop(item.startTime) + 2,

                      height: Math.max(
                        1,
                        getHeight(
                          item.startTime,
                          item.endTime
                        ) - 4
                      ),
                    };

                    if (
                      appointment.visibility === 'restricted'
                    ) {

                      return (
                        <View
                          key={item.key}
                          accessible
                          accessibilityLabel={
                            `Ocupado, ${item.startTime}`
                          }
                          style={[
                            styles.positionedBlock,
                            styles.restrictedBlock,
                            position,
                          ]}
                        >

                          <Ionicons
                            name="lock-closed-outline"
                            size={13}
                            color={colors.textMuted}
                          />

                          <Text style={styles.restrictedLabel}>
                            Ocupado
                          </Text>

                        </View>
                      );
                    }

                    // Las citas canceladas no deben
                    // tapar los huecos reservables.

                    if (appointment.status === 'cancelled') {
                      return null;
                    }

                    const palette =
                      AGENDA_STATUS_COLORS[
                        appointment.status
                      ];

                    return (
                      <Pressable
                        key={item.key}
                        accessibilityRole="button"
                        accessibilityLabel={
                          `${appointment.patientName}, ` +
                          `${appointment.serviceName}, ` +
                          `${appointment.startTime}, ` +
                          APPOINTMENT_STATUS_LABELS[
                            appointment.status
                          ]
                        }
                        onPress={() =>
                          onAppointmentPress(appointment)
                        }
                        style={[
                          styles.positionedBlock,
                          styles.appointmentBlock,

                          {
                            backgroundColor:
                              palette.background,

                            borderLeftColor:
                              palette.accent,
                          },

                          position,
                        ]}
                      >

                        <Text
                          numberOfLines={2}
                          style={styles.patientName}
                        >
                          {appointment.patientName}
                        </Text>

                        <Text
                          numberOfLines={1}
                          style={styles.serviceName}
                        >
                          {appointment.serviceName}
                        </Text>

                        <Text
                          numberOfLines={1}
                          style={styles.appointmentTime}
                        >
                          {appointment.startTime}
                        </Text>

                        {appointment.recurrenceId !== null && (
                          <Ionicons
                            name="repeat-outline"
                            size={12}
                            color={palette.text}
                          />
                        )}

                      </Pressable>
                    );
                  })}

                  {/* INDICADOR DE CANCELACIONES */}

                  {cancelledAppointments.length > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        `Ver ${cancelledAppointments.length} citas canceladas`
                      }
                      onPress={() =>
                        onDayPress(column.dateISO)
                      }
                      style={styles.cancelledBadge}
                    >
                      <Text style={styles.cancelledText}>
                        {cancelledAppointments.length} canc.
                      </Text>
                    </Pressable>
                  )}

                </View>
              );
            })}

          </View>

        </View>

      </ScrollView>

      <Text style={styles.helpText}>
        Pulsa sobre un día para consultar su agenda completa.
      </Text>

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },

  headerRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },

  timeHeader: {
    width: TIME_COLUMN_WIDTH,
  },

  dayHeader: {
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 5,
    borderLeftWidth: 1,
    borderLeftColor: colors.surfaceBorder,
  },

  selectedDayHeader: {
    backgroundColor: colors.secondaryContainer,
  },

  weekDayLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  dayNumber: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },

  todayNumber: {
    color: colors.primary,
  },

  selectedText: {
    color: colors.secondary,
  },

  closedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#C98680',
  },

  vacationDot: {
    backgroundColor: '#D5A642',
  },

  specialDot: {
    backgroundColor: '#A58ABC',
  },

  unconfiguredDot: {
    backgroundColor: colors.textMuted,
  },

  body: {
    flexDirection: 'row',
  },

  timeAxis: {
    width: TIME_COLUMN_WIDTH,
    position: 'relative',
  },

  hourLabel: {
    position: 'absolute',
    left: 5,
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
  },

  dayColumn: {
    position: 'relative',
    borderLeftWidth: 1,
    borderLeftColor: colors.surfaceBorder,
  },

  todayColumn: {
    backgroundColor: '#F6F8F3',
  },

  closedColumn: {
    backgroundColor: colors.surfaceMuted,
  },

  hourLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },

  closedOverlay: {
    position: 'absolute',
    top: 14,
    left: 2,
    right: 2,
    alignItems: 'center',
    gap: 5,
  },

  closedLabel: {
    fontSize: 9,
    color: colors.textMuted,
    textAlign: 'center',
  },

  positionedBlock: {
    position: 'absolute',
    left: 2,
    right: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },

  availableBlock: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.tertiary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },

  breakBlock: {
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  unavailableBlock: {
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.6,
  },

  breakLabel: {
    fontSize: 8,
    color: colors.textMuted,
  },

  appointmentBlock: {
    borderLeftWidth: 3,
    padding: 4,
    gap: 3,
    zIndex: 2,
  },

  patientName: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.text,
  },

  serviceName: {
    fontSize: 9,
    color: colors.textSecondary,
  },

  appointmentTime: {
    fontSize: 9,
    color: colors.textSecondary,
  },

  restrictedBlock: {
    backgroundColor: colors.disabled,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 2,
  },

  restrictedLabel: {
    fontSize: 9,
    color: colors.textMuted,
  },

  cancelledBadge: {
    position: 'absolute',
    bottom: 3,
    left: 3,
    right: 3,
    borderRadius: 5,
    paddingVertical: 3,
    backgroundColor: '#F9E5E3',
    zIndex: 3,
  },

  cancelledText: {
    fontSize: 9,
    color: '#98524C',
    textAlign: 'center',
    fontWeight: '600',
  },

  helpText: {
    padding: 12,
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
  },

});
