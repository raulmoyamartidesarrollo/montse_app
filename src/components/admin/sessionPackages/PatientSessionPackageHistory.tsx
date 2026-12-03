import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../../theme/colors';

import {
  getPatientSessionPackageMovements,
} from '../../../services/sessionPackages';

import type {
  PatientSessionPackage,
  PatientSessionPackageMovement,
  SessionPackageMovementCursor,
} from '../../../types/sessionPackages';

// ==================================================
// CONSTANTES Y PROPIEDADES
// ==================================================

const PAGE_SIZE = 20;

interface Props {
  clientId: string;
  packages: PatientSessionPackage[];
}

// ==================================================
// FORMATEAR FECHAS
// ==================================================

function formatDate(
  value: string,
  includeTime = false
): string {

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Fecha no disponible';
  }

  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',

    ...(includeTime
      ? {
          hour: '2-digit',
          minute: '2-digit',
        }
      : {}),

    timeZone: 'Europe/Madrid',
  }).format(date);
}

// ==================================================
// TARJETA DE MOVIMIENTO
// ==================================================

function MovementCard({
  movement,
  sessionPackage,
}: {
  movement: PatientSessionPackageMovement;
  sessionPackage?: PatientSessionPackage;
}) {

  const isRefund =
    movement.type === 'refund';

  const movementColor =
    isRefund
      ? colors.secondary
      : colors.text;

  return (
    <View style={styles.movement}>

      <View style={styles.movementHeader}>

        <View
          style={[
            styles.movementIcon,

            isRefund &&
              styles.refundIcon,
          ]}
        >
          <Ionicons
            name={
              isRefund
                ? 'arrow-undo-outline'
                : 'checkmark-circle-outline'
            }
            size={22}
            color={
              isRefund
                ? colors.secondary
                : colors.primary
            }
          />
        </View>

        <View style={styles.movementHeading}>

          <Text style={styles.movementTitle}>
            {isRefund
              ? 'Sesión devuelta'
              : 'Sesión consumida'}
          </Text>

          <Text style={styles.movementDate}>
            {formatDate(
              movement.createdAt,
              true
            )}
          </Text>

        </View>

        <Text
          style={[
            styles.movementAmount,
            { color: movementColor },
          ]}
        >
          {isRefund ? '+1' : '−1'}
        </Text>

      </View>

      <Text style={styles.reason}>
        {movement.reason}
      </Text>

      {sessionPackage && (
        <Text style={styles.packageReference}>
          Bono de {sessionPackage.totalSessions} sesiones
          {' · '}
          {formatDate(sessionPackage.purchasedAt)}
        </Text>
      )}

      <View style={styles.balanceRow}>

        <Text style={styles.balanceLabel}>
          Saldo del bono
        </Text>

        <View style={styles.balanceValues}>

          <Text style={styles.previousBalance}>
            {movement.previousBalance}
          </Text>

          <Ionicons
            name="arrow-forward-outline"
            size={16}
            color={colors.textMuted}
          />

          <Text
            style={[
              styles.newBalance,
              { color: movementColor },
            ]}
          >
            {movement.newBalance}
          </Text>

        </View>

      </View>

    </View>
  );
}

// ==================================================
// HISTORIAL DE MOVIMIENTOS
// ==================================================

