import type { Doc, UndoManager } from 'yjs'
import { selectedSubtrees } from '@/lib/layout/tree-utils.ts'
import { removeNodes, toPlainTree } from '@/lib/yjs/layout-store.ts'

interface DeleteSelectionResult {
  deletedIds: string[]
  nextSelectionId: string
  undoEntry: UndoManager['undoStack'][number] | undefined
}

export function deleteSelection(
  doc: Doc,
  undoManager: UndoManager,
  selectedIds: readonly string[],
): DeleteSelectionResult | null {
  if (doc.isDestroyed || selectedIds.length === 0) return null
  const tree = toPlainTree(doc)
  if (!tree) return null
  const selected = selectedSubtrees(tree, selectedIds)
  const first = selected[0]
  if (!first) return null

  const deletedIds = selected.map(({ id }) => id)
  const removed = new Set(deletedIds)
  const { id: firstId, parent } = first
  const siblings = parent.children ?? []
  const index = siblings.findIndex(({ id }) => id === firstId)
  const next = siblings.slice(index + 1).find(({ id }) => !removed.has(id))
    ?? siblings.slice(0, index).reverse().find(({ id }) => !removed.has(id))
    ?? parent

  const before = undoManager.undoStack.length
  undoManager.stopCapturing()
  try {
    removeNodes(doc, deletedIds)
  } finally {
    undoManager.stopCapturing()
  }
  return { deletedIds, nextSelectionId: next.id, undoEntry: undoManager.undoStack[before] }
}
