import React from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  title: string;
  subtitle?: string;

  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;

  previousDisabled?: boolean;
  nextDisabled?: boolean;
  todayDisabled?: boolean;
  disabled?: boolean;
};

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaDateNavigation({
  title,
  subtitle,
  onPrevious,
  onNext,
  onToday,
  previousDisabled = false,
  nextDisabled = false,
  todayDisabled = false,
  disabled = false,
}: Props) {

  return (
    <View style={styles.container}>

      <View style={styles.navigationRow}>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Periodo anterior"
          disabled={disabled || previousDisabled}
          onPress={onPrevious}
          style={({ pressed }) => [
            styles.arrowButton,

            pressed && styles.pressedButton,

            (disabled || previousDisabled) &&
              styles.disabledButton,
          ]}
        >
          <Ionicons
            name="chevron-back"
            size={22}
            color={colors.primary}
          />
        </Pressable>

        <View style={styles.dateContainer}>

          <Text
            style={styles.title}
            accessibilityRole="header"
          >
            {title}
          </Text>

          {subtitle ? (
            <Text style={styles.subtitle}>
              {subtitle}
            </Text>
          ) : null}

        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Periodo siguiente"
          disabled={disabled || nextDisabled}
          onPress={onNext}
          style={({ pressed }) => [
            styles.arrowButton,

            pressed && styles.pressedButton,

            (disabled || nextDisabled) &&
              styles.disabledButton,
          ]}
        >
          <Ionicons
            name="chevron-forward"
            size={22}
            color={colors.primary}
          />
        </Pressable>

      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Volver a la fecha de hoy"
        disabled={disabled || todayDisabled}
        onPress={onToday}
        style={({ pressed }) => [
          styles.todayButton,

          pressed && styles.pressedButton,

          (disabled || todayDisabled) &&
            styles.disabledButton,
        ]}
      >
        <Ionicons
          name="today-outline"
          size={16}
          color={colors.primary}
        />

        <Text style={styles.todayLabel}>
          Hoy
        </Text>

      </Pressable>

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    gap: 8,
  },

  navigationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  arrowButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  dateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },

  subtitle: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },

  todayButton: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    gap: 6,
  },

  todayLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },

  pressedButton: {
    backgroundColor: colors.surfaceMuted,
  },

  disabledButton: {
    opacity: 0.4,
  },

});
