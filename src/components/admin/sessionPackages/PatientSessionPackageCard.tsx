import React from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

// ==================================================
// PROPIEDADES
// ==================================================

interface Props {
  sessionPackage: {
    id: string;
    totalSessions: number;
    usedSessions: number;
    remainingSessions: number;
    priceCents: number;
    purchasedAt: string;
    status: 'active' | 'exhausted' | 'cancelled';
  };

  isNext: boolean;
}

// ==================================================
// FORMATEADORES
// ==================================================

function formatPrice(priceCents: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
  }).format(priceCents / 100);
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Fecha no disponible';
  }

  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Madrid',
  }).format(date);
}

// ==================================================
// COMPONENTE
// ==================================================

export default function PatientSessionPackageCard({
  sessionPackage,
  isNext,
}: Props) {

  const {
    totalSessions,
    usedSessions,
    remainingSessions,
    priceCents,
    purchasedAt,
    status,
  } = sessionPackage;

  const isActive = status === 'active';

  const isCancelled = status === 'cancelled';

  const showNext = isNext && isActive &&
    remainingSessions > 0;

  const percentage = totalSessions > 0
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(
            usedSessions / totalSessions * 100
          )
        )
      )
    : 0;

  const statusLabel =
    status === 'active'
      ? 'Activo'
      : status === 'exhausted'
        ? 'Agotado'
        : 'Cancelado';

  const statusColor =
    isActive
      ? colors.secondary
      : isCancelled
        ? colors.error
        : colors.textMuted;

  return (
    <View
      style={[
        styles.container,
        showNext && styles.nextContainer,
      ]}
    >

      {/* CABECERA */}

      <View style={styles.header}>

        <View style={styles.iconContainer}>
          <Ionicons
            name="ticket-outline"
            size={23}
            color={colors.primary}
          />
        </View>

        <View style={styles.headerContent}>

          <Text style={styles.title}>
            Bono de {totalSessions} sesiones
          </Text>

          <Text style={styles.purchaseDate}>
            Compra: {formatDate(purchasedAt)}
          </Text>

        </View>

        <View style={[
          styles.statusBadge,
          isActive && styles.activeBadge,
        ]}>

          <Text style={[
            styles.statusText,
            { color: statusColor },
          ]}>
            {statusLabel}
          </Text>

        </View>

      </View>

      {/* SIGUIENTE BONO FIFO */}

      {showNext && (
        <View style={styles.nextBadge}>

          <Ionicons
            name="checkmark-circle-outline"
            size={17}
            color={colors.secondary}
          />

          <Text style={styles.nextText}>
            Próximo bono a utilizar
          </Text>

        </View>
      )}

      {/* SALDO */}

      <View style={styles.balanceSection}>

        <Text style={[
          styles.balanceValue,
          { color: statusColor },
        ]}>
          {isCancelled ? 0 : remainingSessions}
        </Text>

        <Text style={styles.balanceLabel}>
          de {totalSessions} sesiones disponibles
        </Text>

      </View>

      {/* PROGRESO */}

      {!isCancelled && (
        <>
          <View
            style={styles.progressTrack}
            accessibilityRole="progressbar"
            accessibilityLabel="Sesiones consumidas"
            accessibilityValue={{
              min: 0,
              max: 100,
              now: percentage,
            }}
          >

            <View style={[
              styles.progressFill,
              { width: `${percentage}%` },
            ]} />

          </View>

          <View style={styles.progressLabels}>

            <Text style={styles.progressText}>
              {usedSessions} consumidas
            </Text>

            <Text style={styles.progressText}>
              {percentage} %
            </Text>

          </View>
        </>
      )}

      {isCancelled && (
        <Text style={styles.cancelledText}>
          Este bono ya no se puede utilizar.
        </Text>
      )}

      {/* INFORMACIÓN ECONÓMICA */}

      <View style={styles.footer}>

        <View style={styles.priceLabelContainer}>

          <Ionicons
            name="wallet-outline"
            size={18}
            color={colors.textSecondary}
          />

          <Text style={styles.priceLabel}>
            Importe de compra
          </Text>

        </View>

        <Text style={styles.priceValue}>
          {formatPrice(priceCents)}
        </Text>

      </View>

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
    padding: 16,
    marginBottom: 12,
  },

  nextContainer: {
    borderColor: colors.secondary,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerContent: {
    flex: 1,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 13,
    color: colors.text,
  },

  purchaseDate: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },

  statusBadge: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },

  activeBadge: {
    backgroundColor: colors.secondaryContainer,
  },

  statusText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 10,
  },

  nextBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.secondaryContainer,
    borderRadius: 9,
    padding: 10,
    marginTop: 14,
  },

  nextText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 11,
    color: colors.secondary,
    flex: 1,
  },

  balanceSection: {
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 16,
  },

  balanceValue: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 34,
  },

  balanceLabel: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },

  progressTrack: {
    height: 8,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 8,
    overflow: 'hidden',
  },

  progressFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: 8,
  },

  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },

  progressText: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 11,
    color: colors.textSecondary,
  },

  cancelledText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.error,
    textAlign: 'center',
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    paddingTop: 14,
    marginTop: 16,
  },

  priceLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },

  priceLabel: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
    flexShrink: 1,
  },

  priceValue: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
  },

});
