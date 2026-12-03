import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  getCenterSettings,
  type CenterSessionPackageSettings,
} from '../../../services/centers';

import {
  createPatientSessionPackage,
} from '../../../services/sessionPackages';

import type {
  CreatePatientSessionPackageInput,
  CreatePatientSessionPackageResponse,
} from '../../../types/sessionPackages';

import { colors } from '../../../theme/colors';

// ==================================================
// PROPIEDADES
// ==================================================

interface Props {
  clientId: string;
  patientName: string;

  onClose: () => void;

  onCreated: (
    result: CreatePatientSessionPackageResponse
  ) => void;
}

// ==================================================
// UTILIDADES
// ==================================================

function createRequestId(): string {
  return (
    'package-' +
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2) +
    '-' +
    Math.random().toString(36).slice(2)
  );
}

function formatPrice(priceCents: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
  }).format(priceCents / 100);
}

function getErrorCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }

  return '';
}

function getErrorMessage(
  error: unknown,
  fallback: string
): string {
  return error instanceof Error
    ? error.message
    : fallback;
}

function isValidSettings(
  settings: CenterSessionPackageSettings
): boolean {
  return (
    !!settings &&
    typeof settings.enabled === 'boolean' &&
    Number.isSafeInteger(
      settings.sessionsPerPackage
    ) &&
    settings.sessionsPerPackage >= 1 &&
    settings.sessionsPerPackage <= 100 &&
    Number.isSafeInteger(settings.priceCents) &&
    settings.priceCents >= 0 &&
    settings.priceCents <= 10000000 &&
    settings.currency === 'EUR' &&
    (!settings.enabled || settings.priceCents > 0)
  );
}

// ==================================================
// COMPONENTE
// ==================================================

