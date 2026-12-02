import React from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import type {
  AvailabilityDay,
} from '../../../types/centerAppointments';

type Props = {
  day: AvailabilityDay;
};

export default function AgendaDayStatus({
  day,
}: Props) {

  const isOpenDay = !day.closed;

  const label =
    day.source === 'vacation'
      ? 'Vacaciones'
      : day.source === 'unconfigured'
        ? 'Horario no configurado'
        : day.closed
          ? 'Centro cerrado'
          : day.source === 'special'
            ? 'Horario especial'
            : 'Día de apertura';

  const periods = day.periods
    .map(
      (period) =>
        `${period.start} – ${period.end}`
    )
    .join('  ·  ');

  const availableSlots = day.slots.filter(
    (slot) => slot.status === 'available'
  ).length;

  return (
    <View
      style={[
        styles.container,
        isOpenDay
          ? styles.openContainer
          : styles.closedContainer,
      ]}
    >
      <View style={styles.header}>

        <View
          style={[
            styles.dot,
            {
              backgroundColor: isOpenDay
                ? '#71916A'
                : '#B98576',
            },
          ]}
        />

        <Text style={styles.title}>
          {label}
        </Text>

        <Ionicons
          name={
            day.source === 'vacation'
              ? 'sunny-outline'
              : 'calendar-outline'
          }
          size={19}
          color={colors.textSecondary}
        />

      </View>

      {isOpenDay && periods.length > 0 && (
        <Text style={styles.periods}>
          {periods}
        </Text>
      )}

      {isOpenDay && (
        <Text style={styles.availability}>
          {availableSlots === 1
            ? '1 hueco disponible'
            : `${availableSlots} huecos disponibles`}
        </Text>
      )}

      {day.reason.trim().length > 0 &&
        day.reason !== label && (
          <Text style={styles.reason}>
            {day.reason}
          </Text>
        )}

    </View>
  );
}

const styles = StyleSheet.create({

  container: {
    borderRadius: 16,
    padding: 14,
    gap: 7,
  },

  openContainer: {
    backgroundColor: '#E7EFE3',
  },

  closedContainer: {
    backgroundColor: colors.surfaceMuted,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },

  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  periods: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  availability: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondary,
  },

  reason: {
    fontSize: 12,
    color: colors.textSecondary,
  },

});
