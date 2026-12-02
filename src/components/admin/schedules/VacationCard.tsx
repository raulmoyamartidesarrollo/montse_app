import React from 'react';

import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import type {
  CenterVacation,
} from '../../../types/centerVacations';

import {
  formatVacationRange,
  getVacationDurationDays,
  getVacationStatus,
} from '../../../utils/centerVacationDates';

// ==================================================
// PROPIEDADES
// ==================================================

type Props = {
  vacation: CenterVacation;
  onEdit?: () => void;
  onDelete?: () => void;
  disabled?: boolean;
  deleting?: boolean;
};

// ==================================================
// COMPONENTE
// ==================================================

export default function VacationCard({
  vacation,
  onEdit,
  onDelete,
  disabled = false,
  deleting = false,
}: Props) {
  const status = getVacationStatus(vacation);

  const duration =
    getVacationDurationDays(vacation);

  const rangeLabel =
    formatVacationRange(vacation);

  const actionsDisabled =
    disabled || deleting;

  const canEdit =
    status !== 'past' &&
    Boolean(onEdit);

  const canDelete =
    status === 'upcoming' &&
    Boolean(onDelete);

  const hasActions =
    canEdit || canDelete;

  const statusLabel =
    status === 'current'
      ? 'En curso'
      : status === 'upcoming'
        ? 'Programadas'
        : 'Finalizadas';

  return (
    <View style={styles.card}>

      {/* ESTADO */}

      <View
        style={[
          styles.statusBadge,

          status === 'upcoming' &&
            styles.upcomingBadge,

          status === 'current' &&
            styles.currentBadge,

          status === 'past' &&
            styles.pastBadge,
        ]}
      >
        <Ionicons
          name={
            status === 'upcoming'
              ? 'calendar-outline'
              : status === 'current'
                ? 'sunny-outline'
                : 'checkmark-circle-outline'
          }
          size={14}
          color={
            status === 'past'
              ? colors.textMuted
              : status === 'current'
                ? colors.primary
                : colors.secondary
          }
        />

        <Text
          style={[
            styles.statusText,

            status === 'upcoming' &&
              styles.upcomingText,

            status === 'current' &&
              styles.currentText,

            status === 'past' &&
              styles.pastText,
          ]}
        >
          {statusLabel}
        </Text>
      </View>

      {/* PERIODO */}

      <Text style={styles.title}>
        {rangeLabel}
      </Text>

      {/* DURACIÓN */}

      <View style={styles.durationRow}>
        <Ionicons
          name="calendar-outline"
          size={17}
          color={colors.secondary}
        />

        <Text style={styles.duration}>
          {duration} {duration === 1 ? 'día' : 'días'}
        </Text>
      </View>

      {/* MOTIVO */}

      {vacation.reason.trim().length > 0 && (
        <View style={styles.reasonContainer}>
          <Text style={styles.reasonLabel}>
            Motivo
          </Text>

          <Text style={styles.reasonText}>
            {vacation.reason}
          </Text>
        </View>
      )}

      {/* ACCIONES */}

      {hasActions && (
        <View style={styles.actions}>

          {canEdit && (
            <Pressable
              style={[
                styles.actionButton,
                actionsDisabled &&
                  styles.disabledAction,
              ]}
              onPress={onEdit}
              disabled={actionsDisabled}
              accessibilityRole="button"
              accessibilityLabel={
                `Editar vacaciones: ${rangeLabel}`
              }
              accessibilityState={{
                disabled: actionsDisabled,
              }}
            >
              <Ionicons
                name="create-outline"
                size={19}
                color={colors.primary}
              />

              <Text style={styles.editText}>
                Editar
              </Text>
            </Pressable>
          )}

          {canDelete && (
            <Pressable
              style={[
                styles.actionButton,
                actionsDisabled &&
                  styles.disabledAction,
              ]}
              onPress={onDelete}
              disabled={actionsDisabled}
              accessibilityRole="button"
              accessibilityLabel={
                `Eliminar vacaciones: ${rangeLabel}`
              }
              accessibilityState={{
                disabled: actionsDisabled,
                busy: deleting,
              }}
            >
              {deleting ? (
                <ActivityIndicator
                  size="small"
                  color={colors.error}
                />
              ) : (
                <Ionicons
                  name="trash-outline"
                  size={19}
                  color={colors.error}
                />
              )}

              <Text style={styles.deleteText}>
                {deleting
                  ? 'Eliminando...'
                  : 'Eliminar'}
              </Text>
            </Pressable>
          )}

        </View>
      )}

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 16,
    marginBottom: 12,
  },

  statusBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
    gap: 6,
  },

  upcomingBadge: {
    backgroundColor: colors.secondaryContainer,
  },

  currentBadge: {
    backgroundColor: colors.primaryContainer,
  },

  pastBadge: {
    backgroundColor: colors.surfaceMuted,
  },

  statusText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 11,
  },

  upcomingText: {
    color: colors.secondary,
  },

  currentText: {
    color: colors.primary,
  },

  pastText: {
    color: colors.textMuted,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },

  durationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
  },

  duration: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.secondary,
  },

  reasonContainer: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
  },

  reasonLabel: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 11,
    color: colors.textMuted,
    marginBottom: 5,
  },

  reasonText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
  },

  actions: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    marginTop: 16,
    paddingTop: 8,
    gap: 10,
  },

  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 6,
    gap: 7,
  },

  disabledAction: {
    opacity: 0.45,
  },

  editText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.primary,
  },

  deleteText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 13,
    color: colors.error,
  },
});
