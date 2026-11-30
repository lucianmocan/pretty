'use client'

import { useSyncExternalStore } from 'react'
import type { LayoutNode } from '@/lib/layout/types'
import { getLayoutTreeStore } from '@/lib/yjs/layout-tree-cache'

const emptyStore = {
  getSnapshot: () => null,
  subscribe: () => () => undefined,
}

/** Subscribes to the shared snapshot for the current page. */
export function useLayoutTree(docId: string | null): LayoutNode | null {
  const store = docId ? getLayoutTreeStore(docId) : emptyStore
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)
}