function PatientSessionPackageHistoryContent({
  clientId,
  packages,
}: Props) {

  const [expanded, setExpanded] =
    useState(false);

  const [movements, setMovements] =
    useState<PatientSessionPackageMovement[]>([]);

  const [nextCursor, setNextCursor] =
    useState<SessionPackageMovementCursor | null>(null);

  const [loading, setLoading] =
    useState(false);

  const [loaded, setLoaded] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [failedAppend, setFailedAppend] =
    useState(false);

  const mountedRef = useRef(true);

  const loadingRef = useRef(false);

  const requestRef = useRef(0);

  useEffect(() => {

    mountedRef.current = true;

    return () => {

      mountedRef.current = false;

      requestRef.current += 1;

      loadingRef.current = false;
    };

  }, []);

  // ================================================
  // CONSULTAR MOVIMIENTOS
  // ================================================

  const loadMovements = async (
    append = false
  ) => {

    if (
      loadingRef.current ||
      !mountedRef.current ||
      (append && nextCursor === null)
    ) {
      return;
    }

    loadingRef.current = true;

    const requestId =
      ++requestRef.current;

    setLoading(true);
    setError(null);
    setFailedAppend(false);

    try {

      const response =
        await getPatientSessionPackageMovements({
          clientId,

          pageSize: PAGE_SIZE,

          ...(append && nextCursor
            ? { cursor: nextCursor }
            : {}),
        });

      if (
        !mountedRef.current ||
        requestRef.current !== requestId
      ) {
        return;
      }

      if (append) {

        const existingIds = new Set(
          movements.map(
            (item) => item.id
          )
        );

        if (
          response.movements.some(
            (item) => existingIds.has(item.id)
          )
        ) {
          throw new Error(
            'Se han recibido movimientos duplicados.'
          );
        }
      }

      setMovements(
        append
          ? [
              ...movements,
              ...response.movements,
            ]
          : response.movements
      );

      setNextCursor(response.nextCursor);
      setLoaded(true);

    } catch {

      if (
        mountedRef.current &&
        requestRef.current === requestId
      ) {

        setFailedAppend(append);

        setError(
          append
            ? 'No se han podido cargar más movimientos.'
            : 'No se ha podido consultar el historial.'
        );
      }

    } finally {

      if (
        mountedRef.current &&
        requestRef.current === requestId
      ) {

        loadingRef.current = false;

        setLoading(false);
      }
    }
  };

  // ================================================
  // ABRIR Y CERRAR HISTORIAL
  // ================================================

  const toggleHistory = () => {

    if (expanded) {

      setExpanded(false);

      return;
    }

    setExpanded(true);

    // Consultar de nuevo al abrir para obtener
    // posibles consumos o devoluciones recientes.

    void loadMovements(false);
  };

  const packageById = new Map(
    packages.map(
      (item) => [item.id, item]
    )
  );

  return (
    <View style={styles.container}>

      {/* CABECERA DESPLEGABLE */}

      <Pressable
        style={styles.header}
        onPress={toggleHistory}
        accessibilityRole="button"
        accessibilityState={{
          expanded,
        }}
      >

        <View style={styles.headerIcon}>

          <Ionicons
            name="time-outline"
            size={24}
            color={colors.primary}
          />

        </View>

        <View style={styles.headerContent}>

          <Text style={styles.title}>
            Historial de movimientos
          </Text>

          <Text style={styles.subtitle}>
            Consumos y devoluciones de sesiones
          </Text>

        </View>

        <Ionicons
          name={
            expanded
              ? 'chevron-up'
              : 'chevron-down'
          }
          size={21}
          color={colors.textSecondary}
        />

      </Pressable>

      {expanded && (
        <View style={styles.content}>

          {/* ACTUALIZAR HISTORIAL */}

          <Pressable
            style={styles.refreshButton}
            disabled={loading}
            accessibilityRole="button"
            accessibilityState={{
              disabled: loading,
            }}
            onPress={() =>
              void loadMovements(false)
            }
          >

            <Ionicons
              name="refresh-outline"
              size={17}
              color={
                loading
                  ? colors.textMuted
                  : colors.primary
              }
            />

            <Text
              style={[
                styles.actionText,

                loading &&
                  styles.disabledText,
              ]}
            >
              Actualizar historial
            </Text>

          </Pressable>

          {/* MOVIMIENTOS */}

          {movements.map((movement) => (

            <MovementCard
              key={movement.id}
              movement={movement}
              sessionPackage={
                packageById.get(
                  movement.packageId
                )
              }
            />

          ))}

          {/* CARGANDO */}

          {loading && (
            <View style={styles.messageContainer}>

              <ActivityIndicator
                size="small"
                color={colors.primary}
              />

              <Text style={styles.message}>
                Consultando movimientos...
              </Text>

            </View>
          )}

          {/* ERROR Y REINTENTO */}

          {error && !loading && (
            <View style={styles.messageContainer}>

              <Text style={styles.error}>
                {error}
              </Text>

              <Pressable
                style={styles.actionButton}
                accessibilityRole="button"
                onPress={() =>
                  void loadMovements(failedAppend)
                }
              >

                <Text style={styles.actionText}>
                  Reintentar
                </Text>

              </Pressable>

            </View>
          )}

          {/* HISTORIAL VACIO */}

          {loaded &&
            !loading &&
            !error &&
            movements.length === 0 && (

            <View style={styles.messageContainer}>

              <Ionicons
                name="receipt-outline"
                size={32}
                color={colors.textMuted}
              />

              <Text style={styles.message}>
                Todavía no hay movimientos de bonos.
              </Text>

            </View>

          )}

          {/* PAGINACION */}

          {!loading &&
            !error &&
            nextCursor !== null && (

            <Pressable
              style={styles.actionButton}
              accessibilityRole="button"
              onPress={() =>
                void loadMovements(true)
              }
            >

              <Text style={styles.actionText}>
                Cargar más movimientos
              </Text>

              <Ionicons
                name="chevron-down"
                size={17}
                color={colors.primary}
              />

            </Pressable>

          )}

          {loaded &&
            !loading &&
            !error &&
            movements.length > 0 &&
            nextCursor === null && (

            <Text style={styles.endMessage}>
              No hay más movimientos
            </Text>

          )}

        </View>
      )}

    </View>
  );
}

// ==================================================
// AISLAR EL ESTADO POR PACIENTE
// ==================================================

export default function PatientSessionPackageHistory(
  props: Props
) {

  return (
    <PatientSessionPackageHistoryContent
      key={props.clientId}
      {...props}
    />
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 18,
    overflow: 'hidden',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
  },

  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerContent: {
    flex: 1,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
  },

  subtitle: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },

  content: {
    paddingHorizontal: 14,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },

  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    paddingVertical: 14,
  },

  movement: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 13,
    padding: 13,
    marginBottom: 10,
  },

  movementHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  movementIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  refundIcon: {
    backgroundColor: colors.secondaryContainer,
  },

  movementHeading: {
    flex: 1,
  },

  movementTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 13,
    color: colors.text,
  },

  movementDate: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },

  movementAmount: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 23,
  },

  reason: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    marginTop: 12,
  },

  packageReference: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 7,
  },

  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    marginTop: 12,
    paddingTop: 10,
  },

  balanceLabel: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 11,
    color: colors.textSecondary,
  },

  balanceValues: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  previousBalance: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 13,
    color: colors.textMuted,
  },

  newBalance: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
  },

  messageContainer: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 10,
  },

  message: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  error: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.error,
    textAlign: 'center',
  },

  actionButton: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 11,
    paddingVertical: 13,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  actionText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.primary,
  },

  disabledText: {
    color: colors.textMuted,
  },

  endMessage: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    paddingTop: 12,
  },

});
