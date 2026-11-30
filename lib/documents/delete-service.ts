'use client'

import { fetchUpdates } from 'y-indexeddb'
import { listDocuments, deleteDocumentMeta, removePage } from '@/lib/documents/manifest'
import { deleteUploadedImage } from '@/lib/images/client'
import { withImageStorageLock } from '@/lib/images/image-storage-lock'
import { deleteYDoc, getYDoc } from '@/lib/yjs/doc-store'
import { pageImageSources } from '@/lib/yjs/layout-store'
import { clearLegacyDocumentPreview, clearPagePreview } from '@/lib/documents/preview'
import { clearLayoutTreeCache } from '@/lib/yjs/layout-tree-cache'
import { processPendingPageDeletions } from '@/lib/documents/pending-page-deletions'
import {
  deletePageResources,
  type PageDeletionDependencies,
} from '@/lib/documents/delete-resources'

export { deletePageResources } from '@/lib/documents/delete-resources'

async function loadImageSources(pageId: string): Promise<Set<string>> {
  const { doc, synced, persistence } = getYDoc(pageId)
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      synced,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Timed out reading a page for cleanup.')), 10_000)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
  // A cached page may predate updates another tab has already persisted.
  await fetchUpdates(persistence)
  return pageImageSources(doc)
}

const browserDeletionDependencies: PageDeletionDependencies = {
  loadImageSources,
  async loadProtectedImageSources() {
    const sources = new Set<string>()
    const pages = listDocuments().flatMap(({ pageIds }) => pageIds)
    for (const pageId of new Set(pages)) {
      for (const src of await loadImageSources(pageId)) sources.add(src)
    }
    return sources
  },
  deleteImage: deleteUploadedImage,
  deleteLocalPage: deleteYDoc,
}

async function cleanupPage(pageId: string): Promise<void> {
  clearLayoutTreeCache(pageId)
  await deletePageResources(pageId, browserDeletionDependencies)
  // The thumbnail cache can finish clearing after the image-storage lock is released.
  void clearPagePreview(pageId)
}

export function retryPendingPageDeletions(): void {
  void withImageStorageLock(() => processPendingPageDeletions(cleanupPage)).catch((error) => {
    console.warn('Page cleanup will retry when the workspace reopens.', error)
  })
}

export async function deletePage(docId: string, pageId: string): Promise<void> {
  await removePage(docId, pageId)
  retryPendingPageDeletions()
}

export async function deleteDocument(docId: string): Promise<void> {
  await deleteDocumentMeta(docId)
  clearLegacyDocumentPreview(docId)
  retryPendingPageDeletions()
}
