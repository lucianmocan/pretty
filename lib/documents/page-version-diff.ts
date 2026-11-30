import type { LayoutNode } from '@/lib/layout/types'
import { plainTextFromDocument } from '@/lib/tiptap/syntax-document.ts'
import type { PageSnapshot } from '@/lib/yjs/layout-store'

export interface PageVersionChange {
  id: string
  name: string
  kind: 'added' | 'removed' | 'changed'
  detail: string
  text?: { before: string; after: string }
}

function indexNodes(tree: LayoutNode) {
  const nodes = new Map<string, { fields: Omit<LayoutNode, 'children'>; parentId: string | null; index: number }>()
  function visit({ children, ...fields }: LayoutNode, parentId: string | null, index: number) {
    nodes.set(fields.id, { fields, parentId, index })
    children?.forEach((child, childIndex) => visit(child, fields.id, childIndex))
  }
  visit(tree, null, 0)
  return nodes
}

function layerName(node: Omit<LayoutNode, 'children'>): string {
  if (node.label?.trim()) return node.label.trim()
  if (node.kind === 'code') return node.filename?.trim() || 'Code block'
  if (node.kind === 'image') return node.alt?.trim() || 'Image'
  if (node.kind === 'text') return 'Text block'
  return node.id === 'root' ? 'Canvas' : 'Frame'
}

export function comparePageVersions(before: PageSnapshot, after: PageSnapshot): PageVersionChange[] {
  const previous = indexNodes(before.tree)
  const current = indexNodes(after.tree)
  const changes: PageVersionChange[] = []
  for (const [id, next] of current) {
    const old = previous.get(id)
    const name = layerName(next.fields)
    if (!old) {
      changes.push({ id, name, kind: 'added', detail: 'Layer added' })
      continue
    }
    const beforeText = before.content[id]
    const afterText = after.content[id]
    const contentChanged = JSON.stringify(beforeText) !== JSON.stringify(afterText)
    const fieldsChanged = new Set(Object.keys({ ...old.fields, ...next.fields }).filter((key) => {
      const field = key as keyof typeof next.fields
      return JSON.stringify(old.fields[field]) !== JSON.stringify(next.fields[field])
    }))
    const details: string[] = []
    if (contentChanged) details.push('Content edited')
    if (old.parentId !== next.parentId || fieldsChanged.has('x') || fieldsChanged.has('y')) {
      details.push('Position changed')
    } else if (old.index !== next.index) {
      details.push('Layer order changed')
    }
    fieldsChanged.delete('x')
    fieldsChanged.delete('y')
    if (fieldsChanged.has('width') || fieldsChanged.has('height')) details.push('Size changed')
    fieldsChanged.delete('width')
    fieldsChanged.delete('height')
    if (fieldsChanged.size) details.push('Properties changed')
    if (!details.length) continue
    const previousText = beforeText ? plainTextFromDocument(beforeText) : ''
    const currentText = afterText ? plainTextFromDocument(afterText) : ''
    changes.push({
      id,
      name,
      kind: 'changed',
      detail: details.join(' · '),
      ...(contentChanged && previousText !== currentText
        ? { text: { before: previousText, after: currentText } }
        : {}),
    })
  }
  for (const [id, old] of previous) {
    if (!current.has(id)) changes.push({ id, name: layerName(old.fields), kind: 'removed', detail: 'Layer removed' })
  }
  return changes
}
