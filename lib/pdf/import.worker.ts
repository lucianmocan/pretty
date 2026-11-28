import { validatePdfPageCount } from './import-limits.ts'
import type { PdfImportOperation, PdfImportResponse } from './import-worker-client'
import { PdfDocument } from './mupdf-client.ts'

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<PdfImportOperation>) => void) | null
  postMessage: (response: PdfImportResponse) => void
}
const documents = new Map<number, { document: PdfDocument; pageCount: number }>()

scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'open') {
      const document = await PdfDocument.open(data.file)
      let pageCount: number
      try {
        pageCount = document.pageCount
        validatePdfPageCount(pageCount)
      } catch (error) {
        document.destroy()
        throw error
      }
      documents.set(data.fileId, { document, pageCount })
      scope.postMessage({ value: pageCount })
      return
    }
    const entry = documents.get(data.fileId)
    if (!entry || !Number.isInteger(data.pageIndex) || data.pageIndex < 0 || data.pageIndex >= entry.pageCount) {
      throw new Error('This PDF page is unavailable.')
    }
    const value = data.type === 'thumbnail'
      ? entry.document.renderThumbnail(data.pageIndex)
      : entry.document.renderPageSvg(data.pageIndex)
    scope.postMessage({ value })
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : 'Could not read this PDF.' })
  }
}
