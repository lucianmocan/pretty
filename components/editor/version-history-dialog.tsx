'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { History, LoaderCircle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageSnapshotPreview, type ExportSyntaxSnapshots } from '@/components/export/export-document'
import { comparePageVersions } from '@/lib/documents/page-version-diff'
import type { PageNumberSettings } from '@/lib/documents/manifest'
import { resolvePageNumber } from '@/lib/documents/page-numbers'
import { resolveLocalImageSrc } from '@/lib/images/use-local-image-src'
import { collectByKind } from '@/lib/layout/tree-utils'
import { resolveThemeArg } from '@/lib/presets/custom-syntax-themes'
import { tokenizeCodeInWorker } from '@/lib/shiki/client-tokenizer'
import { plainTextFromDocument } from '@/lib/tiptap/syntax-document'
import { getUndoManager, getYDoc } from '@/lib/yjs/doc-store'
import type { PageSnapshot } from '@/lib/yjs/layout-store'
import { preloadLayoutTree } from '@/lib/yjs/layout-tree-cache'
import { PAGE_VERSION_ORIGIN, readPageVersions, startPageVersionHistory, type PageVersion } from '@/lib/yjs/page-version-history'

interface VersionRow extends PageVersion {
  pageId: string
}

const versionLabels: Record<PageVersion['kind'], string> = {
  initial: 'Starting version',
  edit: 'Edited page',
  restore: 'Restored version',
  undo: 'Undo',
  redo: 'Redo',
}

const versionTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
})

