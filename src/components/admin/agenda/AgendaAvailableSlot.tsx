import React from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

type Props = {
  startTime: string;
  endTime: string;
  onPress: () => void;
  disabled?: boolean;
  compact?: boolean;
};

export default function AgendaAvailableSlot({
  startTime,
  endTime,
  onPress,
  disabled = false,
  compact = false,
}: Props) {

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        `Añadir cita de ${startTime} a ${endTime}`
      }
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.container,

        compact && styles.compact,

        pressed && styles.pressed,

        disabled && styles.disabled,
      ]}
    >
      <Ionicons
        name="add-circle-outline"
        size={compact ? 18 : 21}
        color={colors.primary}
      />

      {!compact && (
        <Text style={styles.label}>
          Añadir cita
        </Text>
      )}

    </Pressable>
  );
}

const styles = StyleSheet.create({

  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 72,
    padding: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.tertiary,
    borderRadius: 14,
    backgroundColor: colors.background,
    gap: 8,
  },

  compact: {
    minHeight: 44,
    padding: 4,
    borderRadius: 8,
  },

  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },

  pressed: {
    backgroundColor: colors.primaryContainer,
  },

  disabled: {
    opacity: 0.4,
  },

});
