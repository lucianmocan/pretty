'use client'

import { fetchUpdates } from 'y-indexeddb'
import { listDocuments, deleteDocumentMeta, removePage } from '@/lib/documents/manifest'
import { deleteUploadedImage } from '@/lib/images/client'
import { deleteYDoc, getYDoc } from '@/lib/yjs/doc-store'
import { clipboardImageSources, pageImageSources } from '@/lib/yjs/layout-store'
import { clearLegacyDocumentPreview, clearPagePreview } from '@/lib/documents/preview'
import { clearLayoutTreeCache } from '@/lib/use-layout-tree'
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
    const pages = listDocuments().flatMap(({ id, pageIds }) => pageIds?.length ? pageIds : [id])
    for (const pageId of new Set(pages)) {
      for (const src of await loadImageSources(pageId)) sources.add(src)
    }
    return sources
  },
  isImagePinned: (src) => clipboardImageSources().has(src),
  deleteImage: deleteUploadedImage,
  deleteLocalPage: deleteYDoc,
}

async function cleanupPage(pageId: string): Promise<void> {
  clearLayoutTreeCache(pageId)
  await deletePageResources(pageId, browserDeletionDependencies)
  await clearPagePreview(pageId)
}

let cleanupTail = Promise.resolve()

export function retryPendingPageDeletions(): void {
  cleanupTail = cleanupTail.then(async () => {
    const run = () => processPendingPageDeletions(cleanupPage)
    if (navigator.locks) await navigator.locks.request('scripture:page-cleanup', run)
    else await run()
  }).catch((error) => {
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