async function preparePreviewImage(src: string, signal: AbortSignal) {
  const url = await resolveLocalImageSrc(src)
  if (!url || signal.aborted) return

  const image = new Image()
  const abort = () => image.removeAttribute('src')
  signal.addEventListener('abort', abort, { once: true })
  try {
    image.src = url
    await image.decode()
    if (!signal.aborted) return url
  } catch {
    // A missing or damaged image should not block the rest of the preview.
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

function PreviewLoading({ overPage = false }: { overPage?: boolean }) {
  return (
    <div className="scripture-version-preview-loading" data-over-page={overPage || undefined} role="status">
      <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
      <span className="sr-only">Loading preview</span>
    </div>
  )
}

type PreviewPage = Pick<React.ComponentProps<typeof PageSnapshotPreview>, 'highlights' | 'pageNumber'> & {
  id: string
  snapshot: PageSnapshot
}

function RevisionPage({
  page,
  frame,
  visible,
  onReady,
}: {
  page: PreviewPage
  frame: React.RefObject<HTMLDivElement | null>
  visible: boolean
  onReady: (page: PreviewPage) => void
}) {
  const { snapshot, highlights, pageNumber } = page
  const surface = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0, scale: 0 })
  const [prepared, setPrepared] = useState<{
    syntax: ExportSyntaxSnapshots
    imageUrls: Map<string, string>
    imageIds: string[]
  } | null>(null)
  const [settledImages, setSettledImages] = useState<Set<string>>(() => new Set())
  const readyToFit = prepared !== null && prepared.imageIds.every((id) => settledImages.has(id))
  const ready = readyToFit && size.scale > 0
  const onImageSettled = useCallback((id: string) => {
    setSettledImages((current) => current.has(id) ? current : new Set([...current, id]))
  }, [])

  useLayoutEffect(() => {
    const viewport = frame.current
    const content = surface.current
    if (!readyToFit || !viewport || !content) return
    let cancelled = false
    const fit = () => {
      const width = content.offsetWidth
      const height = content.offsetHeight
      if (width === 0 || height === 0) return
      const scale = Math.min(1, (viewport.clientWidth - 32) / width, (viewport.clientHeight - 32) / height)
      setSize({ width, height, scale: Math.max(0, scale) })
    }
    const observer = new ResizeObserver(fit)
    const paint = requestAnimationFrame(() => {
      // Measure the staged page after the browser has started loading its fonts.
      void content.offsetWidth
      void document.fonts.ready.then(() => {
        if (cancelled) return
        observer.observe(viewport)
        observer.observe(content)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(paint)
      observer.disconnect()
    }
  }, [frame, readyToFit])

  useEffect(() => {
    const controller = new AbortController()
    const code = collectByKind(snapshot.tree, 'code').map(async (node) => {
      const document = snapshot.content[node.id]
      if (!document) return [node.id, []] as const
      const result = await tokenizeCodeInWorker(
        plainTextFromDocument(document),
        node.language ?? 'plaintext',
        resolveThemeArg(node.theme),
        { signal: controller.signal, priority: 'visible' },
      )
      return [node.id, result.ranges] as const
    })
    const images = collectByKind(snapshot.tree, 'image')
    const imageSources = new Set(images.flatMap(({ src }) => src ? [src] : []))
    void Promise.all([
      Promise.allSettled(code),
      Promise.allSettled([...imageSources].map(async (src) => [src, await preparePreviewImage(src, controller.signal)] as const)),
    ]).then(([codeResults, imageResults]) => {
      if (!controller.signal.aborted) {
        const imageUrls = new Map<string, string>()
        for (const result of imageResults) {
          if (result.status !== 'fulfilled') continue
          const [src, url] = result.value
          if (url) imageUrls.set(src, url)
        }
        setPrepared({
          syntax: Object.fromEntries(codeResults.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])),
          imageUrls,
          imageIds: images.filter(({ src }) => src && imageUrls.has(src)).map(({ id }) => id),
        })
      }
    })
    return () => controller.abort()
  }, [snapshot])

  useLayoutEffect(() => {
    if (ready && !visible) onReady(page)
  }, [onReady, page, ready, visible])

  const surfaceStyle = {
    transform: `scale(${size.scale})`,
    '--version-image-stroke': `${Math.round(2 / (size.scale || 1))}px`,
  } satisfies CSSProperties & Record<`--${string}`, string>

  return (
    <div className="absolute inset-0 grid place-items-center" style={{ visibility: visible ? undefined : 'hidden' }} inert>
      <div className="relative" style={{ width: size.width * size.scale, height: size.height * size.scale }}>
        <div
          ref={surface}
          className="absolute top-0 left-0 w-max origin-top-left"
          style={surfaceStyle}
        >
          {prepared && (
            <PageSnapshotPreview
              snapshot={snapshot}
              highlights={highlights}
              imageUrls={prepared.imageUrls}
              onImageSettled={onImageSettled}
              syntaxSnapshots={prepared.syntax}
              pageNumber={pageNumber}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function RevisionPreview({ page }: { page: PreviewPage }) {
  const frame = useRef<HTMLDivElement>(null)
  const [displayed, setDisplayed] = useState<PreviewPage | null>(null)
  const loading = displayed?.id !== page.id
  // Keep the displayed page mounted while the requested page loads in the same frame.
  const pages = displayed && loading ? [displayed, page] : [displayed ?? page]

  return (
    <div ref={frame} className="scripture-version-preview" role="region" aria-label="Page preview" aria-busy={loading}>
      {pages.map((preview) => (
        <RevisionPage
          key={preview.id}
          page={preview}
          frame={frame}
          visible={preview.id === displayed?.id}
          onReady={setDisplayed}
        />
      ))}
      {loading && <PreviewLoading overPage={displayed !== null} />}
    </div>
  )
}

type PreviewSide = 'before' | 'after'

function VersionDetails({
  version,
  previous,
  pageName,
  pageNumber,
  side,
  onSideChange,
}: {
  version: VersionRow
  previous: VersionRow | undefined
  pageName: string
  pageNumber?: { number: number; settings: PageNumberSettings }
  side: PreviewSide
  onSideChange: (side: PreviewSide) => void
}) {
  const previewVersion = side === 'before' && previous ? previous : version
  const changes = useMemo(() => previous ? comparePageVersions(previous.snapshot, version.snapshot) : [], [version, previous])
  const highlights = useMemo(() => new Map(
    changes
      .filter(({ kind }) => side === 'before' ? kind !== 'added' : kind !== 'removed')
      .map(({ id, kind }) => [id, kind]),
  ), [changes, side])

  return (
    <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{pageName}</span>
        {previous && (
          <div className="flex items-center gap-1" role="group" aria-label="Preview version">
            <Button size="sm" variant={side === 'before' ? 'secondary' : 'ghost'} aria-pressed={side === 'before'} onClick={() => onSideChange('before')}>Before</Button>
            <Button size="sm" variant={side === 'after' ? 'secondary' : 'ghost'} aria-pressed={side === 'after'} onClick={() => onSideChange('after')}>After</Button>
          </div>
        )}
      </div>
      <RevisionPreview page={{ id: `${version.id}:${previewVersion.id}:${side}`, snapshot: previewVersion.snapshot, highlights, pageNumber }} />
      {changes.length > 0 && (
        <section aria-label="Changed layers" className="max-h-40 overflow-y-auto rounded-md border">
          {changes.map((change) => {
            const summary = (
              <>
                <span className="scripture-version-dot" data-version-change={change.kind} />
                <span className="font-medium">{change.name}</span>
                <span className="text-muted-foreground">{change.detail}</span>
              </>
            )
            return change.text ? (
              <details key={change.id} className="border-b last:border-0">
                <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs">{summary}</summary>
                <div className="grid gap-2 px-3 pb-2 sm:grid-cols-2">
                  <pre aria-label="Before text" className="max-h-24 overflow-auto whitespace-pre-wrap rounded bg-red-500/10 p-2 text-xs">{change.text.before}</pre>
                  <pre aria-label="After text" className="max-h-24 overflow-auto whitespace-pre-wrap rounded bg-emerald-500/10 p-2 text-xs">{change.text.after}</pre>
                </div>
              </details>
            ) : (
              <div key={change.id} className="flex items-center gap-2 border-b px-3 py-2 text-xs last:border-0">{summary}</div>
            )
          })}
        </section>
      )}
    </div>
  )
}

export function VersionHistoryDialog({
  pageIds,
  pageNames,
  activePageId,
  pageNumberSettings,
  onClose,
  onRestore,
}: {
  pageIds: string[]
  pageNames: Record<string, string>
  activePageId: string
  pageNumberSettings: PageNumberSettings
  onClose: () => void
  onRestore: (pageId: string, versionId: string) => void
}) {
  const [versions, setVersions] = useState<VersionRow[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [comparison, setComparison] = useState<{ versionId: string; side: PreviewSide } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const cleanups: Array<() => void> = []
    void Promise.all(pageIds.map(async (pageId) => {
      await preloadLayoutTree(pageId)
      const { doc } = getYDoc(pageId)
      if (!doc.isDestroyed) startPageVersionHistory(doc, getUndoManager(pageId)).flush()
      return { pageId, doc }
    })).then((pages) => {
      if (cancelled) return
      function refresh() {
        if (cancelled) return
        setVersions(pages.flatMap(({ pageId, doc }) => doc.isDestroyed ? [] : readPageVersions(doc).reverse()
          .map((version) => ({ ...version, pageId })))
          .sort((left, right) => right.timestamp - left.timestamp))
      }
      for (const { doc } of pages) {
        const handleUpdate = (_update: Uint8Array, origin: unknown) => {
          if (origin === PAGE_VERSION_ORIGIN) refresh()
        }
        doc.on('update', handleUpdate)
        doc.on('destroy', refresh)
        cleanups.push(() => {
          doc.off('update', handleUpdate)
          doc.off('destroy', refresh)
        })
      }
      refresh()
    }).catch(() => {
      if (!cancelled) setError('Could not open version history.')
    })
    return () => {
      cancelled = true
      cleanups.forEach((cleanup) => cleanup())
    }
  }, [pageIds])

  const selected = versions?.find(({ id }) => id === selectedId) ??
    versions?.find(({ pageId }) => pageId === activePageId) ?? versions?.[0]
  const previous = selected?.previousId ? versions?.find(({ id }) => id === selected.previousId) : undefined
  const side = previous && comparison && comparison.versionId === selected?.id ? comparison.side : 'after'
  const current = selected && versions?.find(({ pageId }) => pageId === selected.pageId)?.id === selected.id
  const resolvedPageNumber = selected && resolvePageNumber(pageIds, selected.pageId, pageNumberSettings)
  const pageName = (id: string) => pageNames[id] || `Page ${pageIds.indexOf(id) + 1}`

  function restore() {
    if (!selected) return
    try {
      onRestore(selected.pageId, selected.id)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not restore this version.')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        className="grid h-[min(49rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-5xl"
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History size={17} />Version history</DialogTitle>
          <DialogDescription>Preview a page version and restore it as a new edit.</DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 gap-3 sm:grid-cols-[15rem_minmax(0,1fr)]">
          <aside aria-label="Versions" className="min-h-0 overflow-y-auto rounded-md border bg-muted/25 p-1">
            {versions === null && !error && <p className="p-3 text-xs text-muted-foreground" role="status">Loading history…</p>}
            {versions?.length === 0 && <p className="p-3 text-xs text-muted-foreground">There are no versions yet.</p>}
            {versions?.map((version) => (
              <Button
                key={version.id}
                variant={selected?.id === version.id ? 'secondary' : 'ghost'}
                className="h-auto w-full flex-col items-start gap-1 px-2 py-2 text-left"
                aria-pressed={selected?.id === version.id}
                onClick={() => {
                  if (version.id !== selected?.id) setComparison(null)
                  setSelectedId(version.id)
                }}
              >
                <span className="w-full truncate text-xs">{pageName(version.pageId)}</span>
                <span className="w-full truncate text-[0.6875rem] font-normal text-muted-foreground">
                  {versionLabels[version.kind]} · <time dateTime={new Date(version.timestamp).toISOString()}>{versionTime.format(version.timestamp)}</time>
                </span>
              </Button>
            ))}
          </aside>
          {selected ? (
            <VersionDetails
              version={selected}
              previous={previous}
              pageName={pageName(selected.pageId)}
              pageNumber={resolvedPageNumber ? { number: resolvedPageNumber.number, settings: pageNumberSettings } : undefined}
              side={side}
              onSideChange={(nextSide) => setComparison({ versionId: selected.id, side: nextSide })}
            />
          ) : versions === null && !error ? (
            <div className="scripture-version-preview" role="region" aria-label="Page preview" aria-busy="true">
              <PreviewLoading />
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : (
            <span className="text-xs text-muted-foreground">{current ? 'Current version' : selected ? pageName(selected.pageId) : ''}</span>
          )}
          <Button size="sm" disabled={!selected || current} onClick={restore}>
            <RotateCcw size={14} /> Restore version
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
