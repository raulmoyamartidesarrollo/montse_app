// ==================================================
// PETICIONES ASINCRONAS COMPARTIDAS
// ==================================================

export function createSharedRequests<T>() {

  const pending = new Map<string, Promise<T>>();

  function run(
    key: string,
    operation: () => Promise<T>
  ): Promise<T> {

    const existing = pending.get(key);

    if (existing) {
      return existing;
    }

    const request = Promise.resolve()
      .then(operation)
      .finally(() => {

        if (pending.get(key) === request) {
          pending.delete(key);
        }
      });

    pending.set(key, request);

    return request;
  }

  function clear(): void {
    pending.clear();
  }

  function size(): number {
    return pending.size;
  }

  return {
    run,
    clear,
    size,
  };
}
