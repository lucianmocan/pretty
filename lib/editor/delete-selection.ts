import type { Doc, UndoManager } from 'yjs'
import type { LayoutNode } from '../layout/types'
import { removeNodes, toPlainTree } from '../yjs/layout-store.ts'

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
  const requested = new Set(selectedIds)
  requested.delete(tree.id)
  if (requested.size === 0) return null

  const parents = new Map<string, LayoutNode>()
  function collectSelectedRoots(parent: LayoutNode) {
    for (const child of parent.children ?? []) {
      if (requested.has(child.id)) parents.set(child.id, parent)
      else collectSelectedRoots(child)
    }
  }
  collectSelectedRoots(tree)

  // Keep selection order for the fallback. A selected ancestor owns the
  // removal of its subtree, including any selected descendants.
  const deletedIds = [...requested].filter((id) => parents.has(id))
  const firstId = deletedIds[0]
  const parent = parents.get(firstId)
  if (!parent) return null
  const siblings = parent.children ?? []
  const index = siblings.findIndex(({ id }) => id === firstId)
  const next = siblings.slice(index + 1).find(({ id }) => !parents.has(id))
    ?? siblings.slice(0, index).reverse().find(({ id }) => !parents.has(id))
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
