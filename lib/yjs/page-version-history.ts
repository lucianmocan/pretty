import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { LAYOUT_MUTATION_ORIGIN } from './doc-store.ts'
import { capturePageSnapshot, restorePageSnapshot, type PageSnapshot } from './layout-store.ts'

const PAGE_VERSIONS = 'pretty:page-versions'
const CHECKPOINT_DELAY_MS = 750
export const PAGE_VERSION_ORIGIN = Symbol('pretty-page-versions')

export interface PageVersion {
  id: string
  timestamp: number
  kind: 'initial' | 'edit' | 'restore' | 'undo' | 'redo'
  previousId: string | null
  restoredFrom?: string
  snapshot: PageSnapshot
}

interface PageVersionHistory {
  flush: () => void
  restore: (versionId: string) => boolean
}

const sessions = new WeakMap<Y.Doc, PageVersionHistory>()

export function readPageVersions(doc: Y.Doc): PageVersion[] {
  return doc.getArray<PageVersion>(PAGE_VERSIONS).toArray()
}

/** Duplicates start their own timeline and own only their current image assets. */
export function encodePageWithoutVersions(doc: Y.Doc): Uint8Array {
  const update = Y.encodeStateAsUpdate(doc)
  if (doc.getArray<PageVersion>(PAGE_VERSIONS).length === 0) return update
  const copy = new Y.Doc()
  try {
    Y.applyUpdate(copy, update)
    const versions = copy.getArray<PageVersion>(PAGE_VERSIONS)
    versions.delete(0, versions.length)
    return Y.encodeStateAsUpdate(copy)
  } finally {
    copy.destroy()
  }
}

export function startPageVersionHistory(doc: Y.Doc, undoManager: Y.UndoManager): PageVersionHistory {
  const existing = sessions.get(doc)
  if (existing) return existing

  const versions = doc.getArray<PageVersion>(PAGE_VERSIONS)
  let timer: ReturnType<typeof setTimeout> | null = null
  let restoring = false

  function record(snapshot: PageSnapshot | null, kind: PageVersion['kind'], restoredFrom?: string) {
    if (!snapshot || doc.isDestroyed) return
    const previous = versions.get(versions.length - 1)
    if (previous && JSON.stringify(previous.snapshot) === JSON.stringify(snapshot)) return
    const version: PageVersion = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      kind,
      previousId: previous?.id ?? null,
      ...(restoredFrom ? { restoredFrom } : {}),
      snapshot,
    }
    doc.transact(() => versions.push([version]), PAGE_VERSION_ORIGIN)
  }

  function takePendingSnapshot() {
    if (timer === null) return null
    clearTimeout(timer)
    timer = null
    return capturePageSnapshot(doc)
  }

  function flush() {
    record(takePendingSnapshot(), 'edit')
  }

  function beforeTransaction(transaction: Y.Transaction) {
    if (transaction.origin !== undoManager) return
    const before = takePendingSnapshot()
    if (before) queueMicrotask(() => record(before, 'edit'))
  }

  function afterTransaction(transaction: Y.Transaction) {
    if (restoring || transaction.changed.size === 0 || transaction.meta.get('addToHistory') === false) return
    if (transaction.origin === undoManager) {
      const snapshot = capturePageSnapshot(doc)
      const kind = undoManager.redoing ? 'redo' : 'undo'
      queueMicrotask(() => record(snapshot, kind))
    } else if (transaction.origin === LAYOUT_MUTATION_ORIGIN || transaction.origin === ySyncPluginKey) {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(flush, CHECKPOINT_DELAY_MS)
    }
  }

  const session: PageVersionHistory = {
    flush,
    restore(versionId) {
      const target = readPageVersions(doc).find(({ id }) => id === versionId)
      if (!target || doc.isDestroyed) return false
      flush()
      const before = capturePageSnapshot(doc)
      if (!before || JSON.stringify(before) === JSON.stringify(target.snapshot)) return false
      record(before, 'edit')
      restoring = true
      try {
        restorePageSnapshot(doc, undoManager, target.snapshot)
      } finally {
        restoring = false
      }
      record(capturePageSnapshot(doc), 'restore', versionId)
      return true
    },
  }
  sessions.set(doc, session)
  record(capturePageSnapshot(doc), versions.length === 0 ? 'initial' : 'edit')
  doc.on('beforeTransaction', beforeTransaction)
  doc.on('afterTransaction', afterTransaction)
  doc.on('destroy', () => {
    if (timer !== null) clearTimeout(timer)
    doc.off('beforeTransaction', beforeTransaction)
    doc.off('afterTransaction', afterTransaction)
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', flush)
  })
  if (typeof window !== 'undefined') window.addEventListener('pagehide', flush)
  return session
}
