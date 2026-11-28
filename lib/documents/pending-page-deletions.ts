import { completePageDeletion, listDocuments, pendingPageDeletions } from './manifest.ts'

/** Cleanup may run again after a reload or after a failure to acknowledge a
 * finished job. Each operation must tolerate a resource already being gone. */
export async function processPendingPageDeletions(cleanup: (pageId: string) => Promise<void>): Promise<void> {
  const failures: unknown[] = []
  for (const pageId of pendingPageDeletions()) {
    try {
      // Treat a still-listed page as live even if an older or conflicting
      // manifest also left a cleanup record for it.
      if (listDocuments().some(({ id, pageIds }) => (pageIds?.length ? pageIds : [id]).includes(pageId))) continue
      await cleanup(pageId)
      await completePageDeletion(pageId)
    } catch (cause) {
      failures.push(cause)
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'Some deleted pages still need cleanup.')
}
