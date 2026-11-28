import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { pdfThumbnailScale, validatePdfBatch, validatePdfPageCount } from '../lib/pdf/import-limits.ts'
import { PdfDocument } from '../lib/pdf/mupdf-client.ts'

const MIB = 1024 * 1024

test('PDF import bounds file count, individual size, and aggregate size', () => {
  assert.doesNotThrow(() => validatePdfBatch(Array.from({ length: 3 }, () => ({ size: 32 * MIB }))))
  assert.throws(() => validatePdfBatch([{ size: 32 * MIB + 1 }]), /32 MiB/)
  assert.throws(() => validatePdfBatch(Array.from({ length: 4 }, () => ({ size: 25 * MIB }))), /96 MiB/)
  assert.throws(() => validatePdfBatch(Array.from({ length: 9 }, () => ({ size: 1 }))), /8 PDFs/)
})

test('page-count and raster limits handle tall pages and invalid dimensions', () => {
  assert.doesNotThrow(() => validatePdfPageCount(300))
  assert.throws(() => validatePdfPageCount(0), /between 1 and 300/)
  assert.throws(() => validatePdfPageCount(301), /between 1 and 300/)
  assert.equal(pdfThumbnailScale([0, 0, 100, 800]), 0.4)
  assert.throws(() => pdfThumbnailScale([0, 0, 0, 800]), /unsupported dimensions/)
  assert.throws(() => pdfThumbnailScale([0, 0, 100, Infinity]), /unsupported dimensions/)
})

test('MuPDF renders a bounded thumbnail and a vector image for a valid page', async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage([100, 800]).drawText('Preview')
  const document = await PdfDocument.open(new File([new Uint8Array(await pdf.save())], 'preview.pdf'))

  try {
    assert.equal(document.pageCount, 1)
    const thumbnail = document.renderThumbnail(0)
    const png = new DataView(await thumbnail.arrayBuffer())
    assert.equal(thumbnail.type, 'image/png')
    assert.equal(png.getUint32(16), 40)
    assert.equal(png.getUint32(20), 320)
    const vector = document.renderPageSvg(0)
    assert.equal(vector.type, 'image/svg+xml')
    assert.match(await vector.text(), /<svg\b/)
  } finally {
    document.destroy()
  }
})
