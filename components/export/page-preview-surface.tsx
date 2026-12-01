'use client'

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { BrowserExportPage } from '@/components/export/browser-export-surfaces'
import { CachedPreviewImage } from '@/components/export/cached-preview-image'
import {
  acquirePreviewSlot,
  pagePreviewVariant,
  readPagePreview,
  savePagePreview,
  waitForPagePreviewSurface,
  type PagePreviewSnapshot,
} from '@/lib/documents/preview'
import type { PageNumberSettings } from '@/lib/documents/manifest'

interface PagePreviewSurfaceProps {
  pageId: string
  revision?: number
  pageNumber?: number
  pageNumberSettings?: PageNumberSettings
  priority?: 'foreground' | 'background'
  fit?: 'contain' | 'cover'
}

/**
 * A vector-like preview: this is the real export DOM, fitted into a small
 * viewport with a CSS transform. Nothing is rasterized, so text, icons,
 * borders, and CSS shapes stay sharp at every browser/device scale.
 *
 * Previews lazy-mount the first time they approach the viewport, then remain
 * mounted. This keeps scrolling and reordering from rebuilding an already
 * prepared document tree. Initial preparation is globally limited by
 * acquirePreviewSlot(), preventing a large page list from tokenizing and
 * laying out every page simultaneously. Once ready, the rendered DOM is
 * captured as a PNG in IndexedDB so a later session can paint a snapshot
 * immediately while the authoritative Yjs-backed version revalidates it.
 */
