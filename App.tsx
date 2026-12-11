import {
  startCenterClock,
  stopCenterClock,
} from './src/services/centerClock';

import React, { useEffect, useRef, useState } from 'react';

import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
    AppState,
} from 'react-native';
import {
  registerWithEmail,
  loginWithEmail,
  resetPassword,
  observeAuthState,
} from './src/services/auth';
import { loginWithGoogle } from './src/services/googleAuth';

import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';

import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import type { User } from 'firebase/auth';

import { colors } from './src/theme/colors';
import SplashScreen from './src/screen/SplashScreen';
import ActivationCodeScreen from './src/screen/ActivationCodeScreen';
import AppNavigator from './src/navigation/AppNavigator';

import {
  clearAvailabilityCaches,
} from './src/utils/availabilityCacheInvalidation';

import {
  startAvailabilitySynchronization,
  stopAvailabilitySynchronization,
  pauseAvailabilitySynchronization,
} from './src/services/availabilitySynchronization';

import {
  ENABLE_AVAILABILITY_SYNCHRONIZATION,
} from './src/config/availabilitySynchronization';
import {
  ensureUserProfile,
  getUserProfile,
  getCenterActivationStatus,
  hasAdminAccess,
  type UserProfile,
} from './src/services/users';

type ScreenMode = 'login' | 'register' | 'forgot';

const SPLASH_DURATION = 1500;
const PROGRESS_INTERVAL = 16;

