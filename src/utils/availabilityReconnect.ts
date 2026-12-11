const RETRY_DELAYS = [
  1_000,
  2_000,
  4_000,
  8_000,
  16_000,
  30_000,
] as const;

const RECOVERABLE_ERRORS = new Set([
  'unavailable',
  'deadline-exceeded',
  'aborted',
  'internal',
  'unknown',
  'resource-exhausted',
  'cancelled',
]);

export function isRecoverableSynchronizationError(
  code: unknown
): boolean {

  return (
    typeof code === 'string' &&
    RECOVERABLE_ERRORS.has(
      code.replace(/^firestore\//, '')
    )
  );
}

export function getSynchronizationRetryDelay(
  attempt: number
): number | null {

  if (
    !Number.isSafeInteger(attempt) ||
    attempt < 0 ||
    attempt >= RETRY_DELAYS.length
  ) {
    return null;
  }

  return RETRY_DELAYS[attempt];
}
