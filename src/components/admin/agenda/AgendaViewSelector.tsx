import React from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors } from '../../../theme/colors';

import type {
  AgendaViewMode,
} from '../../../types/centerAppointments';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  value: AgendaViewMode;
  onChange: (value: AgendaViewMode) => void;
  disabled?: boolean;
};

// ==================================================
// OPCIONES
// ==================================================

const OPTIONS: {
  value: AgendaViewMode;
  label: string;
}[] = [
  {
    value: 'day',
    label: 'Día',
  },
  {
    value: 'week',
    label: 'Semana',
  },
  {
    value: 'month',
    label: 'Mes',
  },
];

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaViewSelector({
  value,
  onChange,
  disabled = false,
}: Props) {

  return (
    <View
      style={[
        styles.container,
        disabled && styles.disabled,
      ]}
    >
      {OPTIONS.map((option) => {

        const selected =
          option.value === value;

        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={
              `Vista ${option.label}`
            }
            accessibilityState={{
              selected,
              disabled,
            }}
            disabled={disabled}
            onPress={() => {
              if (!selected) {
                onChange(option.value);
              }
            }}
            style={({ pressed }) => [
              styles.option,
              selected && styles.selectedOption,
              pressed &&
                !selected &&
                styles.pressedOption,
            ]}
          >
            <Text
              style={[
                styles.label,
                selected && styles.selectedLabel,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 16,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },

  option: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },

  selectedOption: {
    backgroundColor: colors.primary,
  },

  pressedOption: {
    backgroundColor: colors.surfaceBorder,
  },

  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },

  selectedLabel: {
    color: colors.onPrimary,
    fontWeight: '700',
  },

  disabled: {
    opacity: 0.6,
  },

});
