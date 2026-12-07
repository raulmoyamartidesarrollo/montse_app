import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { useFocusEffect } from '@react-navigation/native';

import { colors } from '../../theme/colors';

import {
  getPatientAppointmentClinicalSession,
  type GetAppointmentClinicalSessionResponse,
} from '../../services/clinicalSessions';

// ==================================================
// PROPIEDADES
// ==================================================

interface Props {
  clientId: string;
  appointmentId: string;
  episodeId: string;
  sessionId: string;

  onBack: () => void;

  onOpenEpisode: (episodeId: string) => void;
}

// ==================================================
// ESTADOS DE CONSULTA
// ==================================================

type ConsultationState =
  | { type: 'loading' }
  | { type: 'hidden' }
  | { type: 'error'; message: string }
  | {
      type: 'ready';
      data: GetAppointmentClinicalSessionResponse;
    };

// ==================================================
// UTILIDADES
// ==================================================

function formatSessionDate(value: string): string {
  return value.split('-').reverse().join('/');
}

function getConsultationError(error: unknown): string {
  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : '';

  switch (code) {
    case 'functions/unauthenticated':
      return 'Debes iniciar sesión para consultar esta información.';

    case 'functions/permission-denied':
      return 'No tienes permisos para consultar esta sesión clínica.';

    case 'functions/not-found':
      return 'La sesión clínica ya no está disponible.';

    case 'functions/failed-precondition':
      return 'La vinculación de esta sesión ha cambiado. Vuelve a consultar la cita.';

    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
      return 'No se ha podido conectar con el servidor. Inténtalo de nuevo.';

    default:
      return 'No se ha podido consultar la sesión clínica.';
  }
}

function getPainColor(value: number): string {
  if (value <= 3) return '#15803D';
  if (value <= 6) return '#B45309';
  return '#B91C1C';
}

// ==================================================
// CAMPO CLINICO DE SOLO LECTURA
// ==================================================

interface ClinicalFieldProps {
  title: string;
  value: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

function ClinicalField({
  title,
  value,
  icon,
}: ClinicalFieldProps) {
  return (
    <View style={styles.card}>
      <View style={styles.sectionHeader}>
        <Ionicons
          name={icon}
          size={21}
          color={colors.primary}
        />

        <Text style={styles.sectionTitle}>
          {title}
        </Text>
      </View>

      <Text
        style={[
          styles.fieldValue,
          !value.trim() && styles.emptyValue,
        ]}
      >
        {value.trim()
          ? value
          : 'Sin información registrada'}
      </Text>
    </View>
  );
}

// ==================================================
// COMPONENTE PRINCIPAL
// ==================================================

export default function AppointmentClinicalSessionDetail(
  props: Props
) {
  // Reiniciar completamente el contenido si cambia
  // cualquiera de los identificadores de la consulta.

  return (
    <AppointmentClinicalSessionContent
      key={JSON.stringify([
        props.clientId,
        props.appointmentId,
        props.episodeId,
        props.sessionId,
      ])}
      {...props}
    />
  );
}

function AppointmentClinicalSessionContent({
  clientId,
  appointmentId,
  episodeId,
  sessionId,
  onBack,
  onOpenEpisode,
}: Props) {
  const [state, setState] =
    useState<ConsultationState>({
      type: 'loading',
    });

  const mountedRef = useRef(false);
  const focusedRef = useRef(false);

  const foregroundRef = useRef(
    AppState.currentState === 'active'
  );

  const requestIdRef = useRef(0);

  const invalidateRequest = useCallback(() => {
    requestIdRef.current += 1;
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      invalidateRequest();
    };
  }, [invalidateRequest]);

