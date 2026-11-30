import type { Doc, UndoManager } from 'yjs'
import { findNode, findParent } from '@/lib/layout/tree-utils.ts'
import { pasteClipboard, toPlainTree, type ClipboardPasteOptions } from '@/lib/yjs/layout-store.ts'

export async function pasteLayers(
  doc: Doc,
  undoManager: UndoManager,
  selectedIds: readonly string[],
  options: ClipboardPasteOptions = {},
): Promise<string[]> {
  const tree = toPlainTree(doc)
  if (!tree) return []

  const selected = findNode(tree, selectedIds[0] ?? tree.id)
  const parent = selected?.kind === 'frame' ? selected : selected && findParent(tree, selected.id)
  return pasteClipboard(doc, parent?.id ?? tree.id, { ...options, undoManager })
}
