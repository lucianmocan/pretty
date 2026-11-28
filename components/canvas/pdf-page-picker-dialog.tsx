'use client'

import { useEffect, useRef, useState } from 'react'
import { FileText, Check, AlertCircle } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { PdfImportWorker } from '@/lib/pdf/import-worker-client'
import { MAX_PDF_INSERT_BYTES, validatePdfBatch } from '@/lib/pdf/import-limits'
import { deleteUploadedImage, uploadImageFile, baseFileName } from '@/lib/images/client'

export interface PdfPickerRequest {
  files: File[]
  pageId: string
  // A picker opened from an existing empty image block reuses that block for
  // the very first inserted page. A canvas-level PDF drop has no node yet;
  // the caller only creates one after the user confirms the selection.
  frameId: string
  nodeId: string | null
}

interface PdfPagePickerDialogProps {
  request: PdfPickerRequest
  onCancel: () => void
  onInsertPages: (args: {
    pageId: string
    frameId: string
    nodeId: string | null
    // One entry per inserted page, in insertion order -- `alt` carries the
    // source PDF's own filename through to the block (numbered when that
    // PDF contributes more than one page) instead of a generic label.
    pages: Array<{ url: string; alt: string }>
  }) => void
}

interface PdfEntry {
  pageCount: number
  selected: Set<number>
  loading: boolean
  error: string | null
}

function emptyEntry(): PdfEntry {
  return { pageCount: 0, selected: new Set(), loading: true, error: null }
}

