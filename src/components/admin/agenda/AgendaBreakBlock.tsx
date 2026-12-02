import React from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

type Props = {
  startTime: string;
  endTime: string;
  label?: string;
  compact?: boolean;
};

export default function AgendaBreakBlock({
  startTime,
  endTime,
  label = 'Descanso',
  compact = false,
}: Props) {

  return (
    <View
      accessible
      accessibilityLabel={
        `${label}, de ${startTime} a ${endTime}`
      }
      style={[
        styles.container,
        compact && styles.compact,
      ]}
    >
      {!compact && (
        <Ionicons
          name="time-outline"
          size={18}
          color={colors.textMuted}
        />
      )}

      <View style={styles.content}>

        <Text
          style={[
            styles.label,
            compact && styles.compactText,
          ]}
        >
          {label}
        </Text>

        {!compact && (
          <Text style={styles.time}>
            {startTime} – {endTime}
          </Text>
        )}

      </View>
    </View>
  );
}

const styles = StyleSheet.create({

  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },

  compact: {
    minHeight: 30,
    padding: 4,
    borderRadius: 6,
  },

  content: {
    alignItems: 'center',
    flexShrink: 1,
    gap: 3,
  },

  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },

  time: {
    fontSize: 11,
    color: colors.textMuted,
  },

  compactText: {
    fontSize: 9,
  },

});
