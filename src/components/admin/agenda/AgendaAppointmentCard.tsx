import React from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import {
  APPOINTMENT_STATUS_LABELS,
} from '../../../types/centerAppointments';

import type {
  AppointmentStatus,
  CenterAgendaAppointment,
  FullCenterAppointment,
} from '../../../types/centerAppointments';

// ==================================================
// COLORES DE LOS ESTADOS
// ==================================================

export const AGENDA_STATUS_COLORS: Record<
  AppointmentStatus,
  {
    background: string;
    accent: string;
    text: string;
  }
> = {
  pending: {
    background: '#FFF4D8',
    accent: '#D5A642',
    text: '#80601D',
  },

  confirmed: {
    background: '#E8EFF8',
    accent: '#7595BF',
    text: '#405D83',
  },

  in_progress: {
    background: '#F0E7F7',
    accent: '#A58ABC',
    text: '#70528C',
  },

  completed: {
    background: '#E3EDE0',
    accent: '#7D9B75',
    text: '#496543',
  },

  cancelled: {
    background: '#F9E5E3',
    accent: '#C98680',
    text: '#98524C',
  },

  no_show: {
    background: '#F9EBDD',
    accent: '#CC9867',
    text: '#895B32',
  },
};

// ==================================================
// TIPOS
// ==================================================

type Props = {
  appointment: CenterAgendaAppointment;
  onPress?: (
    appointment: FullCenterAppointment
  ) => void;
  compact?: boolean;
};

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaAppointmentCard({
  appointment,
  onPress,
  compact = false,
}: Props) {

  if (appointment.visibility === 'restricted') {
    return (
      <View
        accessible
        accessibilityLabel={
          `Horario ocupado de ${appointment.startTime} a ${appointment.endTime}`
        }
        style={[
          styles.card,
          styles.restrictedCard,
          compact && styles.compactCard,
        ]}
      >
        <View style={styles.content}>

          <Text style={styles.restrictedTitle}>
            Ocupado
          </Text>

          <Text style={styles.restrictedTime}>
            {appointment.startTime} – {appointment.endTime}
          </Text>

        </View>

        {!compact && (
          <Ionicons
            name="lock-closed-outline"
            size={18}
            color={colors.textMuted}
          />
        )}

      </View>
    );
  }

  const palette =
    AGENDA_STATUS_COLORS[appointment.status];

  const statusLabel =
    APPOINTMENT_STATUS_LABELS[appointment.status];

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={
        `${appointment.patientName}, ${appointment.serviceName}, ` +
        `${appointment.startTime}, ${statusLabel}`
      }
      disabled={!onPress}
      onPress={() => onPress?.(appointment)}
      style={({ pressed }) => [
        styles.card,

        {
          backgroundColor: palette.background,
          borderLeftColor: palette.accent,
        },

        compact && styles.compactCard,

        pressed && styles.pressed,
      ]}
    >
      <View style={styles.content}>

        <Text
          numberOfLines={compact ? 2 : 1}
          style={[
            styles.patientName,
            compact && styles.compactPatientName,
          ]}
        >
          {appointment.patientName}
        </Text>

        <Text
          numberOfLines={1}
          style={[
            styles.serviceName,
            compact && styles.compactText,
          ]}
        >
          {appointment.serviceName}
        </Text>

        <Text
          style={[
            styles.time,
            compact && styles.compactText,
          ]}
        >
          {appointment.startTime} – {appointment.endTime}
        </Text>

        {!compact && (
          <View style={styles.footer}>

            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: palette.accent,
                },
              ]}
            />

            <Text
              style={[
                styles.statusLabel,
                {
                  color: palette.text,
                },
              ]}
            >
              {statusLabel}
            </Text>

            {appointment.recurrenceId !== null && (
              <Ionicons
                name="repeat-outline"
                size={16}
                color={palette.text}
                accessibilityLabel="Cita recurrente"
              />
            )}

          </View>
        )}

      </View>

      {!compact && onPress && (
        <Ionicons
          name="chevron-forward"
          size={19}
          color={palette.text}
        />
      )}

    </Pressable>
  );
}

const styles = StyleSheet.create({

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
    borderRadius: 14,
    padding: 12,
    minHeight: 88,
    gap: 8,
  },

  compactCard: {
    padding: 5,
    borderRadius: 8,
    borderLeftWidth: 3,
    minHeight: 48,
    gap: 3,
  },

  content: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  patientName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },

  compactPatientName: {
    fontSize: 10,
  },

  serviceName: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  time: {
    fontSize: 11,
    color: colors.textSecondary,
  },

  compactText: {
    fontSize: 9,
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 3,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },

  statusLabel: {
    fontSize: 11,
    fontWeight: '600',
  },

  restrictedCard: {
    backgroundColor: colors.surfaceMuted,
    borderLeftColor: colors.textMuted,
  },

  restrictedTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  restrictedTime: {
    fontSize: 10,
    color: colors.textMuted,
  },

  pressed: {
    opacity: 0.75,
  },

});
