import React, { useEffect, useRef, useState } from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../theme/colors';
import { logout } from '../../services/auth';
import { auth } from '../../lib/firebase';
import type {
  UserProfile,
  UserRole,
} from '../../services/users';

import LogoutConfirmationModal
  from '../../components/admin/LogoutConfirmationModal';

type Props = {
  profile: UserProfile;
  onBack: () => void;
};

const roleLabels: Record<UserRole, string> = {
  owner: 'Propietaria',
  admin: 'Administrador',
  developer: 'Desarrollador',
  worker: 'Profesional',
  client: 'Paciente',
};

function getRoleLabel(roles: UserRole[]): string {
  const priority: UserRole[] = [
    'developer',
    'owner',
    'admin',
    'worker',
    'client',
  ];

  const role = priority.find(
    (item) => roles.includes(item)
  );

  return role ? roleLabels[role] : 'Usuario';
}

function AccountField({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View
      style={[
        styles.field,
        !last && styles.fieldBorder,
      ]}
    >
      <Text style={styles.fieldLabel}>
        {label}
      </Text>

      <Text style={styles.fieldValue}>
        {value}
      </Text>
    </View>
  );
}

export default function AdminAccountScreen({
  profile,
  onBack,
}: Props) {
  const insets = useSafeAreaInsets();

  const [confirmationVisible, setConfirmationVisible] =
    useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submitting = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const currentUser =
    auth.currentUser?.uid === profile.uid
      ? auth.currentUser
      : null;

  const fullName = [
    profile.name,
    profile.surname,
  ]
    .filter(Boolean)
    .join(' ')
    .trim()
    || currentUser?.displayName
    || 'Usuario';

  const email =
    currentUser?.email
    || profile.email
    || 'No disponible';

  const role = getRoleLabel(profile.roles ?? []);

  const openConfirmation = () => {
    if (submitting.current) {
      return;
    }

    setError('');
    setConfirmationVisible(true);
  };

  const cancelConfirmation = () => {
    if (submitting.current) {
      return;
    }

    setError('');
    setConfirmationVisible(false);
  };

  const confirmLogout = async () => {
    if (submitting.current) {
      return;
    }

    if (auth.currentUser?.uid !== profile.uid) {
      return;
    }

    submitting.current = true;
    setLoading(true);
    setError('');

    try {
      await logout();

      // App.tsx desmontará el navegador privado
      // cuando Firebase notifique el cierre de sesión.
    } catch (logoutError) {
      console.error(
        'Error cerrando sesión:',
        logoutError
      );

      if (mounted.current) {
        setError(
          'No se ha podido cerrar la sesión. Inténtalo de nuevo.'
        );
      }
    } finally {
      submitting.current = false;

      if (mounted.current) {
        setLoading(false);
      }
    }
  };

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + 10 },
        ]}
      >
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={23}
            color={colors.text}
          />
        </Pressable>

        <Text style={styles.headerTitle}>
          Mi cuenta
        </Text>

        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: insets.bottom + 110,
          },
        ]}
      >
        <View style={styles.profile}>
          <View style={styles.avatar}>
            <Ionicons
              name="person-outline"
              size={42}
              color={colors.primary}
            />
          </View>

          <Text style={styles.name}>
            {fullName}
          </Text>

          <View style={styles.roleBadge}>
            <Ionicons
              name="shield-checkmark-outline"
              size={15}
              color={colors.secondary}
            />

            <Text style={styles.roleText}>
              {role}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            INFORMACIÓN PERSONAL
          </Text>

          <View style={styles.card}>
            <AccountField
              label="Nombre completo"
              value={fullName}
            />

            <AccountField
              label="Correo electrónico"
              value={email}
            />

            <AccountField
              label="Tipo de cuenta"
              value={role}
              last
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            SESIÓN
          </Text>

          <Pressable
            onPress={openConfirmation}
            accessibilityRole="button"
            accessibilityLabel="Cerrar sesión"
            style={({ pressed }) => [
              styles.logoutCard,
              pressed && styles.logoutPressed,
            ]}
          >
            <View style={styles.logoutIcon}>
              <Ionicons
                name="log-out-outline"
                size={24}
                color={colors.error}
              />
            </View>

            <View style={styles.logoutContent}>
              <Text style={styles.logoutTitle}>
                Cerrar sesión
              </Text>

              <Text style={styles.logoutDescription}>
                Salir de tu cuenta actual
              </Text>
            </View>

            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.error}
            />
          </Pressable>
        </View>
      </ScrollView>

      <LogoutConfirmationModal
        visible={confirmationVisible}
        loading={loading}
        error={error}
        onCancel={cancelConfirmation}
        onConfirm={confirmLogout}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 19,
    color: colors.text,
  },
  headerSpacer: {
    width: 44,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  profile: {
    alignItems: 'center',
    paddingVertical: 18,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  name: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 23,
    color: colors.text,
    textAlign: 'center',
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.secondaryContainer,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 12,
  },
  roleText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.secondary,
  },
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 11,
    letterSpacing: 1,
    color: colors.textMuted,
    marginBottom: 12,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 18,
  },
  field: {
    paddingVertical: 16,
  },
  fieldBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  fieldLabel: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
    color: colors.textMuted,
  },
  fieldValue: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 15,
    color: colors.text,
    marginTop: 6,
  },
  logoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 16,
    gap: 14,
  },
  logoutPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  logoutIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: colors.errorContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutContent: {
    flex: 1,
  },
  logoutTitle: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 15,
    color: colors.error,
  },
  logoutDescription: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
});