export const PagePreviewSurface = memo(function PagePreviewSurface({
  pageId,
  revision = 0,
  pageNumber,
  pageNumberSettings,
  priority = 'background',
  fit = 'contain',
}: PagePreviewSurfaceProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const documentRef = useRef<HTMLDivElement>(null)
  const releaseRef = useRef<(() => void) | null>(null)
  const requestRef = useRef(0)
  const cacheRequestRef = useRef(0)
  const [shouldMount, setShouldMount] = useState(
    () => typeof IntersectionObserver === 'undefined'
  )
  const [mountedState, setMountedState] = useState<{
    key: string
    priority: 'foreground' | 'background'
  } | null>(null)
  const [readyKey, setReadyKey] = useState<string | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const [scale, setScale] = useState(1)
  const variant = pagePreviewVariant(pageNumber, pageNumberSettings)
  const previewKey = `${pageId}\u0000${variant}`
  const [cachedState, setCachedState] = useState<{
    key: string
    snapshot: PagePreviewSnapshot
  } | null>(null)
  const cachedSnapshot = cachedState?.key === previewKey ? cachedState.snapshot : null
  const mounted = shouldMount && mountedState?.key === previewKey
  // Prioritize a page while it queues, then keep the acquired renderer mounted.
  const slotPriority = mounted ? mountedState.priority : priority
  const ready = mounted && readyKey === previewKey
  const failed = failedKey === previewKey
  const resolvedPageNumber = useMemo(
    () => pageNumber != null && pageNumberSettings
      ? { number: pageNumber, settings: pageNumberSettings }
      : undefined,
    [pageNumber, pageNumberSettings]
  )

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || typeof IntersectionObserver === 'undefined') return
    const scrollingRoot = viewport.closest('.scripture-pages-scroll')
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setShouldMount(true)
        observer.disconnect()
      },
      {
        root: scrollingRoot,
        rootMargin: scrollingRoot ? '120px 0px' : '200px 0px',
      }
    )
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!shouldMount) return
    const request = cacheRequestRef.current + 1
    cacheRequestRef.current = request
    void readPagePreview(pageId, variant).then((snapshot) => {
      if (cacheRequestRef.current !== request || !snapshot) return
      setCachedState({ key: previewKey, snapshot })
    })
    return () => {
      if (cacheRequestRef.current === request) cacheRequestRef.current += 1
    }
  }, [pageId, previewKey, shouldMount, variant])

  useEffect(() => {
    if (!shouldMount) return

    const request = requestRef.current + 1
    requestRef.current = request
    const controller = new AbortController()
    void acquirePreviewSlot(pageId, controller.signal, slotPriority)
      .then((release) => {
        if (controller.signal.aborted || requestRef.current !== request) {
          release()
          return
        }
        releaseRef.current = release
        setFailedKey((current) => current === previewKey ? null : current)
        setMountedState({ key: previewKey, priority: slotPriority })
      })
      .catch((error) => {
        if (!controller.signal.aborted && !(error instanceof Error && error.name === 'AbortError')) {
          setFailedKey(previewKey)
        }
      })

    return () => {
      controller.abort()
      releaseRef.current?.()
      releaseRef.current = null
      setMountedState((current) => current?.key === previewKey ? null : current)
    }
  }, [pageId, previewKey, shouldMount, slotPriority])

  useEffect(() => {
    if (!mounted) return
    const controller = new AbortController()
    let geometryObserver: ResizeObserver | null = null
    let readinessObserver: MutationObserver | null = null
    let measurementVersion = 0
    if (documentRef.current) documentRef.current.inert = true

    void waitForPagePreviewSurface(documentRef, pageId, controller.signal)
      .then((surface) => {
        if (controller.signal.aborted) return
        const documentHost = documentRef.current
        if (!documentHost) throw new Error('The preview page did not render.')

        // The exported copy can contain controls used to visualize collapsed
        // ranges. It is purely decorative here and must never enter the tab
        // order or respond to pointer input.
        documentHost.inert = true

        const measureCurrentPage = () => {
          const version = measurementVersion + 1
          measurementVersion = version
          if (surface.dataset.exportReady !== 'true') {
            geometryObserver?.disconnect()
            geometryObserver = null
            setReadyKey((current) => current === previewKey ? null : current)
            return
          }

          void document.fonts.ready.then(() => {
            requestAnimationFrame(() => {
              if (controller.signal.aborted || version !== measurementVersion) return
              const viewport = viewportRef.current
              const page = surface.querySelector<HTMLElement>('.scripture-card')
              if (!viewport || !page) return
              const pageWidth = page.offsetWidth
              const pageHeight = page.offsetHeight
              if (pageWidth <= 0 || pageHeight <= 0) return
              const updateScale = () => {
                if (!page.offsetWidth || !page.offsetHeight || !viewport.clientWidth || !viewport.clientHeight) return
                const widthScale = viewport.clientWidth / page.offsetWidth
                const heightScale = viewport.clientHeight / page.offsetHeight
                setScale(fit === 'cover' ? Math.max(widthScale, heightScale) : Math.min(widthScale, heightScale))
              }
              geometryObserver?.disconnect()
              geometryObserver = new ResizeObserver(updateScale)
              geometryObserver.observe(viewport)
              geometryObserver.observe(page)
              updateScale()
              const canvasRoot = surface.querySelector<HTMLElement>('#canvas-root')
              if (canvasRoot && canvasRoot.offsetWidth > 0 && canvasRoot.offsetHeight > 0) {
                void cachePreview(canvasRoot, version, pageWidth, pageHeight)
              }
              setReadyKey(previewKey)
            })
          })
        }

        async function cachePreview(canvas: HTMLElement, version: number, pageWidth: number, pageHeight: number) {
          try {
            const release = await acquirePreviewSlot(`png:${pageId}`, controller.signal)
            try {
              const { domToBlob } = await import('modern-screenshot')
              if (controller.signal.aborted || version !== measurementVersion) return
              const width = canvas.offsetWidth
              const height = canvas.offsetHeight
              const image = await domToBlob(canvas, {
                type: 'image/png',
                width,
                height,
                scale: Math.min(2, 1600 / Math.max(width, height)),
                timeout: 5000,
                font: { preferredFormat: 'woff2' },
              })
              if (controller.signal.aborted || version !== measurementVersion) return
              const snapshot = { pageId, variant, image, pageWidth, pageHeight }
              if (!await savePagePreview(snapshot)) return
              if (controller.signal.aborted || version !== measurementVersion) return
              cacheRequestRef.current += 1
              setCachedState({ key: previewKey, snapshot })
            } finally {
              release()
            }
          } catch {
            // The live preview remains available if the PNG cannot be captured.
          }
        }

        readinessObserver = new MutationObserver(measureCurrentPage)
        readinessObserver.observe(surface, {
          attributes: true,
          attributeFilter: ['data-export-ready'],
        })
        measureCurrentPage()
      })
      .catch((error) => {
        if (!controller.signal.aborted && !(error instanceof Error && error.name === 'AbortError')) {
          setFailedKey(previewKey)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          releaseRef.current?.()
          releaseRef.current = null
        }
      })

    return () => {
      controller.abort()
      measurementVersion += 1
      readinessObserver?.disconnect()
      geometryObserver?.disconnect()
    }
  }, [fit, mounted, pageId, previewKey, variant])

  const hasVisiblePreview = ready || cachedSnapshot != null

  return (
    <div ref={viewportRef} className="scripture-page-preview-surface" data-fit={fit} aria-hidden="true">
      {!hasVisiblePreview && (
        <div className={failed
          ? 'scripture-page-preview-placeholder is-error'
          : 'scripture-page-preview-placeholder'}
        >
          {failed ? 'Preview unavailable' : null}
        </div>
      )}
      {cachedSnapshot && !ready && (
        <CachedPreviewImage snapshot={cachedSnapshot} className="scripture-page-preview-image" />
      )}
      {mounted && (
        <div
          ref={documentRef}
          className={ready
            ? 'scripture-page-preview-document is-ready'
            : 'scripture-page-preview-document'}
          style={{ '--scripture-preview-scale': scale } as CSSProperties}
        >
          <BrowserExportPage
            pageId={pageId}
            margin={0}
            priority={priority === 'foreground' ? 'focused' : 'background'}
            allowSyntaxFallback
            revision={revision}
            pageNumber={resolvedPageNumber}
          />
        </div>
      )}
    </div>
  )
})
