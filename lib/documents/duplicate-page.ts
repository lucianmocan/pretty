'use client'

import * as Y from 'yjs'
import { insertDuplicatedPage } from '@/lib/documents/manifest'
import { collectByKind } from '@/lib/layout/tree-utils'
import { withCopiedImageSources } from '@/lib/images/copy-sources'
import { deleteYDoc, getYDoc, LAYOUT_MUTATION_ORIGIN } from '@/lib/yjs/doc-store'
import { ensureRootFrame, toPlainTree, updateImageProps } from '@/lib/yjs/layout-store'
import { clearRetainedPageImages } from '@/lib/yjs/retained-page-images'

/** Copies a page into a new, independent Y.Doc and only then makes it visible
 * in the document manifest. This includes every Tiptap fragment in the Yjs
 * update, not only the layout tree. */
export async function duplicatePage(docId: string, sourcePageId: string): Promise<string> {
  const duplicatePageId = crypto.randomUUID()

  try {
    const source = getYDoc(sourcePageId)
    await source.synced
    ensureRootFrame(source.doc)
    const sourceTree = toPlainTree(source.doc)
    if (!sourceTree) throw new Error('The page could not be loaded for duplication.')

    const duplicate = getYDoc(duplicatePageId)
    await duplicate.synced
    Y.applyUpdate(duplicate.doc, Y.encodeStateAsUpdate(source.doc), LAYOUT_MUTATION_ORIGIN)

    return await withCopiedImageSources([sourceTree], async (copies) => {
      for (const { id, src } of collectByKind(sourceTree, 'image')) {
        const copiedSrc = src && copies.get(src)
        updateImageProps(duplicate.doc, id, {
          ...(copiedSrc && { src: copiedSrc }),
          retainedSources: [],
        })
      }
      clearRetainedPageImages(duplicate.doc)
      await insertDuplicatedPage(docId, sourcePageId, duplicatePageId)
      return duplicatePageId
    })
  } catch (cause) {
    await deleteYDoc(duplicatePageId).catch(() => undefined)
    throw cause
  }
}
