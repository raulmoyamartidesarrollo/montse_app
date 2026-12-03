import React from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import type {
  SessionPackageSummary,
} from '../../../types/sessionPackages';

// ==================================================
// PROPIEDADES
// ==================================================

interface Props {
  summary: SessionPackageSummary;
}

// ==================================================
// COMPONENTE
// ==================================================

export default function PatientSessionPackageSummary({
  summary,
}: Props) {

  const consumedPercentage =
    summary.totalSessions > 0
      ? Math.min(
          100,
          Math.round(
            summary.usedSessions /
              summary.totalSessions *
              100
          )
        )
      : 0;

  return (
    <View style={styles.container}>

      {/* CABECERA */}

      <View style={styles.header}>

        <View style={styles.headerIcon}>
          <Ionicons
            name="ticket-outline"
            size={24}
            color={colors.primary}
          />
        </View>

        <View style={styles.headerContent}>
          <Text style={styles.title}>
            Bonos y sesiones
          </Text>

          <Text style={styles.subtitle}>
            Saldo acumulado del paciente
          </Text>
        </View>

      </View>

      {/* CONTADORES */}

      <View style={styles.counters}>

        <View style={[
          styles.counter,
          styles.availableCounter,
        ]}>

          <Text style={[
            styles.counterValue,
            styles.availableValue,
          ]}>
            {summary.remainingSessions}
          </Text>

          <Text style={styles.counterLabel}>
            Disponibles
          </Text>

        </View>

        <View style={styles.counter}>

          <Text style={styles.counterValue}>
            {summary.usedSessions}
          </Text>

          <Text style={styles.counterLabel}>
            Consumidas
          </Text>

        </View>

      </View>

      {/* PROGRESO */}

      {summary.totalSessions > 0 && (
        <View style={styles.progressSection}>

          <View style={styles.progressHeader}>

            <Text style={styles.progressLabel}>
              Sesiones utilizadas
            </Text>

            <Text style={styles.progressPercentage}>
              {consumedPercentage} %
            </Text>

          </View>

          <View
            style={styles.progressTrack}
            accessibilityRole="progressbar"
            accessibilityLabel="Sesiones utilizadas"
            accessibilityValue={{
              min: 0,
              max: 100,
              now: consumedPercentage,
            }}
          >

            <View
              style={[
                styles.progressFill,
                {
                  width: `${consumedPercentage}%`,
                },
              ]}
            />

          </View>

          <Text style={styles.progressDescription}>
            {summary.usedSessions} de {summary.totalSessions}
            {' sesiones contratadas'}
          </Text>

        </View>
      )}

      {/* BONOS ACTIVOS */}

      <View style={styles.footer}>

        <Ionicons
          name={
            summary.activePackages > 0
              ? 'checkmark-circle-outline'
              : 'information-circle-outline'
          }
          size={19}
          color={colors.secondary}
        />

        <Text style={styles.footerText}>

          {summary.activePackages === 0
            ? 'Sin bonos activos'
            : summary.activePackages === 1
              ? '1 bono activo'
              : `${summary.activePackages} bonos activos`}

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
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 18,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 20,
  },

  headerIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerContent: {
    flex: 1,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
  },

  subtitle: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },

  counters: {
    flexDirection: 'row',
    gap: 12,
  },

  counter: {
    flex: 1,
    paddingVertical: 18,
    paddingHorizontal: 8,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    alignItems: 'center',
  },

  availableCounter: {
    backgroundColor: colors.secondaryContainer,
  },

  counterValue: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 30,
    color: colors.text,
  },

  availableValue: {
    color: colors.secondary,
  },

  counterLabel: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 5,
  },

  progressSection: {
    marginTop: 20,
  },

  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },

  progressLabel: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    color: colors.textSecondary,
  },

  progressPercentage: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 12,
    color: colors.primary,
  },

  progressTrack: {
    height: 9,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },

  progressFill: {
    height: '100%',
    borderRadius: 10,
    backgroundColor: colors.primary,
  },

  progressDescription: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 8,
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    marginTop: 18,
    paddingTop: 14,
  },

  footerText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.secondary,
    flex: 1,
  },

});
