import React from 'react';

import {
  StyleSheet,
  View,
} from 'react-native';

import DashboardStatCard from '../DashboardStatCard';

import type {
  AdminHomeMetrics,
  AdminHomeOccupancy,
} from '../../../types/adminHome';

type Props = {
  metrics: AdminHomeMetrics | null;
  loading: boolean;

  testMetrics?: boolean;
};

function formatCount(
  value: number | null | undefined
): string {
  return typeof value === 'number'
    ? String(value)
    : '—';
}

function getOccupancySubtitle(
  occupancy: AdminHomeOccupancy
): string {

  switch (occupancy.status) {

    case 'open':
      return 'Jornada reservada';

    case 'closed':
      return 'Centro cerrado';

    case 'vacation':
      return 'Vacaciones';

    case 'unconfigured':
      return 'Sin horario';

    case 'no_slots':
      return 'Sin huecos';

    case 'restricted':
      return 'No disponible';
  }
}

export default function HomeDashboardStats({
  metrics,
  loading,
  testMetrics = false,
}: Props) {

  const fallbackSubtitle =
    loading
      ? 'Cargando...'
      : 'No disponible';

  const occupancy =
    metrics?.occupancy;

  const occupancyValue =
    typeof occupancy?.percentage === 'number'
      ? `${occupancy.percentage}%`
      : '—';

  return (
    <View style={styles.stats}>

      <DashboardStatCard
        title="Citas hoy"
        value={formatCount(metrics?.appointmentsToday)}
        subtitle={
          typeof metrics?.appointmentsToday === 'number'
            ? (
                testMetrics
                  ? 'De prueba'
                  : 'Total del día'
              )
            : fallbackSubtitle
        }
        icon="calendar-outline"
      />

      <DashboardStatCard
        title="Pendientes"
        value={formatCount(metrics?.pendingToday)}
        subtitle={
          typeof metrics?.pendingToday === 'number'
            ? (
                testMetrics
                  ? 'De prueba'
                  : 'Por confirmar'
              )
            : fallbackSubtitle
        }
        icon="time-outline"
      />

      <DashboardStatCard
        title="Ocupación"
        value={occupancyValue}
        subtitle={
          occupancy
            ? (
                testMetrics && occupancy.status === 'open'
                  ? 'De prueba'
                  : getOccupancySubtitle(occupancy)
              )
            : fallbackSubtitle
        }
        icon="stats-chart-outline"
      />

    </View>
  );
}

const styles = StyleSheet.create({
  stats: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    marginTop: 24,
  },
});
