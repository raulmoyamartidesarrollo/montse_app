import React from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import type {
  AvailabilityDay,
} from '../../../types/centerAppointments';

// ==================================================
// TIPOS
// ==================================================

type Props = {
  day: AvailabilityDay;
};

type DayPresentation = {
  title: string;

  description?: string;

  background: string;

  foreground: string;

  icon: React.ComponentProps<typeof Ionicons>['name'];
};

// ==================================================
// PRESENTACION DEL ESTADO DEL DIA
// ==================================================

function resolveDayPresentation(
  day: AvailabilityDay,
  availableSlots: number,
  occupiedSlots: number
): DayPresentation {

  if (day.source === 'vacation') {
    return {
      title: 'Vacaciones',
      description: 'Centro cerrado por vacaciones.',
      background: '#FFF4D9',
      foreground: '#A67C25',
      icon: 'sunny-outline',
    };
  }

  if (day.source === 'unconfigured') {
    return {
      title: 'Horario no configurado',
      description: 'No hay un horario definido para esta fecha.',
      background: colors.surfaceMuted,
      foreground: colors.textMuted,
      icon: 'help-circle-outline',
    };
  }

  if (day.closed) {
    return {
      title:
        day.source === 'special'
          ? 'Cierre excepcional'
          : 'Centro cerrado',

      description:
        day.source === 'special'
          ? 'El centro permanece cerrado en esta fecha.'
          : 'Día de cierre según el horario habitual.',

      background: '#FBE9E7',
      foreground: '#A65D56',
      icon: 'lock-closed-outline',
    };
  }

  if (day.source === 'special') {
    return {
      title: 'Horario especial',
      description: 'Horario diferente al habitual.',
      background: '#F1EAF8',
      foreground: '#80649D',
      icon: 'time-outline',
    };
  }

  if (
    availableSlots === 0 &&
    occupiedSlots > 0
  ) {
    return {
      title: 'Sin huecos disponibles',
      description: 'No quedan horas libres reservables.',
      background: '#E8EFF8',
      foreground: '#547DA8',
      icon: 'calendar-outline',
    };
  }

  return {
    title: 'Horario habitual',
    background: '#E7EFE3',
    foreground: '#71916A',
    icon: 'calendar-outline',
  };
}

// ==================================================
// COMPONENTE
// ==================================================

export default function AgendaDayStatus({
  day,
}: Props) {

  const isOpenDay =
    !day.closed &&
    day.source !== 'vacation' &&
    day.source !== 'unconfigured';

  const availableSlots = isOpenDay
    ? day.slots.filter(
        (slot) => slot.status === 'available'
      ).length
    : 0;

  const occupiedSlots = isOpenDay
    ? day.slots.filter(
        (slot) => slot.status === 'occupied'
      ).length
    : 0;

  const presentation =
    resolveDayPresentation(
      day,
      availableSlots,
      occupiedSlots
    );

  const reason = day.reason.trim();

  const showReason =
    reason.length > 0 &&
    reason !== presentation.title &&
    reason !== presentation.description;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor:
            presentation.background,
        },
      ]}
    >

      {/* CABECERA */}

      <View style={styles.header}>

        <View style={styles.iconContainer}>

          <Ionicons
            name={presentation.icon}
            size={22}
            color={presentation.foreground}
          />

        </View>

        <View style={styles.titleContainer}>

          <Text
            style={[
              styles.title,
              {
                color: presentation.foreground,
              },
            ]}
          >
            {presentation.title}
          </Text>

          {presentation.description && (

            <Text style={styles.description}>
              {presentation.description}
            </Text>

          )}

        </View>

      </View>

      {/* MOTIVO AUTORIZADO */}

      {showReason && (

        <Text style={styles.reason}>
          {reason}
        </Text>

      )}

      {/* FRANJAS HORARIAS */}

      {isOpenDay &&
        day.periods.length > 0 && (

        <View style={styles.periodsContainer}>

          <Text style={styles.sectionLabel}>
            Horario de apertura
          </Text>

          {day.periods.map((period, index) => (

            <View
              key={`${period.start}-${period.end}-${index}`}
              style={styles.periodRow}
            >

              <Ionicons
                name="time-outline"
                size={15}
                color={presentation.foreground}
              />

              <Text style={styles.periodText}>
                {period.start} - {period.end}
              </Text>

            </View>

          ))}

        </View>

      )}

      {/* DISPONIBILIDAD */}

      {isOpenDay ? (

        <View style={styles.availabilityContainer}>

          <Text style={styles.availability}>

            {availableSlots === 1
              ? '1 hueco disponible'
              : `${availableSlots} huecos disponibles`}

          </Text>

          {occupiedSlots > 0 && (

            <Text style={styles.occupied}>

              {occupiedSlots === 1
                ? '1 hueco ocupado'
                : `${occupiedSlots} huecos ocupados`}

            </Text>

          )}

          {availableSlots === 0 && (

            <Text style={styles.description}>
              No hay horas reservables en esta fecha.
            </Text>

          )}

        </View>

      ) : (

        <View style={styles.closedNotice}>

          <Ionicons
            name="information-circle-outline"
            size={17}
            color={presentation.foreground}
          />

          <Text style={styles.closedNoticeText}>
            No se pueden realizar nuevas citas.
          </Text>

        </View>

      )}

    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    borderRadius: 16,
    padding: 14,
    gap: 12,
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
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  titleContainer: {
    flex: 1,
    gap: 4,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
  },

  description: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },

  reason: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },

  periodsContainer: {
    gap: 7,
  },

  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },

  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  periodText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },

  availabilityContainer: {
    gap: 5,
  },

  availability: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.secondary,
  },

  occupied: {
    fontSize: 12,
    fontWeight: '600',
    color: '#547DA8',
  },

  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  closedNoticeText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
  },

});
