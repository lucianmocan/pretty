import type { LayoutNode, LayoutNodeKind } from './types'

export function findNode(tree: LayoutNode, id: string): LayoutNode | null {
  if (tree.id === id) return tree
  for (const child of tree.children ?? []) {
    const found = findNode(child, id)
    if (found) return found
  }
  return null
}

/** The direct parent frame of `id`, or null if `id` is the root or not found. */
export function findParent(tree: LayoutNode, id: string): LayoutNode | null {
  for (const child of tree.children ?? []) {
    if (child.id === id) return tree
    const found = findParent(child, id)
    if (found) return found
  }
  return null
}

/** Resolves selected subtrees in selection order, skipping children of selected frames. */
export function selectedSubtrees(tree: LayoutNode, selectedIds: readonly string[]): Array<{ id: string; parent: LayoutNode }> {
  const requested = new Set(selectedIds)
  requested.delete(tree.id)
  if (requested.size === 0) return []

  const parents = new Map<string, LayoutNode>()
  function visit(parent: LayoutNode) {
    for (const child of parent.children ?? []) {
      if (requested.has(child.id)) parents.set(child.id, parent)
      else visit(child)
    }
  }
  visit(tree)

  return [...requested].flatMap((id) => {
    const parent = parents.get(id)
    return parent ? [{ id, parent }] : []
  })
}

export function findFirstByKind(tree: LayoutNode, kind: LayoutNodeKind): LayoutNode | null {
  if (tree.kind === kind) return tree
  for (const child of tree.children ?? []) {
    const found = findFirstByKind(child, kind)
    if (found) return found
  }
  return null
}

export function collectByKind(tree: LayoutNode, kind: LayoutNodeKind): LayoutNode[] {
  const results: LayoutNode[] = tree.kind === kind ? [tree] : []
  for (const child of tree.children ?? []) {
    results.push(...collectByKind(child, kind))
  }
  return results
}