export default function App() {
  
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');

  const [progress, setProgress] = useState(0);
  const [minimumTimeElapsed, setMinimumTimeElapsed] = useState(false);
  const [showAdminActivation, setShowAdminActivation] = useState(false);
  // Estado de activación de la propietaria.
// null significa que todavía no hemos podido verificarlo.
const [ownerActivated, setOwnerActivated] = useState<boolean | null>(null);

  const startTime = useRef<number>(Date.now());

  // ==================================================
  // RELOJ CENTRALIZADO DEL CENTRO
  // ==================================================

  useEffect(() => {

    startCenterClock();

    return () => {

      stopCenterClock();
    };

  }, []);

  // Recuperar sesión Firebase.
  // Las caches pertenecen exclusivamente a la
  // sesion autenticada actual.
  useEffect(() => {

    let observedUid: string | null | undefined;

    const unsubscribe = observeAuthState((user) => {

      const nextUid = user?.uid ?? null;

      if (nextUid !== observedUid) {

        observedUid = nextUid;

        stopAvailabilitySynchronization();

        clearAvailabilityCaches();
      }

      setCurrentUser(user);
      setAuthReady(true);
    });

    return () => {

      unsubscribe();

      stopAvailabilitySynchronization();

      clearAvailabilityCaches();
    };

  }, []);

  // ==================================================
  // SINCRONIZACION GLOBAL DE DISPONIBILIDAD
  // ==================================================

  const synchronizationUid =
    currentUser?.uid ?? null;

  const synchronizationAuthorized =
    Boolean(
      synchronizationUid &&
      profile &&
      profile.uid === synchronizationUid &&
      profile.centerId === 'montse-main' &&
      (
        profile.roles.includes('developer') ||
        (
          profile.roles.includes('owner') &&
          ownerActivated === true
        )
      )
    );

  useEffect(() => {

    if (
      !ENABLE_AVAILABILITY_SYNCHRONIZATION ||
      !synchronizationUid ||
      !synchronizationAuthorized
    ) {
      return;
    }

    const start = () => {

      startAvailabilitySynchronization(
        synchronizationUid
      );
    };

    if (AppState.currentState === 'active') {
      start();
    }

    const subscription =
      AppState.addEventListener(
        'change',
        (state) => {

          if (state === 'active') {

            start();

          } else {

            pauseAvailabilitySynchronization();
          }
        }
      );

    return () => {

      subscription.remove();

      stopAvailabilitySynchronization();
    };

  }, [
    synchronizationUid,
    synchronizationAuthorized,
  ]);

  // Cargar el perfil correspondiente a la sesión.
  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      setProfile(null);
      setProfileError('');

      if (!currentUser) {
        setProfileLoading(false);
        return;
      }

      setProfileLoading(true);

      try {
        await ensureUserProfile();

        const userProfile = await getUserProfile(currentUser.uid);

        if (!userProfile) {
          throw new Error('No se ha encontrado el perfil del usuario.');
        }

        if (!cancelled) {
          setProfile(userProfile);
        }
      } catch (error) {
        console.error('Error cargando perfil:', error);

        if (!cancelled) {
          setProfileError(
            'No hemos podido cargar tu perfil. Comprueba la conexión e inténtalo de nuevo.'
          );
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid]);
  // Consultar si Montse ya ha activado su cuenta.
// Se actualiza al iniciar sesión y cuando la app
// vuelve a primer plano.
useEffect(() => {
  if (!currentUser) {
    setOwnerActivated(null);
    setShowAdminActivation(false);
    return;
  }

  let cancelled = false;
  let requestId = 0;

  const loadCenterStatus = async () => {
    const currentRequest = ++requestId;

    // Ocultamos el botón mientras comprobamos el estado.
    setOwnerActivated(null);

    try {
      const activated = await getCenterActivationStatus();

      if (!cancelled && currentRequest === requestId) {
        setOwnerActivated(activated);

        if (activated) {
          setShowAdminActivation(false);
        }
      }
    } catch (error) {
      console.error(
        'Error consultando activación del centro:',
        error
      );

      if (!cancelled && currentRequest === requestId) {
        // Un error de conexión nunca se interpreta
        // como una propietaria sin activar.
        setOwnerActivated(null);
      }
    }
  };

  void loadCenterStatus();

  const subscription = AppState.addEventListener(
    'change',
    (state) => {
      if (state === 'active') {
        void loadCenterStatus();
      }
    }
  );

  return () => {
    cancelled = true;
    requestId++;
    subscription.remove();
  };
}, [currentUser?.uid]);

  // Splash durante al menos 1,5 segundos.
  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime.current;

      const percentage = Math.min(
        100,
        (elapsed / SPLASH_DURATION) * 100
      );

      setProgress(percentage);

      if (elapsed >= SPLASH_DURATION) {
        setProgress(100);
        setMinimumTimeElapsed(true);
        clearInterval(interval);
      }
    }, PROGRESS_INTERVAL);

    return () => clearInterval(interval);
  }, []);

  // Recargar perfil después de completar la activación.
  const refreshProfile = async () => {
    if (!currentUser) {
      return;
    }

    const updatedProfile = await getUserProfile(currentUser.uid);

    if (!updatedProfile) {
      throw new Error('No se ha encontrado el perfil actualizado.');
    }

    setProfile(updatedProfile);
  };

  const resourcesReady = fontsLoaded || !!fontError;

  const appReady =
    resourcesReady &&
    authReady &&
    !profileLoading &&
    minimumTimeElapsed;
    useEffect(() => {
  console.log('MONTSEAPP ESTADO:', {
    resourcesReady,
    authReady,
    profileLoading,
    minimumTimeElapsed,
    appReady,
    currentUser: currentUser?.uid ?? null,
    profileLoaded: !!profile,
    profileError,
  });
}, [
  resourcesReady,
  authReady,
  profileLoading,
  minimumTimeElapsed,
  appReady,
  currentUser?.uid,
  profile,
  profileError,
]);

  const splashStatus = !resourcesReady
    ? 'Preparando aplicación...'
    : !authReady
      ? 'Comprobando sesión...'
      : profileLoading
        ? 'Cargando tu perfil...'
        : progress < 100
          ? 'Preparando tu experiencia...'
          : '¡Todo listo!';

  const renderScreen = () => {
    if (!appReady) {
      return (
        <SplashScreen
          progress={progress}
          status={splashStatus}
        />
      );
    }

    // Sin sesión: login.
    if (!currentUser) {
      return <LoginScreen />;
    }

    // Error al recuperar el perfil.
    if (profileError || !profile) {
      return (
        <SafeAreaView
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
            backgroundColor: colors.background,
          }}
        >
          <Ionicons
            name="alert-circle-outline"
            size={48}
            color={colors.primary}
          />

          <Text
            style={{
              marginTop: 18,
              textAlign: 'center',
              fontSize: 16,
              color: colors.text,
            }}
          >
            {profileError || 'No se ha encontrado tu perfil.'}
          </Text>

          <Pressable
            onPress={async () => {
              setProfileLoading(true);
              setProfileError('');

              try {
                await ensureUserProfile();
                await refreshProfile();
              } catch {
                setProfileError(
                  'No hemos podido recuperar tu perfil.'
                );
              } finally {
                setProfileLoading(false);
              }
            }}
            style={{
              marginTop: 24,
              backgroundColor: colors.primary,
              paddingHorizontal: 24,
              paddingVertical: 14,
              borderRadius: 999,
            }}
          >
            <Text style={{ color: colors.onPrimary }}>
              Reintentar
            </Text>
          </Pressable>
        </SafeAreaView>
      );
    }

    // Primera entrada: activación.
    if (profile.activationOnboardingCompleted !== true) {
      return (
        <ActivationCodeScreen
          onContinueWithoutCode={refreshProfile}
          onActivationSuccess={refreshProfile}
        />
      );
    }
    // Permitir introducir un código administrativo
    // desde una cuenta que ya completó el registro.
    if (showAdminActivation && ownerActivated === false) {
      return (
        <ActivationCodeScreen
          onActivationSuccess={async () => {
            await refreshProfile();
            setShowAdminActivation(false);
          }}
          onContinueWithoutCode={() => {
            setShowAdminActivation(false);
          }}
          onBack={() => {
            setShowAdminActivation(false);
          }}
        />
      );
    }

    // Navegación principal según los roles del usuario.
