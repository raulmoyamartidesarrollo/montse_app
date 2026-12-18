import React from 'react';

import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

type Props = {
  visible: boolean;
  loading: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function LogoutConfirmationModal({
  visible,
  loading,
  error,
  onCancel,
  onConfirm,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!loading) {
          onCancel();
        }
      }}
    >
      <View style={styles.overlay}>
        <View
          style={styles.card}
          accessibilityViewIsModal
        >
          <View style={styles.iconContainer}>
            <Ionicons
              name="log-out-outline"
              size={30}
              color={colors.error}
            />
          </View>

          <Text style={styles.title}>
            ¿Quieres cerrar sesión?
          </Text>

          <Text style={styles.description}>
            Tendrás que volver a iniciar sesión para
            acceder a la aplicación.
          </Text>

          {error !== '' && (
            <Text
              style={styles.error}
              accessibilityLiveRegion="polite"
            >
              {error}
            </Text>
          )}

          <View style={styles.actions}>
            <Pressable
              disabled={loading}
              onPress={onCancel}
              accessibilityRole="button"
              style={[
                styles.button,
                styles.cancelButton,
                loading && styles.disabled,
              ]}
            >
              <Text style={styles.cancelText}>
                Cancelar
              </Text>
            </Pressable>

            <Pressable
              disabled={loading}
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityState={{
                disabled: loading,
                busy: loading,
              }}
              style={[
                styles.button,
                styles.confirmButton,
                loading && styles.disabled,
              ]}
            >
              {loading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.confirmText}>
                  Cerrar sesión
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(43, 40, 36, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: 26,
    padding: 24,
    alignItems: 'center',
  },
  iconContainer: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.errorContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 20,
    color: colors.text,
    textAlign: 'center',
  },
  description: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    lineHeight: 22,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 12,
  },
  error: {
    fontSize: 12,
    lineHeight: 19,
    color: colors.error,
    textAlign: 'center',
    marginTop: 16,
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginTop: 26,
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  cancelButton: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  confirmButton: {
    backgroundColor: colors.error,
  },
  cancelText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    color: colors.text,
    fontSize: 13,
    textAlign: 'center',
  },
  confirmText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    color: colors.white,
    fontSize: 13,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.65,
  },
});
