import { getUndoManager, getYDoc, type DocEntry } from './doc-store.ts'
import { ensureRootFrame, toPlainTree } from './layout-store.ts'
import { startPageVersionHistory } from './page-version-history.ts'
import type { LayoutNode } from '@/lib/layout/types'

type LayoutRoot = ReturnType<typeof ensureRootFrame>

interface LayoutTreeCacheDependencies {
  loadPage: (docId: string) => Pick<DocEntry, 'doc' | 'synced'>
  initializeHistory: (docId: string) => void
}

function createLayoutTreeStore(docId: string, { loadPage, initializeHistory }: LayoutTreeCacheDependencies) {
  let snapshot: LayoutNode | null = null
  let root: LayoutRoot | null = null
  let observing = false
  let disposed = false
  let loadPromise: Promise<void> | null = null
  const listeners = new Set<() => void>()

  const notify = () => listeners.forEach((listener) => listener())
  const update = () => {
    if (!root?.doc || disposed) return
    snapshot = toPlainTree(root.doc)
    notify()
  }
  const beginObserving = () => {
    if (!root || observing || listeners.size === 0 || disposed) return
    root.observeDeep(update)
    observing = true
  }
  const stopObserving = () => {
    if (!root || !observing) return
    root.unobserveDeep(update)
    observing = false
  }
  const preload = () => {
    if (loadPromise) return loadPromise
    const entry = loadPage(docId)
    loadPromise = entry.synced.then(() => {
      if (disposed) return
      root = ensureRootFrame(entry.doc)
      // Track the first edit on blank pages after loading and creating the root.
      initializeHistory(docId)
      snapshot = toPlainTree(entry.doc)
      beginObserving()
      notify()
    })
    return loadPromise
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      if (disposed) return () => undefined
      listeners.add(listener)
      void preload()
      if (root?.doc && !observing) {
        beginObserving()
        // The document may have changed while this store had no subscribers.
        snapshot = toPlainTree(root.doc)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) stopObserving()
      }
    },
    preload,
    dispose() {
      disposed = true
      stopObserving()
      listeners.clear()
      root = null
      snapshot = null
    },
  }
}

export function createLayoutTreeCache(deps: LayoutTreeCacheDependencies) {
  const stores = new Map<string, ReturnType<typeof createLayoutTreeStore>>()

  function getLayoutTreeStore(docId: string) {
    let store = stores.get(docId)
    if (!store) {
      store = createLayoutTreeStore(docId, deps)
      stores.set(docId, store)
    }
    return store
  }

  function preloadLayoutTree(docId: string): Promise<void> {
    return getLayoutTreeStore(docId).preload()
  }

  function clearLayoutTreeCache(docId: string): void {
    stores.get(docId)?.dispose()
    stores.delete(docId)
  }

  return { getLayoutTreeStore, preloadLayoutTree, clearLayoutTreeCache }
}

export const { getLayoutTreeStore, preloadLayoutTree, clearLayoutTreeCache } = createLayoutTreeCache({
  loadPage: getYDoc,
  initializeHistory(pageId) {
    const undoManager = getUndoManager(pageId)
    startPageVersionHistory(undoManager.doc, undoManager)
  },
})