export function PdfPagePickerDialog({ request, onCancel, onInsertPages }: PdfPagePickerDialogProps) {
  const [entries, setEntries] = useState<PdfEntry[]>(() => request.files.map(emptyEntry))
  const [worker, setWorker] = useState<PdfImportWorker | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      // Defer initialization until the effect has installed its cleanup.
      await Promise.resolve()
      if (controller.signal.aborted) return
      setEntries(request.files.map(emptyEntry))
      setActiveIndex(0)
      setInsertError(null)
      setLoadError(null)
      try {
        validatePdfBatch(request.files)
        const session = new PdfImportWorker(controller.signal)
        setWorker(session)
        for (const [index, file] of request.files.entries()) {
          let entry: PdfEntry
          try {
            const pageCount = await session.open(index, file)
            entry = { pageCount, selected: new Set([0]), loading: false, error: null }
          } catch (error) {
            entry = {
              ...emptyEntry(),
              loading: false,
              error: error instanceof Error ? error.message : 'Could not read this PDF.',
            }
          }
          if (controller.signal.aborted) return
          setEntries((previous) => previous.map((item, fileIndex) => fileIndex === index ? entry : item))
        }
      } catch (error) {
        setLoadError(error instanceof Error ? error.message : 'Could not start the PDF renderer.')
      }
    })()

    return () => controller.abort()
  }, [request])

  function toggle(index: number) {
    setEntries((previous) => previous.map((entry, fileIndex) => {
      if (fileIndex !== activeIndex) return entry
      const selected = new Set(entry.selected)
      if (selected.has(index)) selected.delete(index)
      else selected.add(index)
      return { ...entry, selected }
    }))
  }

  const totalSelected = entries.reduce((sum, entry) => sum + entry.selected.size, 0)
  const anyLoading = entries.some((entry) => entry.loading)
  const active = entries[activeIndex]
  const allActiveSelected = active?.pageCount === active?.selected.size

  function toggleAll() {
    setEntries((previous) => previous.map((entry, fileIndex) => fileIndex === activeIndex
      ? {
          ...entry,
          selected: entry.selected.size === entry.pageCount
            ? new Set()
            : new Set(Array.from({ length: entry.pageCount }, (_, index) => index)),
        }
      : entry
    ))
  }

  async function handleInsert() {
    if (!worker || totalSelected === 0 || inserting) return
    setInserting(true)
    setInsertError(null)
    const pages: Array<{ url: string; alt: string }> = []
    let totalBytes = 0
    try {
      for (const [fileIndex, entry] of entries.entries()) {
        const baseName = baseFileName(request.files[fileIndex].name)
        const selectedPages = Array.from(entry.selected).sort((a, b) => a - b)
        for (const [index, pageIndex] of selectedPages.entries()) {
          const blob = await worker.render('svg', fileIndex, pageIndex)
          worker.signal.throwIfAborted()
          totalBytes += blob.size
          if (totalBytes > MAX_PDF_INSERT_BYTES) throw new Error('The selected pages are too large to insert together.')
          const url = await uploadImageFile(blob, `pdf-page-${pageIndex + 1}.svg`)
          const alt = selectedPages.length > 1 ? `${baseName} (${index + 1})` : baseName
          pages.push({ url, alt })
        }
      }
      worker.signal.throwIfAborted()
      onInsertPages({ pageId: request.pageId, frameId: request.frameId, nodeId: request.nodeId, pages })
    } catch (error) {
      await Promise.allSettled(pages.map(({ url }) => deleteUploadedImage(url)))
      if (!worker.signal.aborted) setInsertError(error instanceof Error ? error.message : 'Could not insert the selected pages.')
    } finally {
      if (!worker.signal.aborted) setInserting(false)
    }
  }

  const multi = request.files.length > 1
  const insertLabel = inserting
    ? 'Inserting…'
    : multi
      ? `Insert ${totalSelected} page${totalSelected === 1 ? '' : 's'} from ${request.files.length} PDFs`
      : `Insert ${totalSelected > 1 ? `${totalSelected} pages` : 'page'}`

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        className={classNames(
          // Fixed, viewport-scaled height (same pattern as SettingsDialog)
          // instead of sizing to content -- otherwise the dialog visibly
          // grows/shrinks as you switch to a PDF with more or fewer pages,
          // or as thumbnails stream in while still loading.
          'flex h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:h-[36rem] sm:max-h-[calc(100dvh-2rem)]',
          multi ? 'sm:max-w-3xl' : 'sm:max-w-2xl'
        )}
      >
        <DialogHeader>
          <DialogTitle>Insert from PDF</DialogTitle>
          <DialogDescription>
            {multi
              ? 'Choose one or more pages from each PDF to insert as vector image blocks. The first page of each is selected by default.'
              : 'Choose one or more pages to insert as vector image blocks. The first page is selected by default.'}
          </DialogDescription>
        </DialogHeader>

        <div className={multi ? 'grid min-h-0 flex-1 gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]' : 'flex min-h-0 flex-1 flex-col'}>
          {multi && (
            <nav
              className="flex gap-1 overflow-x-auto pb-3 sm:flex-col sm:overflow-x-visible sm:border-r sm:border-b-0 sm:pr-3 sm:pb-0"
              aria-label="PDFs to insert from"
            >
              {request.files.map((file, index) => {
                const entry = entries[index]
                return (
                  <Button
                    key={index}
                    type="button"
                    variant={index === activeIndex ? 'secondary' : 'ghost'}
                    size="sm"
                    className="shrink-0 justify-start gap-1.5"
                    aria-pressed={index === activeIndex}
                    onClick={() => setActiveIndex(index)}
                    title={file.name}
                  >
                    {entry?.error ? (
                      <AlertCircle size={13} className="shrink-0 text-destructive" />
                    ) : entry?.selected.size ? (
                      <span className="scripture-pdf-picker-tab-count">{entry.selected.size}</span>
                    ) : null}
                    <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-left">
                      {file.name}
                    </span>
                  </Button>
                )
              })}
            </nav>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
            {loadError && <p className="scripture-error-text">{loadError}</p>}
            {!loadError && active?.loading && <p className="scripture-inspector-hint">Reading PDF…</p>}
            {active?.error && <p className="scripture-error-text">{active.error}</p>}
            {insertError && <p className="scripture-error-text">{insertError}</p>}

            {worker && active && active.pageCount > 0 && (
              <>
                <div className="flex items-center justify-between pb-2">
                  <span className="scripture-inspector-hint m-0">
                    {active.pageCount} page{active.pageCount === 1 ? '' : 's'}
                  </span>
                  <Button type="button" variant="ghost" size="sm" onClick={toggleAll}>
                    {allActiveSelected ? 'Deselect all' : 'Select all'}
                  </Button>
                </div>
                <div className="scripture-pdf-picker-grid">
                {Array.from({ length: active.pageCount }, (_, index) => (
                  <button
                    key={index}
                    type="button"
                    className={classNames('scripture-pdf-picker-page', active.selected.has(index) && 'is-selected')}
                    aria-label={`Page ${index + 1}`}
                    aria-pressed={active.selected.has(index)}
                    onClick={() => toggle(index)}
                  >
                    <PdfThumbnail worker={worker} fileId={activeIndex} pageIndex={index} />
                    <span className="scripture-pdf-picker-page-number">{index + 1}</span>
                    {active.selected.has(index) && (
                      <span className="scripture-pdf-picker-page-check">
                        <Check size={14} />
                      </span>
                    )}
                  </button>
                ))}
                </div>
              </>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={handleInsert} disabled={Boolean(loadError) || totalSelected === 0 || inserting || anyLoading}>
            <FileText />
            {insertLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PdfThumbnail({ worker, fileId, pageIndex }: { worker: PdfImportWorker; fileId: number; pageIndex: number }) {
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = imageRef.current
    if (!image) return
    let visible: AbortController | null = null
    let url: string | null = null

    function hide() {
      visible?.abort()
      visible = null
      if (!url) return
      image?.removeAttribute('src')
      URL.revokeObjectURL(url)
      url = null
    }

    function show() {
      if (!image || visible) return
      const controller = new AbortController()
      visible = controller
      void worker.render('thumbnail', fileId, pageIndex, controller.signal).then((blob) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        image.src = url
      }).catch(() => {
        // The page remains selectable even if its thumbnail is unavailable.
      })
    }

    if (typeof IntersectionObserver === 'undefined') {
      show()
      return hide
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) show()
      else hide()
    })
    observer.observe(image)
    return () => {
      observer.disconnect()
      hide()
    }
  }, [fileId, pageIndex, worker])

  return (
    // eslint-disable-next-line @next/next/no-img-element -- local PDF thumbnail
    <img ref={imageRef} alt="" draggable={false} />
  )
}

function classNames(...parts: Array<string | false | undefined>) {
  return parts.filter(Boolean).join(' ')
}
