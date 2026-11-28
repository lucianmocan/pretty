'use client'

import { fetchUpdates } from 'y-indexeddb'
import { getPageIds, listDocuments, deleteDocumentMeta, removePage } from '@/lib/documents/manifest'
import { deleteUploadedImage } from '@/lib/images/client'
import { deleteYDoc, getYDoc } from '@/lib/yjs/doc-store'
import { clipboardImageSources, pageImageSources } from '@/lib/yjs/layout-store'
import { clearDocumentPreview, clearPagePreview } from '@/lib/documents/preview'
import { clearLayoutTreeCache } from '@/lib/use-layout-tree'
import {
  deletePageResources,
  type PageDeletionDependencies,
} from '@/lib/documents/delete-resources'

export { deletePageResources } from '@/lib/documents/delete-resources'

async function loadImageSources(pageId: string): Promise<Set<string>> {
  const { doc, synced, persistence } = getYDoc(pageId)
  await synced
  // A cached page may predate updates another tab has already persisted.
  await fetchUpdates(persistence)
  return pageImageSources(doc)
}

function browserDeletionDependencies(deletingPageIds: string[]): PageDeletionDependencies {
  let survivingSources: Promise<Set<string>> | undefined
  return {
    loadImageSources,
    async loadProtectedImageSources() {
      survivingSources ??= (async () => {
        const sources = new Set<string>()
        const pages = listDocuments().flatMap(({ id, pageIds }) => pageIds?.length ? pageIds : [id])
        const deleting = new Set(deletingPageIds)
        for (const pageId of new Set(pages)) {
          if (deleting.has(pageId)) continue
          for (const src of await loadImageSources(pageId)) sources.add(src)
        }
        return sources
      })()
      return survivingSources
    },
    isImagePinned: (src) => clipboardImageSources().has(src),
    deleteImage: deleteUploadedImage,
    deleteLocalPage: deleteYDoc,
  }
}

export async function deletePage(docId: string, pageId: string): Promise<void> {
  const pageIds = getPageIds(docId)
  if (pageIds.length <= 1) throw new Error('A document must keep at least one page.')
  if (!pageIds.includes(pageId)) throw new Error('Page not found.')
  await deletePageResources(pageId, browserDeletionDependencies([pageId]))
  clearLayoutTreeCache(pageId)
  await clearPagePreview(pageId)
  removePage(docId, pageId)
}

export async function deleteDocument(docId: string): Promise<void> {
  const pageIds = getPageIds(docId)
  const dependencies = browserDeletionDependencies(pageIds)
  for (const pageId of pageIds) {
    await deletePageResources(pageId, dependencies)
    clearLayoutTreeCache(pageId)
  }
  await clearDocumentPreview(docId, pageIds)
  deleteDocumentMeta(docId)
}
