import React from 'react';

import {
  AppState,
} from 'react-native';

import {
  useNavigation,
} from '@react-navigation/native';

import type {
  BottomTabNavigationProp,
} from '@react-navigation/bottom-tabs';

import type {
  AdminAgendaAction,
  AdminTabParamList,
} from '../../navigation/AdminNavigator';

import {
  getAdminNavigationGuard,
} from '../../navigation/AdminNavigationGuard';

import AgendaAppointmentCard from
  '../../components/admin/agenda/AgendaAppointmentCard';

import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { colors } from '../../theme/colors';

import AdminHeader from '../../components/admin/AdminHeader';

import HomeDashboardStats from '../../components/admin/home/HomeDashboardStats';

import HomeUpcomingAppointmentCard from '../../components/admin/home/HomeUpcomingAppointmentCard';

import {
  useAdminHome,
} from '../../hooks/useAdminHome';

import {
  formatCenterDate,
  getCenterTodayISO,
} from '../../utils/centerScheduleDates';

export default function AdminHomeScreen() {

  const insets = useSafeAreaInsets();

  const navigation = useNavigation<
    BottomTabNavigationProp<AdminTabParamList, 'Inicio'>
  >();

  const navigateSafely = (
    action: () => void
  ) => {

    const execute = () => {
      if (
        navigation.isFocused() &&
        AppState.currentState === 'active'
      ) {
        action();
      }
    };

    const guard = getAdminNavigationGuard();

    if (guard?.shouldPreventNavigation()) {
      guard.confirmNavigation(execute);
      return;
    }

    execute();
  };

  const openAgenda = (
    action: AdminAgendaAction
  ) => {
    navigateSafely(() => {
      navigation.navigate('Agenda', {
        action,
      });
    });
  };

  const {
    data,
    todayAppointments,
    todayAppointmentsError,
    loading,
    refreshing,
    error,
    refresh,
    retry,
  } = useAdminHome();

  const todayISO =
    data?.dateISO ?? getCenterTodayISO();

  const today = formatCenterDate(
    todayISO,
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }
  );

  // Mostrar carga completa solo si no existen datos.
  const busy =
    loading && !data;

  const appointments =
    data?.upcoming.appointments ?? [];

  return (
    <View style={styles.container}>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top,
            paddingBottom: 120 + insets.bottom,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >

        <AdminHeader
          subtitle="Gestión de la clínica"
          onOpenAccount={() =>
            navigateSafely(() => {
              navigation.navigate('Mas', {
                screen: 'Account',
                initial: false,
              });
            })
          }
        />

        <View style={styles.section}>

          <Text style={styles.eyebrow}>
            RESUMEN GENERAL
          </Text>

          <Text style={styles.heading}>
            {data
              ? `Bienvenido a ${data.center.name}`
              : 'Bienvenido a MA'}
          </Text>

          <Text style={styles.date}>
            {today}
          </Text>

        </View>

        {data && error ? (
          <View style={styles.dailyMessage}>

            <Text style={styles.dailyMessageText}>
              No se han podido actualizar los datos.
              Se muestra la última información disponible.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={retry}
            >
              <Text style={styles.sectionLinkText}>
                Actualizar
              </Text>
            </Pressable>

          </View>
        ) : null}

        <HomeDashboardStats
          metrics={data?.metrics ?? null}
          loading={busy}
          testMetrics={
            data?.permissions.canViewCenterMetrics === false &&
            data.permissions.canViewTestMetrics === true
          }
        />

        <View style={styles.section}>

          <Text style={styles.sectionTitle}>
            Accesos rápidos
          </Text>

          <View style={styles.quickActions}>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                openAgenda({
                  type: 'create',
                  dateISO: getCenterTodayISO(),
                })
              }
              style={({ pressed }) => [
                styles.action,
                pressed && styles.actionPressed,
              ]}
            >
              <Ionicons
                name="add-circle-outline"
                size={25}
                color={colors.primary}
              />
              <Text style={styles.actionText}>
                Nueva cita
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                openAgenda({
                  type: 'day',
                  dateISO: getCenterTodayISO(),
                })
              }
              style={({ pressed }) => [
                styles.action,
                pressed && styles.actionPressed,
              ]}
            >
              <Ionicons
                name="calendar-outline"
                size={25}
                color={colors.primary}
              />
              <Text style={styles.actionText}>
                Agenda
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                navigateSafely(() =>
                  navigation.navigate('Pacientes', {
                    screen: 'PatientsList',
                  })
                )
              }
              style={({ pressed }) => [
                styles.action,
                pressed && styles.actionPressed,
              ]}
            >
              <Ionicons
                name="people-outline"
                size={25}
                color={colors.primary}
              />
              <Text style={styles.actionText}>
                Pacientes
              </Text>
            </Pressable>

          </View>

        </View>

        <View style={styles.section}>

          <View style={styles.sectionHeading}>

            <Text style={styles.sectionTitle}>
              Citas de hoy
              {!busy && data && !todayAppointmentsError
                ? ` (${todayAppointments.length})`
                : ''}
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                openAgenda({
                  type: 'day',
                  dateISO: getCenterTodayISO(),
                })
              }
              style={styles.sectionLink}
            >
              <Text style={styles.sectionLinkText}>
                Ver agenda
              </Text>

              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.primary}
              />
            </Pressable>

          </View>

          {busy ? (

            <View style={styles.dailyMessage}>
              <ActivityIndicator
                color={colors.primary}
              />
              <Text style={styles.dailyMessageText}>
                Cargando citas de hoy...
              </Text>
            </View>

          ) : (!data && error) || todayAppointmentsError ? (

            <View style={styles.dailyMessage}>
              <Text style={styles.dailyMessageText}>
                {todayAppointmentsError ??
                  'No se han podido cargar las citas.'}
              </Text>

              <Pressable
                accessibilityRole="button"
                onPress={retry}
              >
                <Text style={styles.sectionLinkText}>
                  Reintentar
                </Text>
              </Pressable>
            </View>

          ) : todayAppointments.length > 0 ? (

            <View style={styles.appointmentList}>

              {todayAppointments.map((appointment) => (

                <AgendaAppointmentCard
                  key={appointment.id}
                  appointment={appointment}
                  compact
                  onPress={(selected) =>
                    openAgenda({
                      type: 'appointment',
                      dateISO: selected.dateISO,
                      appointmentId: selected.id,
                    })
                  }
                />

              ))}

            </View>

          ) : (

            <View style={styles.dailyMessage}>

              <Ionicons
                name="calendar-outline"
                size={24}
                color={colors.secondary}
              />

              <Text style={styles.dailyMessageText}>
                No hay citas de hoy disponibles para consultar.
              </Text>

            </View>

          )}

        </View>

        <View style={styles.section}>

          <View style={styles.sectionHeading}>

            <Text style={styles.sectionTitle}>
              Próximas citas
            </Text>

            <Ionicons
              name="calendar-clear-outline"
              size={20}
              color={colors.secondary}
            />

          </View>

          {busy ? (

            <View style={styles.emptyCard}>

              <ActivityIndicator
                size="large"
                color={colors.primary}
              />

              <Text style={styles.emptyTitle}>
                Cargando citas
              </Text>

              <Text style={styles.emptyDescription}>
                Recuperando el resumen de la clínica.
              </Text>

            </View>

          ) : error && !data ? (

            <View style={styles.emptyCard}>

              <Ionicons
                name="alert-circle-outline"
                size={34}
                color={colors.error}
              />

              <Text style={styles.emptyTitle}>
                No se han podido cargar los datos
              </Text>

              <Text style={styles.emptyDescription}>
                {error}
              </Text>

              <Pressable
                accessibilityRole="button"
                onPress={retry}
                style={({ pressed }) => [
                  styles.retryButton,
                  pressed && styles.retryPressed,
                ]}
              >

                <Ionicons
                  name="refresh-outline"
                  size={18}
                  color={colors.onPrimary}
                />

                <Text style={styles.retryText}>
                  Reintentar
                </Text>

              </Pressable>

            </View>

          ) : data && appointments.length > 0 ? (

            <View style={styles.appointmentList}>

              {appointments.map((appointment) => (
                <HomeUpcomingAppointmentCard
                  key={appointment.appointmentId}
                  appointment={appointment}
                  todayISO={todayISO}
                  onPress={() =>
                    openAgenda({
                      type: 'appointment',
                      dateISO: appointment.dateISO,
                      appointmentId: appointment.appointmentId,
                    })
                  }
                />
              ))}

            </View>

          ) : (

            <View style={styles.emptyCard}>

              <Ionicons
                name="calendar-outline"
                size={34}
                color={colors.primary}
              />

              <Text style={styles.emptyTitle}>
                {data
                  ? 'No hay próximas citas'
                  : 'Resumen no disponible'}
              </Text>

              <Text style={styles.emptyDescription}>
                {data
                  ? 'No tienes próximas citas disponibles para consultar en los siguientes 30 días.'
                  : 'Actualiza la pantalla para recuperar los datos de la clínica.'}
              </Text>

            </View>

          )}

        </View>

      </ScrollView>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: 120,
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 24,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    color: colors.secondary,
  },
  heading: {
    fontSize: 29,
    fontWeight: '700',
    color: colors.text,
    marginTop: 8,
  },
  date: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 6,
    textTransform: 'capitalize',
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quickActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  action: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 18,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  actionPressed: {
    opacity: 0.7,
    backgroundColor: colors.surfaceMuted,
  },

  sectionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 8,
  },

  sectionLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },

  dailyMessage: {
    marginTop: 16,
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    gap: 10,
  },

  dailyMessageText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },

  actionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 30,
    marginTop: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: 14,
  },
  emptyDescription: {
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 8,
  },

  appointmentList: {
    marginTop: 16,
    gap: 12,
  },

  retryButton: {
    marginTop: 18,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  retryPressed: {
    backgroundColor: colors.primaryPressed,
  },

  retryText: {
    color: colors.onPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
});