  const loadSession = useCallback(async () => {
    if (
      !mountedRef.current ||
      !focusedRef.current ||
      !foregroundRef.current
    ) {
      return;
    }

    const requestId = ++requestIdRef.current;

    setState({ type: 'loading' });

    const isCurrentRequest = () =>
      mountedRef.current &&
      focusedRef.current &&
      foregroundRef.current &&
      requestIdRef.current === requestId;

    try {
      const result =
        await getPatientAppointmentClinicalSession({
          clientId,
          appointmentId,
          episodeId,
          sessionId,
        });

      if (!isCurrentRequest()) {
        return;
      }

      setState({
        type: 'ready',
        data: result,
      });
    } catch (error) {
      if (!isCurrentRequest()) {
        return;
      }

      // No registrar respuestas ni datos clinicos.
      setState({
        type: 'error',
        message: getConsultationError(error),
      });
    }
  }, [
    clientId,
    appointmentId,
    episodeId,
    sessionId,
  ]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;

      foregroundRef.current =
        AppState.currentState === 'active';

      if (foregroundRef.current) {
        void loadSession();
      } else {
        setState({ type: 'hidden' });
      }

      const subscription = AppState.addEventListener(
        'change',
        (nextState) => {
          const wasForeground =
            foregroundRef.current;

          foregroundRef.current =
            nextState === 'active';

          if (!foregroundRef.current) {
            invalidateRequest();

            if (mountedRef.current) {
              setState({ type: 'hidden' });
            }

            return;
          }

          if (!wasForeground) {
            void loadSession();
          }
        }
      );

      return () => {
        focusedRef.current = false;

        invalidateRequest();

        subscription.remove();

        if (mountedRef.current) {
          setState({ type: 'hidden' });
        }
      };
    }, [
      invalidateRequest,
      loadSession,
    ])
  );

  const handleOpenEpisode = () => {
    if (
      state.type !== 'ready' ||
      !focusedRef.current ||
      !foregroundRef.current ||
      AppState.currentState !== 'active'
    ) {
      return;
    }

    onOpenEpisode(
      state.data.episode.episodeId
    );
  };

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Volver"
        onPress={onBack}
        style={styles.backButton}
      >
        <Ionicons
          name="arrow-back-outline"
          size={20}
          color={colors.primary}
        />

        <Text style={styles.backButtonText}>
          Volver
        </Text>
      </Pressable>

      <View style={styles.titleContainer}>
        <View style={styles.titleIcon}>
          <Ionicons
            name="document-text-outline"
            size={26}
            color={colors.primary}
          />
        </View>

        <View style={styles.titleContent}>
          <Text style={styles.title}>
            Sesión clínica
          </Text>

          <Text style={styles.subtitle}>
            Sesión vinculada a una cita
          </Text>
        </View>
      </View>

      {state.type === 'hidden' ? (
        <View style={styles.card}>
          <Text style={styles.subtitle}>
            Información clínica protegida.
          </Text>
        </View>
      ) : state.type === 'loading' ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator
            size="large"
            color={colors.primary}
          />

          <Text style={styles.subtitle}>
            Consultando sesión clínica...
          </Text>
        </View>
      ) : state.type === 'error' ? (
        <View style={styles.card}>
          <Ionicons
            name="alert-circle-outline"
            size={28}
            color="#B45309"
          />

          <Text style={styles.errorTitle}>
            Consulta no disponible
          </Text>

          <Text style={styles.fieldValue}>
            {state.message}
          </Text>

          <Pressable
            accessibilityRole="button"
            style={styles.secondaryButton}
            onPress={() => void loadSession()}
          >
            <Ionicons
              name="refresh-outline"
              size={19}
              color={colors.primary}
            />

            <Text style={styles.secondaryButtonText}>
              Reintentar
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.linkNotice}>
            <Ionicons
              name="link-outline"
              size={22}
              color={colors.primaryPressed}
            />

            <View style={styles.titleContent}>
              <Text style={styles.linkTitle}>
                Sesión vinculada
              </Text>

              <Text style={styles.subtitle}>
                Fecha: {
                  formatSessionDate(
                    state.data.session.sessionDate
                  )
                }
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <Ionicons
                name="folder-open-outline"
                size={22}
                color={colors.primary}
              />

              <Text style={styles.sectionTitle}>
                Episodio clínico
              </Text>
            </View>

            <Text style={styles.episodeTitle}>
              {state.data.episode.title ||
                'Episodio clínico'}
            </Text>

            <View
              style={[
                styles.statusBadge,
                state.data.episode.status === 'open'
                  ? styles.openBadge
                  : styles.closedBadge,
              ]}
            >
              <Ionicons
                name={
                  state.data.episode.status === 'open'
                    ? 'checkmark-circle-outline'
                    : 'lock-closed-outline'
                }
                size={16}
                color={
                  state.data.episode.status === 'open'
                    ? '#15803D'
                    : colors.textSecondary
                }
              />

              <Text
                style={[
                  styles.statusText,
                  {
                    color:
                      state.data.episode.status === 'open'
                        ? '#15803D'
                        : colors.textSecondary,
                  },
                ]}
              >
                {
                  state.data.episode.status === 'open'
                    ? 'Abierto'
                    : 'Cerrado'
                }
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <Ionicons
                name="pulse-outline"
                size={23}
                color={colors.primary}
              />

              <Text style={styles.sectionTitle}>
                Nivel de dolor (EVA)
              </Text>
            </View>

            <View
              accessible
              accessibilityLabel={
                `Nivel de dolor: ${state.data.session.painLevel} de 10`
              }
              style={styles.painValueContainer}
            >
              <Text
                style={[
                  styles.painValue,
                  {
                    color: getPainColor(
                      state.data.session.painLevel
                    ),
                  },
                ]}
              >
                {state.data.session.painLevel}
              </Text>

              <Text style={styles.painMaximum}>
                /10
              </Text>
            </View>

            <View style={styles.painScale}>
              {Array.from(
                { length: 10 },
                (_, index) => {
                  const value = index + 1;

                  return (
                    <View
                      key={value}
                      style={[
                        styles.painSegment,
                        {
                          backgroundColor:
                            value <=
                            state.data.session.painLevel
                              ? getPainColor(value)
                              : '#E5E7EB',
                        },
                      ]}
                    />
                  );
                }
              )}
            </View>

            <View style={styles.painLabels}>
              <Text style={styles.subtitle}>
                Sin dolor
              </Text>

              <Text style={styles.subtitle}>
                Dolor máximo
              </Text>
            </View>
          </View>

          <ClinicalField
            title="Síntomas"
            value={state.data.session.symptoms}
            icon="body-outline"
          />

          <ClinicalField
            title="Tratamiento realizado"
            value={state.data.session.treatment}
            icon="medkit-outline"
          />

          <ClinicalField
            title="Ejercicios recomendados"
            value={state.data.session.exercises}
            icon="fitness-outline"
          />

          <ClinicalField
            title="Evolución"
            value={state.data.session.evolution}
            icon="trending-up-outline"
          />

          <Pressable
            accessibilityRole="button"
            onPress={handleOpenEpisode}
            style={styles.primaryButton}
          >
            <Ionicons
              name="folder-open-outline"
              size={21}
              color={colors.surface}
            />

            <Text style={styles.primaryButtonText}>
              Ver episodio completo
            </Text>

            <Ionicons
              name="chevron-forward-outline"
              size={19}
              color={colors.surface}
            />
          </Pressable>

          <Text style={styles.readOnlyNotice}>
            Consulta de solo lectura
          </Text>
        </>
      )}
    </View>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },

  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    minHeight: 44,
  },

  backButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },

  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  titleIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  titleContent: {
    flex: 1,
    gap: 5,
  },

  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },

  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },

  card: {
    padding: 18,
    gap: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: colors.surface,
  },

  loadingCard: {
    padding: 32,
    gap: 16,
    alignItems: 'center',
    borderRadius: 16,
    backgroundColor: colors.surface,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  sectionTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },

  fieldValue: {
    fontSize: 14,
    lineHeight: 23,
    color: colors.text,
  },

  emptyValue: {
    color: colors.textMuted,
    fontStyle: 'italic',
  },

  errorTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },

  linkNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
  },

  linkTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.primaryPressed,
  },

  episodeTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },

  openBadge: {
    backgroundColor: '#DCFCE7',
  },

  closedBadge: {
    backgroundColor: '#F3F4F6',
  },

  statusText: {
    fontSize: 12,
    fontWeight: '700',
  },

  painValueContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    gap: 4,
  },

  painValue: {
    fontSize: 48,
    fontWeight: '800',
  },

  painMaximum: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.textMuted,
  },

  painScale: {
    flexDirection: 'row',
    gap: 4,
  },

  painSegment: {
    flex: 1,
    height: 12,
    borderRadius: 4,
  },

  painLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 54,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.primary,
  },

  primaryButtonText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.surface,
  },

  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
  },

  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },

  readOnlyNotice: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 8,
  },
});