export default function AssignPatientSessionPackageModal({
  clientId,
  patientName,
  onClose,
  onCreated,
}: Props) {

  const insets = useSafeAreaInsets();

  const mountedRef = useRef(false);

  const operationRef = useRef(false);

  const pendingRequestRef =
    useRef<CreatePatientSessionPackageInput | null>(
      null
    );

  const [settings, setSettings] =
    useState<CenterSessionPackageSettings | null>(
      null
    );

  const [loading, setLoading] = useState(true);

  const [saving, setSaving] = useState(false);

  const [confirmed, setConfirmed] = useState(false);

  const [uncertain, setUncertain] = useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [reloadVersion, setReloadVersion] =
    useState(0);

  // ------------------------------------------------
  // CONTROL DEL CICLO DE VIDA
  // ------------------------------------------------

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ------------------------------------------------
  // CARGAR CONFIGURACIÓN ACTUAL
  // ------------------------------------------------

  useEffect(() => {

    let active = true;

    const loadSettings = async () => {

      setLoading(true);
      setError(null);
      setSettings(null);
      setConfirmed(false);

      try {

        const center =
          await getCenterSettings();

        const currentSettings =
          center.sessionPackageSettings;

        if (!isValidSettings(currentSettings)) {
          throw new Error(
            'La configuración de bonos no es válida.'
          );
        }

        if (active) {
          setSettings(currentSettings);
        }

      } catch (loadError) {

        if (active) {
          setError(
            getErrorMessage(
              loadError,
              'No se ha podido cargar la configuración de bonos.'
            )
          );
        }

      } finally {

        if (active) {
          setLoading(false);
        }
      }
    };

    void loadSettings();

    return () => {
      active = false;
    };

  }, [reloadVersion]);

  // ------------------------------------------------
  // ESTADO DEL FORMULARIO
  // ------------------------------------------------

  const canSubmit =
    !loading &&
    !saving &&
    (
      uncertain ||
      (
        settings?.enabled === true &&
        settings.priceCents > 0 &&
        confirmed
      )
    );

  const canClose =
    !saving &&
    !uncertain;

  // ------------------------------------------------
  // CERRAR
  // ------------------------------------------------

  const handleClose = () => {

    if (
      operationRef.current ||
      pendingRequestRef.current !== null
    ) {
      return;
    }

    onClose();
  };

  // ------------------------------------------------
  // ASIGNAR BONO
  // ------------------------------------------------

  const handleSubmit = async () => {

    if (
      operationRef.current ||
      !canSubmit
    ) {
      return;
    }

    let payload =
      pendingRequestRef.current;

    if (!payload) {

      if (
        !settings ||
        !settings.enabled ||
        !confirmed
      ) {
        return;
      }

      payload = {
        clientId,

        requestId:
          createRequestId(),

        expectedSessions:
          settings.sessionsPerPackage,

        expectedPriceCents:
          settings.priceCents,
      };
    }

    if (payload.clientId !== clientId) {
      setError(
        'El paciente de la operación no coincide.'
      );

      return;
    }

    operationRef.current = true;

    pendingRequestRef.current = payload;

    setSaving(true);
    setError(null);

    let result:
      CreatePatientSessionPackageResponse;

    try {

      result =
        await createPatientSessionPackage(
          payload
        );

    } catch (saveError) {

      if (!mountedRef.current) {
        return;
      }

      const code =
        getErrorCode(saveError);

      // Si una operación anterior quedó sin confirmar,
      // conservamos siempre su identificador.

      const definitiveError =
        !uncertain &&
        [
          'functions/invalid-argument',
          'functions/permission-denied',
          'functions/unauthenticated',
          'functions/failed-precondition',
          'functions/not-found',
          'functions/already-exists',
        ].includes(code);

      if (definitiveError) {

        pendingRequestRef.current = null;

        setUncertain(false);
        setConfirmed(false);

        // Obliga a recuperar la configuración antes
        // de iniciar una nueva compra.

        setSettings(null);

        setError(
          getErrorMessage(
            saveError,
            'No se ha podido asignar el bono.'
          )
        );

      } else {

        // Puede haberse creado el bono aunque
        // el dispositivo no recibiera la respuesta.

        setUncertain(true);

        setError(
          'No se ha podido confirmar el resultado. ' +
          'Reintenta la misma operación para evitar ' +
          'registrar el bono dos veces.'
        );
      }

      return;

    } finally {

      operationRef.current = false;

      if (mountedRef.current) {
        setSaving(false);
      }
    }

    pendingRequestRef.current = null;

    if (mountedRef.current) {

      setUncertain(false);

      onCreated(result);
    }
  };

  // ------------------------------------------------
  // INTERFAZ
  // ------------------------------------------------

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={false}
      onRequestClose={handleClose}
    >

      <View style={styles.container}>

        {/* CABECERA */}

        <View
          style={[
            styles.header,
            {
              paddingTop:
                Math.max(insets.top, 20),
            },
          ]}
        >

          <View style={styles.headerContent}>

            <Text style={styles.eyebrow}>
              BONOS DE FISIOTERAPIA
            </Text>

            <Text style={styles.title}>
              Asignar bono pagado
            </Text>

          </View>

          <Pressable
            onPress={handleClose}
            disabled={!canClose}
            accessibilityRole="button"
            accessibilityLabel="Cerrar"
            style={[
              styles.closeButton,
              !canClose && styles.disabled,
            ]}
          >

            <Ionicons
              name="close"
              size={24}
              color={colors.primary}
            />

          </Pressable>

        </View>

        <ScrollView
          contentContainerStyle={styles.content}
        >

          {/* PACIENTE */}

          <View style={styles.patientCard}>

            <Ionicons
              name="person-circle-outline"
              size={32}
              color={colors.primary}
            />

            <View style={styles.patientContent}>

              <Text style={styles.label}>
                Paciente
              </Text>

              <Text style={styles.patientName}>
                {patientName}
              </Text>

            </View>

          </View>

          {/* CARGANDO */}

          {loading && (
            <View style={styles.loadingCard}>

              <ActivityIndicator
                color={colors.primary}
              />

              <Text style={styles.description}>
                Cargando configuración del bono...
              </Text>

            </View>
          )}

          {/* ERROR */}

          {error !== null && (
            <View style={styles.errorCard}>

              <Ionicons
                name="alert-circle-outline"
                size={23}
                color={colors.error}
              />

              <Text style={styles.errorText}>
                {error}
              </Text>

            </View>
          )}

          {!loading &&
            !settings &&
            !uncertain && (

            <Pressable
              style={styles.secondaryButton}
              onPress={() =>
                setReloadVersion(
                  (value) => value + 1
                )
              }
            >

              <Text style={styles.secondaryButtonText}>
                Volver a cargar configuración
              </Text>

            </Pressable>
          )}

          {/* VENTAS DESACTIVADAS */}

          {!loading &&
            settings &&
            !settings.enabled && (

            <View style={styles.infoCard}>

              <Ionicons
                name="information-circle-outline"
                size={24}
                color={colors.primary}
              />

              <Text style={styles.infoText}>
                La venta de bonos está desactivada.
                Puedes activarla desde la configuración
                del centro.
              </Text>

            </View>
          )}

          {/* BONO DISPONIBLE */}

          {!loading &&
            settings?.enabled && (

            <>

              <View style={styles.packageCard}>

                <View style={styles.packageIcon}>

                  <Ionicons
                    name="ticket-outline"
                    size={32}
                    color={colors.primary}
                  />

                </View>

                <Text style={styles.sessionsValue}>
                  {settings.sessionsPerPackage}
                </Text>

                <Text style={styles.sessionsLabel}>
                  Sesiones de fisioterapia
                </Text>

                <View style={styles.separator} />

                <Text style={styles.label}>
                  Importe del bono
                </Text>

                <Text style={styles.price}>
                  {formatPrice(settings.priceCents)}
                </Text>

                <View style={styles.expiryBadge}>

                  <Ionicons
                    name="infinite-outline"
                    size={19}
                    color={colors.secondary}
                  />

                  <Text style={styles.expiryText}>
                    Sin fecha de caducidad
                  </Text>

                </View>

              </View>

              {/* CONFIRMACIÓN DEL PAGO */}

              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: confirmed,
                  disabled: saving || uncertain,
                }}
                disabled={saving || uncertain}
                onPress={() =>
                  setConfirmed((value) => !value)
                }
                style={[
                  styles.confirmationCard,
                  confirmed &&
                    styles.confirmationCardChecked,
                ]}
              >

                <Ionicons
                  name={
                    confirmed
                      ? 'checkbox'
                      : 'square-outline'
                  }
                  size={25}
                  color={
                    confirmed
                      ? colors.secondary
                      : colors.primary
                  }
                />

                <View style={styles.confirmationContent}>

                  <Text style={styles.confirmationTitle}>
                    Confirmo que he recibido el pago
                  </Text>

                  <Text style={styles.description}>
                    El bono quedará activo y sus sesiones
                    se añadirán al saldo del paciente.
                  </Text>

                </View>

              </Pressable>

              {/* INFORMACIÓN */}

              <View style={styles.infoCard}>

                <Ionicons
                  name="information-circle-outline"
                  size={22}
                  color={colors.primary}
                />

                <Text style={styles.infoText}>
                  Si el paciente ya tiene otros bonos,
                  las nuevas sesiones se acumularán.
                  Se utilizará primero el bono activo
                  más antiguo.
                </Text>

              </View>

            </>
          )}

        </ScrollView>

        {/* BOTONES */}

        <View
          style={[
            styles.footer,
            {
              paddingBottom:
                Math.max(insets.bottom, 20),
            },
          ]}
        >

          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
            style={[
              styles.primaryButton,
              !canSubmit && styles.disabled,
            ]}
          >

            {saving ? (

              <ActivityIndicator
                color={colors.white}
              />

            ) : (

              <Ionicons
                name={
                  uncertain
                    ? 'refresh-outline'
                    : 'checkmark-circle-outline'
                }
                size={22}
                color={colors.white}
              />

            )}

            <Text style={styles.primaryButtonText}>

              {saving
                ? 'Asignando bono...'
                : uncertain
                  ? 'Reintentar operación'
                  : 'Confirmar y activar bono'}

            </Text>

          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!canClose}
            onPress={handleClose}
            style={[
              styles.secondaryButton,
              !canClose && styles.disabled,
            ]}
          >

            <Text style={styles.secondaryButtonText}>
              Cancelar
            </Text>

          </Pressable>

        </View>

      </View>

    </Modal>
  );
}

