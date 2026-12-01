import * as Y from 'yjs'
import { IndexeddbPersistence } from 'y-indexeddb'
import { ySyncPluginKey } from '@tiptap/y-tiptap'

export const LAYOUT_MAP = 'layout'

// Explicit transaction origin for every layout-tree mutation (see
// lib/yjs/layout-store.ts) -- passed as doc.transact()'s second argument so
// the shared UndoManager below can track it specifically. Deliberately NOT
// tracking the default `null` origin: y-indexeddb's own initial-load
// transaction (see node_modules/y-indexeddb/src/y-indexeddb.js, the
// `Y.transact(idbPersistence.doc, () => { ...applyUpdate... })` call that
// replays persisted history on startup) also uses `null`, since it never
// passes an origin either. Tracking `null` broadly would let the very first
// Cmd+Z after opening a document undo that whole initial load instead of a
// real edit -- a dedicated origin avoids that entirely.
export const LAYOUT_MUTATION_ORIGIN = Symbol('scripture-layout-mutation')

/** Each block's Tiptap content lives in its own fragment, keyed by block id. */
export function blockFragmentName(blockId: string): string {
  return `block:${blockId}`
}

export interface DocEntry {
  doc: Y.Doc
  persistence: IndexeddbPersistence
  synced: Promise<void>
  isSynced: boolean
  undoManager: Y.UndoManager | null
}

const docs = new Map<string, DocEntry>()
const PAGE_UPDATES_STORE = 'updates'

function pageDatabaseName(id: string): string {
  return `scripture:${id}`
}

/** Commit a complete new page before publishing it in the document list. */
export function storeNewPage(id: string, doc: Y.Doc): Promise<void> {
  const snapshot = Y.encodeStateAsUpdate(doc)
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(pageDatabaseName(id))
    let created = false
    request.onupgradeneeded = () => {
      // Use the same stores and update format as y-indexeddb's live provider.
      const updates = request.result.createObjectStore(PAGE_UPDATES_STORE, { autoIncrement: true })
      request.result.createObjectStore('custom')
      updates.add(snapshot)
      created = true
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      request.result.close()
      if (created) resolve()
      else reject(new Error('The new page already exists.'))
    }
  })
}

/**
 * One Y.Doc per document id, cached across the client session so re-renders
 * (and multiple components) share the same instance. IndexedDB-backed, so
 * content survives reloads. Browser-only -- call from client components.
 */
export function getYDoc(id: string): DocEntry {
  let entry = docs.get(id)
  if (!entry) {
    const doc = new Y.Doc()
    const persistence = new IndexeddbPersistence(pageDatabaseName(id), doc)
    let resolveSynced!: () => void
    const synced = new Promise<void>((resolve) => {
      resolveSynced = resolve
    })
    const createdEntry: DocEntry = {
      doc,
      persistence,
      synced,
      isSynced: false,
      undoManager: null,
    }
    persistence.once('synced', () => {
      persistence.db?.addEventListener('versionchange', (event) => {
        if (event.newVersion === null && docs.get(id) === createdEntry) {
          docs.delete(id)
          doc.destroy()
        }
      })
      createdEntry.isSynced = true
      resolveSynced()
    })
    entry = createdEntry
    docs.set(id, createdEntry)
  }
  return entry
}

function openStoredPage(id: string, signal: AbortSignal): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const request = indexedDB.open(pageDatabaseName(id))
    let missing = false
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    request.onupgradeneeded = () => {
      // Browsers create a missing database on open. Roll that back for reads.
      missing = true
      request.transaction?.abort()
    }
    request.onerror = () => {
      signal.removeEventListener('abort', cancel)
      if (missing && request.error?.name === 'AbortError') resolve(null)
      else reject(request.error)
    }
    request.onsuccess = () => {
      signal.removeEventListener('abort', cancel)
      // An open request cannot be aborted. Close the handle if it arrived late.
      if (signal.aborted) request.result.close()
      else resolve(request.result)
    }
  })
}

async function readStoredPageUpdates(id: string, signal: AbortSignal): Promise<Uint8Array[]> {
  const db = await openStoredPage(id, signal)
  if (!db) return []
  try {
    signal.throwIfAborted()
    // y-indexeddb stores Yjs updates by increasing key in the updates store.
    const transaction = db.transaction(PAGE_UPDATES_STORE, 'readonly')
    const request = transaction.objectStore(PAGE_UPDATES_STORE).getAll()
    return await new Promise<Uint8Array[]>((resolve, reject) => {
      const cancel = () => {
        try {
          transaction.abort()
        } catch {
          // The transaction may have finished before its event was delivered.
        }
        reject(signal.reason)
      }
      signal.addEventListener('abort', cancel, { once: true })
      transaction.oncomplete = () => {
        signal.removeEventListener('abort', cancel)
        resolve(request.result)
      }
      transaction.onabort = () => {
        signal.removeEventListener('abort', cancel)
        reject(transaction.error ?? new DOMException('Could not read the saved page.', 'AbortError'))
      }
    })
  } finally {
    db.close()
  }
}

/** Read a page synchronously from its loaded Y.Doc or from an isolated saved snapshot. */
export async function readPageYDoc<T>(id: string, signal: AbortSignal, read: (doc: Y.Doc) => T): Promise<T> {
  signal.throwIfAborted()
  const cached = docs.get(id)
  if (cached?.isSynced) return read(cached.doc)

  const updates = await readStoredPageUpdates(id, signal)
  signal.throwIfAborted()
  const doc = new Y.Doc()
  try {
    doc.transact(() => {
      for (const update of updates) Y.applyUpdate(doc, update)
    })
    return read(doc)
  } finally {
    doc.destroy()
  }
}

/**
 * One shared Y.UndoManager per doc, scoped to the WHOLE Y.Doc (not a single
 * fragment) -- Yjs supports passing a Doc directly as scope, which tracks
 * every shared type under it. That gives every block editor plus every
 * layout-tree edit (see lib/yjs/layout-store.ts) a single, unified undo
 * history, matching how Cmd+Z is expected to feel across the whole canvas.
 * Every editor's Collaboration extension must be configured with this same
 * instance (via `yUndoOptions: { undoManager }`) rather than letting each
 * one create its own.
 */
export function getUndoManager(id: string): Y.UndoManager {
  const entry = getYDoc(id)
  if (!entry.undoManager) {
    entry.undoManager = new Y.UndoManager(entry.doc, {
      trackedOrigins: new Set([ySyncPluginKey, LAYOUT_MUTATION_ORIGIN]),
      captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    })
  }
  return entry.undoManager
}

/**
 * Wipes a document's local IndexedDB state and drops it from the in-memory
 * cache.
 */
export async function deleteYDoc(id: string): Promise<void> {
  const entry = docs.get(id)
  if (entry) {
    await entry.persistence.destroy()
    docs.delete(id)
    entry.doc.destroy()
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(pageDatabaseName(id))
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('This page is still open in another tab.'))
  })
}
