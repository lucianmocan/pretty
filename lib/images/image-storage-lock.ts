let localTail = Promise.resolve()

/** Clipboard reads can overlap, but page cleanup waits for them to finish. */
export async function withImageStorageLock<T>(
  operation: () => Promise<T>,
  mode: LockMode = 'exclusive',
): Promise<T> {
  if (globalThis.navigator?.locks) {
    return navigator.locks.request('scripture:page-cleanup', { mode }, operation)
  }
  const result = localTail.then(operation)
  localTail = result.then(() => undefined, () => undefined)
  return result
}
