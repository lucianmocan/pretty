import type { Doc, UndoManager } from 'yjs'
import { selectedSubtrees } from '@/lib/layout/tree-utils.ts'
import { duplicateNodes, toPlainTree } from '@/lib/yjs/layout-store.ts'

export function duplicateLayers(doc: Doc, undoManager: UndoManager, selectedIds: readonly string[]): string[] {
  if (doc.isDestroyed || selectedIds.length === 0) return []
  const tree = toPlainTree(doc)
  if (!tree) return []
  const ids = selectedSubtrees(tree, selectedIds).map(({ id }) => id)
  return duplicateNodes(doc, undoManager, ids)
}
