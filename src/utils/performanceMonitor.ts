// ==================================================
// MONITOR DE RENDIMIENTO
// ==================================================

let sequence = 0;

function isPerformanceEnabled(): boolean {
  return (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ === true
  );
}

function now(): number {
  return (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  )
    ? performance.now()
    : Date.now();
}

// ==================================================
// MEDICION DE OPERACIONES ASINCRONAS
// ==================================================

export async function measurePerformance<T>(
  name: string,
  operation: () => Promise<T>
): Promise<T> {

  if (!isPerformanceEnabled()) {
    return operation();
  }

  const id = ++sequence;
  const startedAt = now();

  console.log(
    `[PERF][${id}] START ${name}`
  );

  try {

    const result = await operation();

    const elapsed = Math.max(
      0,
      Math.round(now() - startedAt)
    );

    console.log(
      `[PERF][${id}] OK ${name} ${elapsed} ms`
    );

    return result;

  } catch (error) {

    const elapsed = Math.max(
      0,
      Math.round(now() - startedAt)
    );

    console.log(
      `[PERF][${id}] ERROR ${name} ${elapsed} ms`
    );

    throw error;
  }
}
