const MIB = 1024 * 1024

export const MAX_PDF_PAGES = 300
export const MAX_PDF_SVG_BYTES = 8 * MIB
export const MAX_PDF_INSERT_BYTES = 64 * MIB

export function validatePdfBatch(files: ReadonlyArray<{ size: number }>): void {
  if (files.length > 8) throw new Error('Choose at most 8 PDFs at a time.')
  if (files.some(({ size }) => size > 32 * MIB)) throw new Error('Each PDF must be 32 MiB or smaller.')
  if (files.reduce((total, { size }) => total + size, 0) > 96 * MIB) {
    throw new Error('Choose PDFs totaling 96 MiB or less.')
  }
}

export function validatePdfPageCount(count: number): void {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PDF_PAGES) {
    throw new Error(`Each PDF must contain between 1 and ${MAX_PDF_PAGES} pages.`)
  }
}

export function pdfThumbnailScale([left, bottom, right, top]: readonly number[]): number {
  const width = right - left
  const height = top - bottom
  if (
    ![left, bottom, right, top].every((value) => Number.isFinite(value) && Math.abs(value) <= 14_400) ||
    width <= 0 || height <= 0 || Math.max(width, height) > 14_400
  ) {
    throw new Error('This PDF page has unsupported dimensions.')
  }
  return 320 / Math.max(width, height)
}
