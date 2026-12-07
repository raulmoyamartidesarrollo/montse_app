import React from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  Ionicons,
} from '@expo/vector-icons';

import {
  colors,
} from '../../../theme/colors';

import type {
  AdminHomeAppointment,
} from '../../../types/adminHome';

import {
  formatCenterDate,
  addDaysToDateISO,
} from '../../../utils/centerScheduleDates';

type Props = {
  appointment: AdminHomeAppointment;
  todayISO: string;
  onPress?: () => void;
};

function getDateLabel(
  dateISO: string,
  todayISO: string
): string {

  if (dateISO === todayISO) {
    return 'Hoy';
  }

  if (
    dateISO === addDaysToDateISO(todayISO, 1)
  ) {
    return 'Mañana';
  }

  return formatCenterDate(
    dateISO,
    {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }
  );
}

export default function HomeUpcomingAppointmentCard({
  appointment,
  todayISO,
  onPress,
}: Props) {

  const confirmed =
    appointment.status === 'confirmed';

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={
        `${appointment.patientName}, ` +
        `${appointment.serviceName}, ` +
        `${appointment.startTime}, ` +
        `${confirmed ? 'Confirmada' : 'Pendiente'}`
      }
      accessibilityHint={
        onPress
          ? 'Abre el detalle de la cita para editarla'
          : undefined
      }
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && styles.pressed,
      ]}
    >

      <View style={styles.topRow}>

        <View style={styles.timeBox}>

          <Text style={styles.time}>
            {appointment.startTime}
          </Text>

          <Text style={styles.endTime}>
            {appointment.endTime}
          </Text>

          <Text style={styles.duration}>
            {appointment.durationMinutes} min
          </Text>

        </View>

        <View style={styles.details}>

          <Text style={styles.patient}>
            {appointment.patientName}
          </Text>

          <Text style={styles.service}>
            {appointment.serviceName}
          </Text>

        </View>

      </View>

      <View style={styles.footer}>

        <View style={styles.dateGroup}>

          <Ionicons
            name="calendar-outline"
            size={15}
            color={colors.secondary}
          />

          <Text style={styles.dateText}>
            {getDateLabel(
              appointment.dateISO,
              todayISO
            )}
          </Text>

        </View>

        <View style={styles.footerActions}>

        <View
          style={[
            styles.statusBadge,
            confirmed
              ? styles.confirmedBadge
              : styles.pendingBadge,
          ]}
        >

          <Ionicons
            name={
              confirmed
                ? 'checkmark-circle-outline'
                : 'time-outline'
            }
            size={14}
            color={
              confirmed
                ? colors.secondary
                : colors.textSecondary
            }
          />

          <Text
            style={[
              styles.statusText,
              confirmed
                ? styles.confirmedText
                : styles.pendingText,
            ]}
          >
            {confirmed ? 'Confirmada' : 'Pendiente'}
          </Text>

        </View>

          {onPress && (
            <View
              accessible={false}
              style={styles.editButton}
            >
              <Ionicons
                name="pencil-outline"
                size={17}
                color={colors.primary}
              />
            </View>
          )}

        </View>

      </View>

    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  pressed: {
    opacity: 0.75,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },

  timeBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minWidth: 74,
    alignItems: 'center',
  },

  time: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },

  endTime: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },

  duration: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 5,
  },

  details: {
    flex: 1,
    minWidth: 0,
  },

  patient: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },

  service: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 6,
  },

  footer: {
    marginTop: 14,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },

  dateGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },

  dateText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    textTransform: 'capitalize',
    flexShrink: 1,
  },

  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },

  editButton: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 16,
  },

  confirmedBadge: {
    backgroundColor: colors.secondaryContainer,
  },

  pendingBadge: {
    backgroundColor: colors.primaryContainer,
  },

  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },

  confirmedText: {
    color: colors.secondary,
  },

  pendingText: {
    color: colors.textSecondary,
  },
});
