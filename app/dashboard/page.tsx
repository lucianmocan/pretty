'use client'

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  FileCode,
  HardDrive,
  Ellipsis,
  Pin,
  PinOff,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  type DocumentMeta,
  DOCUMENT_MANIFEST_KEY,
  listDocuments,
  createDocument,
  renameDocument,
  togglePin,
} from '@/lib/documents/manifest'
import { extractDocumentText } from '@/lib/documents/search-index'
import { getYDoc } from '@/lib/yjs/doc-store'
import { seedRootFrame } from '@/lib/yjs/layout-store'
import { deleteDocument, retryPendingPageDeletions } from '@/lib/documents/delete-service'
import { TEMPLATES, type Template } from '@/lib/templates'
import { DocumentPreview } from '@/components/dashboard/document-preview'
import { PageToolbar } from '@/components/layout/page-toolbar'
import { PendingRouteLoading, RouteLoadingScreen } from '@/components/layout/route-loading'
import { SettingsDialog } from '@/components/settings/settings-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'

function relativeTime(timestamp: number): string {
  const diffSeconds = Math.round((timestamp - Date.now()) / 1000)
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const divisions: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [7, 'day'],
    [4.34524, 'week'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ]
  let duration = diffSeconds
  for (const [amount, unit] of divisions) {
    if (Math.abs(duration) < amount) return rtf.format(Math.round(duration), unit)
    duration /= amount
  }
  return rtf.format(Math.round(duration), 'year')
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`
}

interface DocumentOpenLinkProps {
  documentMeta: DocumentMeta
  className: string
  children?: ReactNode
}

function DocumentOpenLink({ documentMeta, className, children }: DocumentOpenLinkProps) {
  const warmActivePage = () => {
    const [firstPageId] = documentMeta.pageIds
    void getYDoc(firstPageId).synced
  }

  return (
    <Link
      href={`/doc/${documentMeta.id}`}
      className={className}
      onPointerEnter={warmActivePage}
      onPointerDown={warmActivePage}
      onFocus={warmActivePage}
    >
      {children}
      <PendingRouteLoading label="Opening project…" />
    </Link>
  )
}

function contentRevision({ updatedAt, pageIds }: DocumentMeta) {
  return JSON.stringify([updatedAt, pageIds])
}

export default function DocumentsDashboardPage() {
  const router = useRouter()
  const [docs, setDocs] = useState<DocumentMeta[] | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [showTemplatePicker, setShowTemplatePicker] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [workspaceError, setWorkspaceError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [contentIndex, setContentIndex] = useState(() => new Map<string, { revision: string; text: string | null }>())
  const searchInput = useRef<HTMLInputElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const query = searchQuery.trim().toLowerCase()
  const isSearching = query.length > 0
  const getSearchIndex = useEffectEvent(() => contentIndex)

  useEffect(() => {
    // One-time bootstrap from localStorage, which isn't available during SSR
    // render -- an effect is the correct place to read it, not a lint dodge.
    function refresh() {
      try {
        setDocs(listDocuments())
        setWorkspaceError(null)
      } catch (error) {
        setWorkspaceError(error instanceof Error ? error.message : 'Could not open the workspace.')
      }
    }
    refresh()
    retryPendingPageDeletions()
    const onStorage = (event: StorageEvent) => {
      if (event.key === DOCUMENT_MANIFEST_KEY || event.key === null) refresh()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    if (!docs || !isSearching) return
    const index = getSearchIndex()
    const pending = docs.map((doc) => ({ doc, revision: contentRevision(doc) }))
      .filter(({ doc, revision }) => index.get(doc.id)?.revision !== revision)
    if (pending.length === 0) return
    const controller = new AbortController()

    const buildIndex = async () => {
      // Search titles immediately and read saved page content one document at a time.
      for (const { doc, revision } of pending) {
        if (controller.signal.aborted) return
        const text = await extractDocumentText(doc.pageIds, controller.signal).catch(() => null)
        if (controller.signal.aborted) return
        setContentIndex((previous) => new Map(previous).set(doc.id, { revision, text }))
      }
    }

    const run = () => void buildIndex()
    const usesIdleCallback = typeof window.requestIdleCallback === 'function'
    const handle = usesIdleCallback ? window.requestIdleCallback(run, { timeout: 250 }) : window.setTimeout(run, 0)

    return () => {
      controller.abort()
      if (usesIdleCallback) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
    }
  }, [docs, isSearching])

  async function handleCreateWithTemplate(template: Template) {
    setCreating(true)
    setCreateError(null)
    try {
      const meta = await createDocument()
      const { doc, synced } = getYDoc(meta.id)
      await synced
      seedRootFrame(doc, { rootProps: template.rootProps, children: template.children() })
      setShowTemplatePicker(false)
      router.push(`/doc/${meta.id}`)
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Could not create the document.')
    } finally {
      setCreating(false)
    }
  }

  async function updateDocument(action: () => Promise<void>) {
    setWorkspaceError(null)
    try {
      await action()
      setDocs(listDocuments())
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Could not update the document.')
    }
  }

  function handleRename(id: string, name: string) {
    void updateDocument(() => renameDocument(id, name || 'Untitled'))
  }

  function handleTogglePin(id: string) {
    void updateDocument(() => togglePin(id))
  }

  async function handleConfirmDelete() {
    const id = pendingDeleteId
    if (!id) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteDocument(id)
      setPendingDeleteId(null)
      setDocs(listDocuments())
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Could not delete the document.')
    } finally {
      setDeleting(false)
    }
  }

  const searchable = isSearching ? (docs ?? []).map((doc) => {
    const entry = contentIndex.get(doc.id)
    return { doc, content: entry?.revision === contentRevision(doc) ? entry.text : undefined }
  }) : []
  const indexing = searchable.some(({ content }) => content === undefined)
  const incomplete = searchable.some(({ content }) => content === null)
  const matches = isSearching
    ? searchable.filter(({ doc, content }) => doc.name.toLowerCase().includes(query) || content?.includes(query)).map(({ doc }) => doc)
    : docs ?? []
  const matchingDocs = matches.toSorted((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)))
  const resultCount = isSearching
    ? `${matchingDocs.length} ${matchingDocs.length === 1 ? 'match' : 'matches'}${indexing ? ' so far' : ''}`
    : plural(matchingDocs.length, 'document')

  return (
    <div className="scripture-dashboard-shell">
      <PageToolbar>
        <div className="scripture-dashboard-title">
          <Link href="/">pretty</Link>
        </div>
        <span className="scripture-dashboard-local-note ml-auto"><HardDrive aria-hidden="true" /> On this device</span>
        <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}>
          <Settings2 />
          Settings
        </Button>
      </PageToolbar>

      <div className="scripture-page">
        <main className="scripture-dashboard-main">
          {workspaceError && <p className="scripture-error-text" role="alert">{workspaceError}</p>}
          {docs === null ? (
            !workspaceError && <RouteLoadingScreen label="Loading workspace…" />
          ) : (
            <>
              <header className="scripture-dashboard-overview">
                <Button className="scripture-dashboard-create" onClick={() => setShowTemplatePicker(true)}>
                  <Plus /> New document
                </Button>
                {docs.length > 0 && (
                  <div className="scripture-doc-search">
                    <Search aria-hidden="true" />
                    <Input
                      ref={searchInput}
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Search documents…"
                      aria-label="Search documents"
                    />
                    {searchQuery && (
                      <Button type="button" variant="ghost" size="icon-xs" onClick={() => {
                        setSearchQuery('')
                        searchInput.current?.focus()
                      }} aria-label="Clear search">
                        <X />
                      </Button>
                    )}
                  </div>
                )}
              </header>

              {docs.length === 0 ? (
                <div className="scripture-dashboard-empty">
                  <FileCode aria-hidden="true" />
                  <h2>Create your first document</h2>
                  <p>Start blank or use a layout for a comparison, walkthrough, or code figure.</p>
                </div>
              ) : (
                <div className="scripture-dashboard-content">
                  <section className="scripture-doc-library" aria-label="Document library">
                    <div className="scripture-doc-summary" role="status">
                      <span>{resultCount}</span>
                      {indexing ? <span>Searching document content…</span> : incomplete && <span>Some document content couldn’t be searched.</span>}
                    </div>
                    {matchingDocs.length ? (
                      <ul className="scripture-doc-grid">
                        {matchingDocs.map((doc) => (
                          <li key={doc.id} className="scripture-doc-card">
                            <div className="scripture-doc-card-preview">
                              <DocumentPreview documentMeta={doc} />
                            </div>
                            <div className="scripture-doc-card-body">
                              <div className="scripture-doc-card-details">
                                <div className="scripture-doc-card-title">
                                  {editingId === doc.id ? (
                                    <Input
                                      ref={renameInput}
                                      aria-label="Document name"
                                      defaultValue={doc.name}
                                      onBlur={(event) => {
                                        handleRename(doc.id, event.target.value)
                                        setEditingId(null)
                                      }}
                                      onKeyDown={(event) => {
                                        if (event.key === 'Enter') event.currentTarget.blur()
                                        if (event.key === 'Escape') setEditingId(null)
                                      }}
                                    />
                                  ) : (
                                    <DocumentOpenLink documentMeta={doc} className="scripture-doc-card-link">
                                      {doc.name}
                                    </DocumentOpenLink>
                                  )}
                                  {doc.pinned && <Pin className="scripture-doc-pin" role="img" aria-label="Pinned" />}
                                </div>
                                <div className="scripture-doc-card-meta">
                                  <span>{plural(doc.pageIds.length, 'page')}</span>
                                  <span>Edited {relativeTime(doc.updatedAt)}</span>
                                </div>
                              </div>
                              <DropdownMenu.Root>
                                <DropdownMenu.Trigger asChild>
                                  <Button variant="ghost" size="icon-sm" className="scripture-doc-card-actions" aria-label={`Actions for ${doc.name}`}>
                                    <Ellipsis />
                                  </Button>
                                </DropdownMenu.Trigger>
                                <DropdownMenu.Portal>
                                  <DropdownMenu.Content className="scripture-node-menu is-compact scripture-dashboard-popup" align="end" sideOffset={5}
                                    onCloseAutoFocus={(event) => {
                                      if (editingId !== doc.id && pendingDeleteId !== doc.id) return
                                      event.preventDefault()
                                      if (editingId === doc.id) renameInput.current?.focus()
                                    }}>
                                    <DropdownMenu.Item className="scripture-node-menu-item" onSelect={() => handleTogglePin(doc.id)}>
                                      {doc.pinned ? <><PinOff /> Unpin</> : <><Pin /> Pin</>}
                                    </DropdownMenu.Item>
                                    <DropdownMenu.Item className="scripture-node-menu-item" onSelect={() => setEditingId(doc.id)}>
                                      <Pencil /> Rename
                                    </DropdownMenu.Item>
                                    <DropdownMenu.Item className="scripture-node-menu-item is-destructive" onSelect={() => setPendingDeleteId(doc.id)}>
                                      <Trash2 /> Delete
                                    </DropdownMenu.Item>
                                  </DropdownMenu.Content>
                                </DropdownMenu.Portal>
                              </DropdownMenu.Root>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : !indexing && (
                      <div className="scripture-doc-no-results">
                        <Search aria-hidden="true" />
                        <p>{incomplete ? 'No matches in searchable documents.' : `No documents match “${searchQuery.trim()}”.`}</p>
                      </div>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />

      {creating && <RouteLoadingScreen label="Creating project…" mode="overlay" />}

      <Dialog open={showTemplatePicker} onOpenChange={setShowTemplatePicker}>
        <DialogContent className="scripture-dashboard-popup sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New document</DialogTitle>
            <DialogDescription>Start blank or from a starter layout.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.map((template) => {
              const previewBlocks = template.id === 'three-up' ? 3 : template.id === 'before-after' ? 2 : template.id === 'single' ? 1 : 0
              return (
                <button
                  key={template.id}
                  type="button"
                  disabled={creating}
                  className="scripture-template-card"
                  onClick={() => handleCreateWithTemplate(template)}
                >
                  <span className={`scripture-template-preview is-${template.id}`} aria-hidden="true">
                    {Array.from({ length: previewBlocks }, (_, index) => <i key={index} />)}
                    {previewBlocks === 0 && <Plus />}
                  </span>
                  <span className="scripture-template-card-name">{template.name}</span>
                  <span className="scripture-template-card-description">{template.description}</span>
                </button>
              )
            })}
          </div>
          {createError && <p className="scripture-error-text" role="alert">{createError}</p>}
        </DialogContent>
      </Dialog>

      <AlertDialog open={pendingDeleteId != null} onOpenChange={(open) => !open && setPendingDeleteId(null)}>
        <AlertDialogContent className="scripture-dashboard-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes every page, uploaded image, local history, and saved export. It cannot be undone.
            </AlertDialogDescription>
            {deleteError && <p className="scripture-error-text" role="alert">{deleteError}</p>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting} onClick={() => setPendingDeleteId(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault()
                void handleConfirmDelete()
              }}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