// ==================================================
// ESTILOS
// ==================================================

const styles = StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 18,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
    gap: 12,
  },

  headerContent: {
    flex: 1,
  },

  eyebrow: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 1,
    color: colors.primary,
    marginBottom: 6,
  },

  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 22,
    color: colors.text,
  },

  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  content: {
    padding: 20,
    gap: 18,
  },

  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 16,
  },

  patientContent: {
    flex: 1,
  },

  label: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    color: colors.textSecondary,
  },

  patientName: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    color: colors.text,
    marginTop: 4,
  },

  packageCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 24,
    alignItems: 'center',
  },

  packageIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },

  sessionsValue: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 48,
    color: colors.text,
  },

  sessionsLabel: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  separator: {
    width: '100%',
    height: 1,
    backgroundColor: colors.surfaceBorder,
    marginVertical: 20,
  },

  price: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 32,
    color: colors.primary,
    marginTop: 6,
  },

  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.secondaryContainer,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    marginTop: 20,
  },

  expiryText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.secondary,
  },

  confirmationCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    padding: 16,
  },

  confirmationCardChecked: {
    backgroundColor: colors.secondaryContainer,
    borderColor: colors.secondary,
  },

  confirmationContent: {
    flex: 1,
  },

  confirmationTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.text,
    marginBottom: 5,
  },

  description: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
  },

  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 15,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
  },

  infoText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
  },

  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 15,
    borderRadius: 14,
    backgroundColor: colors.errorContainer,
  },

  errorText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    lineHeight: 19,
    color: colors.error,
  },

  loadingCard: {
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },

  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 10,
  },

  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 12,
  },

  primaryButtonText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.white,
    textAlign: 'center',
    flexShrink: 1,
  },

  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
  },

  secondaryButtonText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.primary,
    textAlign: 'center',
  },

  disabled: {
    opacity: 0.45,
  },

});
