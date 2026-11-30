'use client'

import * as Y from 'yjs'
import { insertDuplicatedPage } from './manifest.ts'
import { collectByKind } from '@/lib/layout/tree-utils.ts'
import { withCopiedImageSources, type ImageCopyDependencies } from '@/lib/images/copy-sources.ts'
import { deleteYDoc, getYDoc, LAYOUT_MUTATION_ORIGIN } from '@/lib/yjs/doc-store.ts'
import { ensureRootFrame, toPlainTree, updateImageProps } from '@/lib/yjs/layout-store.ts'
import { encodePageWithoutVersions } from '@/lib/yjs/page-version-history.ts'
import { clearRetainedPageImages } from '@/lib/yjs/retained-page-images.ts'

interface PageDuplicationDependencies {
  loadPage: (pageId: string) => Promise<Y.Doc>
  publishPage: (docId: string, sourcePageId: string, duplicatePageId: string) => Promise<void>
  deleteLocalPage: (pageId: string) => Promise<void>
  images?: ImageCopyDependencies
}

const browserDuplication: PageDuplicationDependencies = {
  async loadPage(pageId) {
    const { doc, synced } = getYDoc(pageId)
    await synced
    return doc
  },
  publishPage: insertDuplicatedPage,
  deleteLocalPage: deleteYDoc,
}

/** Copies a page into a new, independent Y.Doc and only then makes it visible
 * in the document manifest. This includes every Tiptap fragment in the Yjs
 * update, not only the layout tree. */
export async function duplicatePage(
  docId: string,
  sourcePageId: string,
  deps: PageDuplicationDependencies = browserDuplication,
): Promise<string> {
  const duplicatePageId = crypto.randomUUID()
  let destinationStarted = false

  try {
    const source = await deps.loadPage(sourcePageId)
    if (source.isDestroyed) throw new Error('The page could not be loaded for duplication.')
    ensureRootFrame(source)
    const sourceTree = toPlainTree(source)
    if (!sourceTree) throw new Error('The page could not be loaded for duplication.')
    // Capture the image references and their document from the same revision.
    const snapshot = encodePageWithoutVersions(source)

    destinationStarted = true
    const duplicate = await deps.loadPage(duplicatePageId)
    return await withCopiedImageSources([sourceTree], async (copies) => {
      Y.applyUpdate(duplicate, snapshot, LAYOUT_MUTATION_ORIGIN)
      for (const { id, src } of collectByKind(sourceTree, 'image')) {
        const copiedSrc = src && copies.get(src)
        updateImageProps(duplicate, id, {
          ...(copiedSrc && { src: copiedSrc }),
          retainedSources: [],
        })
      }
      clearRetainedPageImages(duplicate)
      await deps.publishPage(docId, sourcePageId, duplicatePageId)
      return duplicatePageId
    }, deps.images)
  } catch (cause) {
    if (destinationStarted) {
      await deps.deleteLocalPage(duplicatePageId).catch(() => undefined)
    }
    throw cause
  }
}
