'use client'

import { useEffect } from 'react'
import type { DocumentMeta } from '@/lib/documents/manifest'
import { PagePreviewSurface } from '@/components/export/page-preview-surface'
import { clearLegacyDocumentPreview } from '@/lib/documents/preview'
import { normalizePageNumberSettings } from '@/lib/documents/manifest'
import { resolvePageNumber } from '@/lib/documents/page-numbers'

export function DocumentPreview({ documentMeta }: { documentMeta: DocumentMeta }) {
  const { pageIds } = documentMeta
  const [pageId] = pageIds
  const pageNumberSettings = normalizePageNumberSettings(documentMeta.pageNumberSettings)
  const pageNumber = resolvePageNumber(pageIds, pageId, pageNumberSettings)

  useEffect(() => {
    clearLegacyDocumentPreview(documentMeta.id)
  }, [documentMeta.id])

  return (
    <PagePreviewSurface
      key={`${pageId}:${documentMeta.updatedAt}`}
      pageId={pageId}
      fit="cover"
      priority="foreground"
      pageNumber={pageNumber?.number}
      pageNumberSettings={pageNumberSettings}
    />
  )
}
