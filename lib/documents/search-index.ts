import type { JSONContent } from '@tiptap/core'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { readPageYDoc, blockFragmentName } from '@/lib/yjs/doc-store'
import { toPlainTree } from '@/lib/yjs/layout-store'
import { collectByKind } from '@/lib/layout/tree-utils'

// There's no live ProseMirror doc here (this runs outside the editor), so
// walk the plain JSON content tree directly instead.
function extractPlainText(node: JSONContent): string {
  if (node.text) return node.text
  if (node.content) return node.content.map(extractPlainText).join('')
  return ''
}

/**
 * Concatenated, lowercased plain text of every code/text block (plus code
 * block filenames) across every page of a document. Document content lives
 * in per-page Y.Docs. Read those pages in order to build the dashboard index.
 */
export async function extractDocumentText(pageIds: readonly string[], signal: AbortSignal): Promise<string> {
  const parts: string[] = []
  for (const pageId of pageIds) {
    await readPageYDoc(pageId, signal, (doc) => {
      const tree = toPlainTree(doc)
      if (!tree) return
      for (const node of [...collectByKind(tree, 'code'), ...collectByKind(tree, 'text')]) {
        if (node.kind === 'code' && node.filename) parts.push(node.filename)
        const fragment = doc.getXmlFragment(blockFragmentName(node.id))
        parts.push(extractPlainText(yXmlFragmentToProsemirrorJSON(fragment)))
      }
    })
  }
  return parts.join(' ').toLowerCase()
}
