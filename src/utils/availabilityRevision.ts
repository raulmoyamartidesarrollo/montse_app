// ==================================================
// CONTROL DE REVISIONES DE DISPONIBILIDAD
// ==================================================

export function parseAvailabilityRevision(
  value: unknown
): number | null {

  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const revision = (
    value as Record<string, unknown>
  ).revision;

  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    return null;
  }

  return revision;
}

export function createAvailabilityRevisionTracker() {

  let revision: number | null = null;

  function accept(next: number): boolean {

    if (
      !Number.isSafeInteger(next) ||
      next < 0
    ) {
      return false;
    }

    if (
      revision !== null &&
      next <= revision
    ) {
      return false;
    }

    revision = next;

    return true;
  }

  function current(): number | null {

    return revision;
  }

  function reset(): void {

    revision = null;
  }

  return {
    accept,
    current,
    reset,
  };
}
