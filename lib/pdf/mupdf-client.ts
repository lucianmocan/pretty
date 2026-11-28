import { MAX_PDF_SVG_BYTES, pdfThumbnailScale, validatePdfBatch } from './import-limits.ts'

/** Browser-side wrapper around the `mupdf` WASM package -- rendering PDF
 * pages happens entirely in the browser, no server round-trip. Loaded via
 * dynamic import (never at module scope) so the WASM binary is only fetched
 * once a user actually picks a PDF, not on every page load. */

// Keep the package boundary local to this file so everything downstream
// only sees the small PdfDocument wrapper used by the picker.
type MupdfModule = typeof import('mupdf')

let mupdfPromise: Promise<MupdfModule> | null = null

function loadMupdf(): Promise<MupdfModule> {
  if (!mupdfPromise) mupdfPromise = import('mupdf')
  return mupdfPromise
}

/** Wraps one opened PDF document -- call destroy() once done (closing the
 * picker dialog) to free the underlying WASM memory. */
export class PdfDocument {
  private readonly mupdf: MupdfModule
  private readonly doc: InstanceType<MupdfModule['Document']>

  private constructor(
    mupdf: MupdfModule,
    doc: InstanceType<MupdfModule['Document']>
  ) {
    this.mupdf = mupdf
    this.doc = doc
  }

  static async open(file: File): Promise<PdfDocument> {
    validatePdfBatch([file])
    const mupdf = await loadMupdf()
    const bytes = new Uint8Array(await file.arrayBuffer())
    const doc = mupdf.Document.openDocument(bytes, 'application/pdf')
    return new PdfDocument(mupdf, doc)
  }

  get pageCount(): number {
    return this.doc.countPages()
  }

  /** Renders a bounded raster preview for the picker grid. */
  renderThumbnail(pageIndex: number): Blob {
    const page = this.doc.loadPage(pageIndex)
    let pixmap: ReturnType<typeof page.toPixmap> | null = null
    try {
      const scale = pdfThumbnailScale(page.getBounds())
      pixmap = page.toPixmap(this.mupdf.Matrix.scale(scale, scale), this.mupdf.ColorSpace.DeviceRGB)
      // Re-copy into a plain ArrayBuffer-backed Uint8Array -- mupdf's own
      // return type is backed by ArrayBufferLike (which admits
      // SharedArrayBuffer), not assignable to Blob's BlobPart as-is.
      const png = new Uint8Array(pixmap.asPNG() as Uint8Array)
      return new Blob([png], { type: 'image/png' })
    } finally {
      pixmap?.destroy()
      page.destroy()
    }
  }

  /** True vector conversion of one page -- what actually gets uploaded and
   * inserted as an image block, preserving the page as real vector SVG
   * rather than a rasterized picture. */
  renderPageSvg(pageIndex: number): Blob {
    const page = this.doc.loadPage(pageIndex)
    let buffer: InstanceType<MupdfModule['Buffer']> | null = null
    let writer: InstanceType<MupdfModule['DocumentWriter']> | null = null
    let device: ReturnType<InstanceType<MupdfModule['DocumentWriter']>['beginPage']> | null = null
    try {
      const bounds = page.getBounds()
      pdfThumbnailScale(bounds)
      buffer = new this.mupdf.Buffer()
      writer = new this.mupdf.DocumentWriter(buffer, 'svg', '')
      device = writer.beginPage(bounds)
      page.run(device, this.mupdf.Matrix.identity)
      device.close()
      writer.endPage()
      writer.close()
      if (buffer.getLength() > MAX_PDF_SVG_BYTES) throw new Error('This PDF page is too complex to insert.')
      return new Blob([new Uint8Array(buffer.asUint8Array())], { type: 'image/svg+xml' })
    } finally {
      device?.destroy()
      writer?.destroy()
      buffer?.destroy()
      page.destroy()
    }
  }

  destroy() {
    this.doc.destroy?.()
  }
}
