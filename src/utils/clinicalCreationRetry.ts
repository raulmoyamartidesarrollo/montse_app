/**
 * Determina si el primer intento de creación
 * ha sido rechazado explícitamente.
 *
 * Una operación previamente incierta no debe
 * considerarse descartada por un error posterior.
 */

const DEFINITIVE_REJECTION_CODES = new Set([
  'functions/invalid-argument',
  'functions/permission-denied',
  'functions/unauthenticated',
  'functions/not-found',
  'functions/failed-precondition',
  'functions/aborted',
]);

export function getClinicalCreationErrorCode(
  error: unknown
): string {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('code' in error) ||
    typeof error.code !== 'string'
  ) {
    return '';
  }

  return error.code;
}

export function canResetClinicalCreation(
  error: unknown,
  wasPreviouslyUncertain: boolean
): boolean {
  if (wasPreviouslyUncertain) {
    return false;
  }

  return DEFINITIVE_REJECTION_CODES.has(
    getClinicalCreationErrorCode(error)
  );
}

export function getClinicalCreationRejectionMessage(
  error: unknown
): string {
  switch (getClinicalCreationErrorCode(error)) {
    case 'functions/invalid-argument':
      return 'Revisa los datos introducidos antes de volver a guardar.';

    case 'functions/permission-denied':
      return 'No tienes permisos para registrar esta sesión.';

    case 'functions/unauthenticated':
      return 'Debes volver a iniciar sesión.';

    case 'functions/not-found':
      return 'El paciente, episodio o cita ya no está disponible.';

    case 'functions/failed-precondition':
      return 'El estado del paciente, episodio o cita no permite registrar la sesión. Actualiza la información antes de continuar.';

    case 'functions/aborted':
      return 'La operación ha sido rechazada. Actualiza la información antes de volver a intentarlo.';

    default:
      return 'No se ha podido confirmar el guardado.';
  }
}