return (
  <AppNavigator
    profile={profile}
    onActivateAdmin={
      ownerActivated === false && !hasAdminAccess(profile.roles)
        ? () => setShowAdminActivation(true)
        : undefined
    }
  />
);
  };

return (
  <SafeAreaProvider>
    {renderScreen()}
  </SafeAreaProvider>
);
}


function LoginScreen() {

  const { width, height } = useWindowDimensions();

  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<ScreenMode>('login');

  const availableHeight = Math.max(

    0,

    height - insets.top - insets.bottom

  );

  const isVeryShortScreen = availableHeight < 650;

  const isShortScreen = availableHeight < 750;

  const isCompact = width < 380;

  const isTablet = width >= 600;

  const isRegisterScreen = mode === 'register';

  const isDenseLayout =

    isVeryShortScreen || (isRegisterScreen && isShortScreen);

  const horizontalPadding = isCompact ? 16 : 20;

  const contentMaxWidth = isTablet ? 440 : 480;

  

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');



  const styles = createStyles({
    horizontalPadding,
    contentMaxWidth,
    isCompact,
    isTablet,
    isShortScreen,
    isVeryShortScreen,
    isRegisterScreen,
    isDenseLayout,
  });

  const resetFields = () => {
    setMessage('');
    setPassword('');
    setConfirmPassword('');
  };

  const changeMode = (newMode: ScreenMode) => {
    setMode(newMode);
    resetFields();
  };

  const handleSubmit = async () => {
  setMessage('');

  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail) {
    setMessage('Introduce tu correo electrónico.');
    return;
  }

  if (mode === 'register' && !name.trim()) {
    setMessage('Introduce tu nombre completo.');
    return;
  }

  if (mode !== 'forgot' && !password) {
    setMessage('Introduce tu contraseña.');
    return;
  }

  if (mode === 'register' && password.length < 8) {
    setMessage('La contraseña debe tener al menos 8 caracteres.');
    return;
  }

  if (mode === 'register' && password !== confirmPassword) {
    setMessage('Las contraseñas no coinciden.');
    return;
  }

  try {
    setLoading(true);

    if (mode === 'register') {
        await registerWithEmail(
          name.trim(),
          normalizedEmail,
          password
        );

        setMessage('¡Cuenta creada correctamente!');
        return;
      }

    if (mode === 'login') {
      await loginWithEmail(
        normalizedEmail,
        password
      );

      setMessage('¡Has iniciado sesión correctamente!');
      return;
    }

    if (mode === 'forgot') {
      await resetPassword(normalizedEmail);

      setMessage(
        'Si existe una cuenta asociada a ese correo, recibirás las instrucciones para recuperar tu contraseña.'
      );
    }
  } catch (error: unknown) {
    const errorCode =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? String(error.code)
        : '';

    switch (errorCode) {
      case 'auth/email-already-in-use':
        setMessage('Este correo electrónico ya está registrado.');
        break;

      case 'auth/invalid-email':
        setMessage('El correo electrónico no tiene un formato válido.');
        break;

      case 'auth/weak-password':
        setMessage('La contraseña es demasiado débil.');
        break;

      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        setMessage('El correo o la contraseña no son correctos.');
        break;

      case 'auth/too-many-requests':
        setMessage(
          'Demasiados intentos. Espera un momento antes de volver a intentarlo.'
        );
        break;

      case 'auth/network-request-failed':
        setMessage(
          'No se ha podido conectar. Comprueba tu conexión a Internet.'
        );
        break;

      default:
        setMessage(
          'No se ha podido completar la operación. Inténtalo de nuevo.'
        );
        console.error('Error de autenticación:', error);
    }
  } finally {
    setLoading(false);
  }
};
const handleSocialLogin = async (
  provider: 'Google' | 'Apple'
) => {
  if (loading) {
    return;
  }

  if (provider === 'Apple') {
    setMessage(
      'El acceso con Apple estará disponible próximamente.'
    );
    return;
  }

  setMessage('');

  try {
    setLoading(true);

    const user = await loginWithGoogle();

    if (!user) {
      // El usuario ha cancelado el selector de Google.
      return;
    }

    console.log('Google Sign-In correcto:', user.uid);

    setMessage(
      `¡Bienvenido${user.displayName ? `, ${user.displayName}` : ''}! Has iniciado sesión con Google.`
    );
  } catch (error: unknown) {
    console.error('Error Google Sign-In:', error);

    const errorCode =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? String(error.code)
        : '';

    switch (errorCode) {
      case 'auth/account-exists-with-different-credential':
        setMessage(
          'Ya existe una cuenta con este correo. Accede con tu método habitual.'
        );
        break;

      case 'auth/network-request-failed':
        setMessage(
          'No se ha podido conectar. Comprueba tu conexión a Internet.'
        );
        break;

      case 'auth/too-many-requests':
        setMessage(
          'Demasiados intentos. Inténtalo de nuevo más tarde.'
        );
        break;

      default:
        setMessage(
          error instanceof Error
            ? error.message
            : 'No se ha podido iniciar sesión con Google.'
        );
    }
  } finally {
    setLoading(false);
  }
};

  const isForgot = mode === 'forgot';
  const isRegister = mode === 'register';

  const title = isForgot
    ? 'Recupera tu acceso'
    : isRegister
      ? 'Crea tu cuenta'
      : 'Tu bienestar empieza aquí';

  const subtitle = isForgot
    ? 'Te ayudaremos a recuperar el acceso a tu cuenta.'
    : isRegister
      ? 'Crea tu cuenta y empieza a cuidar de ti.'
      : 'Reserva tus sesiones de fisioterapia de forma sencilla.';

  const submitLabel = isForgot
    ? 'Recuperar contraseña'
    : isRegister
      ? 'Crear cuenta'
      : 'Iniciar sesión';



  return (
    <SafeAreaView
      style={styles.safeArea}
      edges={['top', 'right', 'bottom', 'left']}
    >
      <StatusBar style="dark" />

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === 'ios' ? 'interactive' : 'on-drag'
          }
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          contentInsetAdjustmentBehavior="never"
        >
          <View style={styles.page}>
            <View style={styles.brand}>
              <View style={styles.logo}>
                <Ionicons
                  name="body-outline"
                  size={isVeryShortScreen ? 24 : 30}
                  color={colors.onPrimary}
                />
              </View>

              <Text style={styles.brandName}>MONTSE ÁLVAREZ</Text>

              <Text style={styles.brandCaption}>
                OSTEOPATÍA · MASAJE · BIENESTAR
              </Text>
            </View>

            <View style={styles.card}>
              <View style={styles.intro}>
                <View style={styles.welcomeBadge}>
                  <Ionicons
                    name="leaf-outline"
                    size={15}
                    color={colors.secondary}
                  />

                  <Text style={styles.welcomeBadgeText}>
                    TU BIENESTAR, A TU RITMO
                  </Text>
                </View>

                <Text style={styles.title}>{title}</Text>

                <Text style={styles.subtitle}>{subtitle}</Text>
              </View>

              {isRegister && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Nombre completo</Text>

                  <View style={styles.inputContainer}>
                    <Ionicons
                      name="person-outline"
                      size={19}
                      color={colors.textMuted}
                    />

                    <TextInput
                      style={styles.input}
                      placeholder="Tu nombre y apellidos"
                      placeholderTextColor={colors.textMuted}
                      value={name}
                      onChangeText={setName}
                      autoCapitalize="words"
                      autoComplete="name"
                      returnKeyType="next"
                    />
                  </View>
                </View>
              )}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Correo electrónico</Text>

                <View style={styles.inputContainer}>
                  <Ionicons
                    name="mail-outline"
                    size={19}
                    color={colors.textMuted}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder="nombre@ejemplo.com"
                    placeholderTextColor={colors.textMuted}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    returnKeyType="next"
                  />
                </View>
              </View>

              {!isForgot && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Contraseña</Text>

                  <View style={styles.inputContainer}>
                    <Ionicons
                      name="lock-closed-outline"
                      size={19}
                      color={colors.textMuted}
                    />

                    <TextInput
                      style={styles.input}
                      placeholder="Mínimo 8 caracteres"
                      placeholderTextColor={colors.textMuted}
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoComplete={
                        isRegister ? 'new-password' : 'current-password'
                      }
                      returnKeyType={isRegister ? 'next' : 'done'}
                      onSubmitEditing={
                        isRegister ? undefined : handleSubmit
                      }
                    />

                    <Pressable
                      onPress={() => setShowPassword(!showPassword)}
                      style={styles.iconButton}
                      accessibilityRole="button"
                      accessibilityLabel={
                        showPassword
                          ? 'Ocultar contraseña'
                          : 'Mostrar contraseña'
                      }
                    >
                      <Ionicons
                        name={
                          showPassword ? 'eye-off-outline' : 'eye-outline'
                        }
                        size={20}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  </View>
                </View>
              )}

              {isRegister && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Repetir contraseña</Text>

                  <View style={styles.inputContainer}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={19}
                      color={colors.textMuted}
                    />

                    <TextInput
                      style={styles.input}
                      placeholder="Repite tu contraseña"
                      placeholderTextColor={colors.textMuted}
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry={!showConfirmPassword}
                      autoCapitalize="none"
                      autoComplete="new-password"
                      returnKeyType="done"
                      onSubmitEditing={handleSubmit}
                    />

                    <Pressable
                      onPress={() =>
                        setShowConfirmPassword(!showConfirmPassword)
                      }
                      style={styles.iconButton}
                      accessibilityRole="button"
                      accessibilityLabel={
                        showConfirmPassword
                          ? 'Ocultar contraseña'
                          : 'Mostrar contraseña'
                      }
                    >
                      <Ionicons
                        name={
                          showConfirmPassword
                            ? 'eye-off-outline'
                            : 'eye-outline'
                        }
                        size={20}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  </View>
                </View>
              )}

              {mode === 'login' && (
                <Pressable
                  onPress={() => changeMode('forgot')}
                  style={styles.forgotButton}
                >
                  <Text style={styles.forgotText}>
                    ¿Has olvidado tu contraseña?
                  </Text>
                </Pressable>
              )}

              {message !== '' && (
                <View style={styles.messageBox}>
                  <Ionicons
                    name="information-circle-outline"
                    size={20}
                    color={colors.secondary}
                  />

                  <Text style={styles.messageText}>{message}</Text>
                </View>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={loading}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                  loading && styles.buttonDisabled,
                ]}
              >
                {loading ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <>
                    <Text style={styles.primaryButtonText}>
                      {submitLabel}
                    </Text>

                    <Ionicons
                      name="arrow-forward"
                      size={19}
                      color={colors.onPrimary}
                    />
                  </>
                )}
              </Pressable>

              {!isForgot && (
                <>
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />

                    <Text style={styles.dividerText}>
                      O CONTINÚA CON
                    </Text>

                    <View style={styles.dividerLine} />
                  </View>

                  <View style={styles.socialButtons}>
                    <Pressable
                        onPress={() => handleSocialLogin('Google')}
                        disabled={loading}
                        style={({ pressed }) => [
                          styles.socialButton,
                          pressed && styles.socialButtonPressed,
                          loading && styles.buttonDisabled,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Continuar con Google"
                      >
                      <Ionicons
                        name="logo-google"
                        size={19}
                        color={colors.text}
                      />

                      <Text style={styles.socialButtonText}>Google</Text>
                    </Pressable>

                   
                  </View>
                </>
              )}

              <View style={styles.footerAction}>
                <Text style={styles.footerActionText}>
                  {isForgot
                    ? '¿Recuerdas tu contraseña?'
                    : isRegister
                      ? '¿Ya tienes una cuenta?'
                      : '¿Todavía no tienes cuenta?'}
                </Text>

                <Pressable
                  onPress={() =>
                    changeMode(
                      isForgot || isRegister ? 'login' : 'register'
                    )
                  }
                  accessibilityRole="button"
                >
                  <Text style={styles.footerLink}>
                    {isForgot || isRegister
                      ? 'Iniciar sesión'
                      : 'Crear cuenta'}
                  </Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.trustFooter}>
              <Ionicons
                name="heart-outline"
                size={16}
                color={colors.secondary}
              />

              <Text style={styles.trustText}>
                Un espacio pensado para cuidar de ti.
              </Text>
            </View>

            <Text style={styles.legalText}>
              Al continuar, aceptas nuestros términos de uso y política de
              privacidad.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type LayoutOptions = {
  horizontalPadding: number;
  contentMaxWidth: number;
  isCompact: boolean;
  isTablet: boolean;
  isShortScreen: boolean;
  isVeryShortScreen: boolean;
  isRegisterScreen: boolean;
  isDenseLayout: boolean;
};

function createStyles({
  horizontalPadding,
  contentMaxWidth,
  isCompact,
  isTablet,
  isShortScreen,
  isVeryShortScreen,
   isRegisterScreen,
  isDenseLayout,
}: LayoutOptions) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },

    keyboardContainer: {
      flex: 1,
      minHeight: 0,
    },

    scrollView: {
      flex: 1,
    },

    scrollContent: {
      flexGrow: 1,
      justifyContent: 'flex-start',
    },

    page: {
      width: '100%',
      maxWidth: isTablet ? 760 : undefined,
      alignSelf: 'center',
      paddingHorizontal: horizontalPadding,
      paddingTop: isDenseLayout ? 6 : isShortScreen ? 10 : 20,
      paddingBottom: isDenseLayout ? 6 : 16,
    },

    loadingScreen: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
    },

    brand: {
      alignItems: 'center',
      marginBottom: isDenseLayout ? 6 : isShortScreen ? 12 : 20,
    },

    logo: {
      width: isDenseLayout ? 36 : isShortScreen ? 48 : 60,
      height: isDenseLayout ? 36 : isShortScreen ? 48 : 60,
      borderRadius: isDenseLayout ? 12 : 20,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: isDenseLayout ? 4 : 8,
    },

    brandName: {
      fontFamily: 'PlusJakartaSans_700Bold',
      fontSize: isCompact ? 20 : 24,
      letterSpacing: isCompact ? 1.5 : 2.4,
      color: colors.text,
      textAlign: 'center',
    },

    brandCaption: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 10,
      letterSpacing: isCompact ? 0.8 : 1.5,
      color: colors.textSecondary,
      marginTop: 6,
      textAlign: 'center',
    },

    card: {
      width: '100%',
      maxWidth: contentMaxWidth,
      alignSelf: 'center',
      backgroundColor: colors.surface,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      padding: isDenseLayout ? 12 : isCompact ? 18 : 24,
      shadowColor: '#2B2824',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.04,
      shadowRadius: 20,
      elevation: 2,
    },

    intro: {
      marginBottom: isDenseLayout ? 8 : 20,
    },

    welcomeBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.secondaryContainer,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
      marginBottom: isVeryShortScreen ? 10 : 17,
      gap: 6,
    },

    welcomeBadgeText: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 10,
      letterSpacing: 0.8,
      color: colors.secondary,
    },

    title: {
      fontFamily: 'PlusJakartaSans_700Bold',
      fontSize: isCompact ? 24 : 28,
      lineHeight: isCompact ? 31 : 37,
      letterSpacing: -0.7,
      color: colors.text,
      marginBottom: 9,
    },

    subtitle: {
      fontFamily: 'PlusJakartaSans_400Regular',
      fontSize: 14,
      lineHeight: 22,
      color: colors.textSecondary,
    },

    fieldGroup: {
        marginBottom: isDenseLayout ? 7 : 14,
    },

    label: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 13,
      lineHeight: 18,
      color: colors.text,
      marginBottom: isDenseLayout ? 4 : 8,
    },

    inputContainer: {
      minHeight: isDenseLayout ? 44 : 52,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      borderRadius: 14,
      paddingHorizontal: 12,
      gap: 10,
    },

    input: {
      flex: 1,
      minWidth: 0,
      minHeight: isDenseLayout ? 42 : 50,
      paddingVertical: isDenseLayout ? 8 : 12,
      fontFamily: 'PlusJakartaSans_400Regular',
      fontSize: 14,
      color: colors.text,
    },

    iconButton: {
      minWidth: 40,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },

    forgotButton: {
      alignSelf: 'flex-end',
      paddingVertical: 6,
      marginTop: -4,
      marginBottom: isVeryShortScreen ? 10 : 20,
    },

    forgotText: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 12,
      color: colors.primary,
    },

    messageBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 9,
      padding: 12,
      borderRadius: 12,
      backgroundColor: colors.surfaceMuted,
      marginBottom: 16,
    },

    messageText: {
      flex: 1,
      fontFamily: 'PlusJakartaSans_400Regular',
      fontSize: 12,
      lineHeight: 19,
      color: colors.text,
    },

    primaryButton: {
  minHeight: 48,
  width: '100%',
  backgroundColor: colors.primary,
  borderRadius: 999,
  paddingHorizontal: 22,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  marginTop: 2,
},

    primaryButtonPressed: {
      backgroundColor: colors.primaryPressed,
      transform: [{ scale: 0.99 }],
    },

    buttonDisabled: {
      opacity: 0.65,
    },

    primaryButtonText: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 15,
      color: colors.onPrimary,
    },

   divider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginVertical: isDenseLayout ? 8 : 18,
    },

    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.surfaceBorder,
    },

    dividerText: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 9,
      letterSpacing: 1.2,
      color: colors.textMuted,
    },

    socialButtons: {
      flexDirection: 'row',
      gap: 12,
    },

    socialButton: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 9,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      borderRadius: 999,
      backgroundColor: colors.surface,
      paddingHorizontal: 10,
    },

    socialButtonPressed: {
      backgroundColor: colors.surfaceMuted,
    },

    socialButtonText: {
      fontFamily: 'PlusJakartaSans_600SemiBold',
      fontSize: 13,
      color: colors.text,
    },

    footerAction: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 5,
      marginTop: isVeryShortScreen ? 14 : 25,
    },

    footerActionText: {
      fontFamily: 'PlusJakartaSans_400Regular',
      fontSize: 12,
      color: colors.textSecondary,
    },

    footerLink: {
      fontFamily: 'PlusJakartaSans_700Bold',
      fontSize: 12,
      color: colors.primary,
      paddingVertical: 5,
    },

    trustFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      marginTop: isVeryShortScreen ? 10 : 18,
    },

    trustText: {
      fontFamily: 'PlusJakartaSans_500Medium',
      fontSize: 12,
      color: colors.secondary,
      textAlign: 'center',
    },

    legalText: {
      maxWidth: 330,
      alignSelf: 'center',
      fontFamily: 'PlusJakartaSans_400Regular',
      fontSize: 10,
      lineHeight: 16,
      textAlign: 'center',
      color: colors.textMuted,
      marginTop: 12,
    },
  });
}