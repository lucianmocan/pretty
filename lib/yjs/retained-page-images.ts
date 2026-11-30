import type * as Y from 'yjs'
import { parseLocalImageSrc } from '@/lib/images/local-store.ts'

const RETAINED_PAGE_IMAGES = 'retained-page-images'

export function retainedPageImageSources(doc: Y.Doc): Iterable<string> {
  return doc.getMap<true>(RETAINED_PAGE_IMAGES).keys()
}

/** History can restore images that are absent from the current tree. Hold
 * these references until permanent page deletion, including across reloads. */
export function retainPageImages(doc: Y.Doc, sources: Iterable<string | null | undefined>): void {
  const retained = doc.getMap<true>(RETAINED_PAGE_IMAGES)
  const missing = [...new Set(sources)].filter((src): src is string =>
    Boolean(src && parseLocalImageSrc(src) && !retained.has(src)),
  )
  if (!missing.length) return
  doc.transact((transaction) => {
    transaction.meta.set('addToHistory', false)
    for (const src of missing) retained.set(src, true)
  })
}

/** A full Yjs snapshot carries the source page's retention data. Clear it
 * after a duplicate has replaced its live references with independent copies. */
export function clearRetainedPageImages(doc: Y.Doc): void {
  doc.getMap<true>(RETAINED_PAGE_IMAGES).clear()
}
