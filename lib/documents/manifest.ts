import { browserManifestRepository, type Manifest } from './manifest-repository.ts'
import type { DocumentMeta, PageNumberSettings, PageNumberTypography } from './manifest-types.ts'

export { DOCUMENT_MANIFEST_KEY } from './manifest-repository.ts'
export type {
  DocumentMeta,
  PageNumberHorizontalPosition,
  PageNumberNumeralStyle,
  PageNumberSettings,
  PageNumberTypography,
  PageNumberVerticalPosition,
} from './manifest-types.ts'

const { read: readManifest, update: updateManifest } = browserManifestRepository

export const DEFAULT_PAGE_NUMBER_TYPOGRAPHY: PageNumberTypography = {
  fontFamily: 'Geist Sans',
  fontSource: 'local',
  fontWeight: 400,
  fontStyle: 'normal',
  fontSize: 16,
  lineHeight: 1.5,
  letterSpacing: 0,
  textColor: 'currentColor',
  highlightColor: null,
  underline: false,
  strike: false,
}

export const DEFAULT_PAGE_NUMBER_SETTINGS: PageNumberSettings = {
  enabled: false,
  vertical: 'bottom',
  horizontal: 'center',
  numeralStyle: 'arabic',
  startPageId: null,
  hiddenPageIds: [],
  typography: DEFAULT_PAGE_NUMBER_TYPOGRAPHY,
}

export function listDocuments(): DocumentMeta[] {
  if (typeof window === 'undefined') return []
  return readManifest().documents.sort((a, b) => b.updatedAt - a.updatedAt)
}

export function getDocumentMeta(id: string): DocumentMeta | null {
  if (typeof window === 'undefined') return null
  return readManifest().documents.find((doc) => doc.id === id) ?? null
}

export function getPageIds(id: string): string[] {
  return getDocumentMeta(id)?.pageIds ?? [id]
}

export function getPageNames(id: string): Record<string, string> {
  const names = getDocumentMeta(id)?.pageNames
  return names && typeof names === 'object' ? { ...names } : {}
}

export function getPageNumberSettings(id: string): PageNumberSettings {
  return normalizePageNumberSettings(getDocumentMeta(id)?.pageNumberSettings)
}

export function normalizePageNumberSettings(settings?: PageNumberSettings): PageNumberSettings {
  const typography = settings?.typography
  return {
    enabled: settings?.enabled === true,
    vertical: settings?.vertical === 'top' ? 'top' : DEFAULT_PAGE_NUMBER_SETTINGS.vertical,
    horizontal:
      settings?.horizontal === 'left' || settings?.horizontal === 'right'
        ? settings.horizontal
        : DEFAULT_PAGE_NUMBER_SETTINGS.horizontal,
    numeralStyle: settings?.numeralStyle === 'roman' ? 'roman' : DEFAULT_PAGE_NUMBER_SETTINGS.numeralStyle,
    startPageId: typeof settings?.startPageId === 'string' ? settings.startPageId : null,
    hiddenPageIds: Array.isArray(settings?.hiddenPageIds)
      ? settings.hiddenPageIds.filter((pageId): pageId is string => typeof pageId === 'string')
      : [],
    typography: {
      fontFamily: typeof typography?.fontFamily === 'string'
        ? typography.fontFamily
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.fontFamily,
      fontSource:
        typography?.fontSource === 'google' || typography?.fontSource === 'system'
          ? typography.fontSource
          : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.fontSource,
      fontWeight: typeof typography?.fontWeight === 'number'
        ? typography.fontWeight
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.fontWeight,
      fontStyle: typography?.fontStyle === 'italic' ? 'italic' : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.fontStyle,
      fontSize: typeof typography?.fontSize === 'number'
        ? typography.fontSize
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.fontSize,
      lineHeight: typeof typography?.lineHeight === 'number'
        ? typography.lineHeight
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.lineHeight,
      letterSpacing: typeof typography?.letterSpacing === 'number'
        ? typography.letterSpacing
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.letterSpacing,
      textColor: typeof typography?.textColor === 'string'
        ? typography.textColor
        : DEFAULT_PAGE_NUMBER_TYPOGRAPHY.textColor,
      highlightColor: typeof typography?.highlightColor === 'string' ? typography.highlightColor : null,
      underline: typography?.underline === true,
      strike: typography?.strike === true,
    },
  }
}

function requireDocument(documents: DocumentMeta[], id: string): DocumentMeta {
  const doc = documents.find((item) => item.id === id)
  if (!doc) throw new Error('Document not found.')
  return doc
}

interface NewPage {
  id: string
  name?: string
}

export function createDocument(
  name = 'Untitled',
  pages: readonly [NewPage, ...NewPage[]] = [{ id: crypto.randomUUID() }],
): Promise<DocumentMeta> {
  return updateManifest(({ documents }) => {
    const now = Date.now()
    const pageNames = Object.fromEntries(pages.flatMap((page) => page.name ? [[page.id, page.name]] : []))
    const doc: DocumentMeta = {
      id: pages[0].id,
      name,
      createdAt: now,
      updatedAt: now,
      pageIds: pages.map(({ id }) => id),
      ...(Object.keys(pageNames).length > 0 && { pageNames }),
    }
    documents.push(doc)
    return doc
  })
}

export function renameDocument(id: string, name: string): Promise<void> {
  return updateManifest(({ documents }) => {
    requireDocument(documents, id).name = name
  })
}

export function togglePin(id: string): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, id)
    doc.pinned = !doc.pinned
  })
}

export function touchDocument(id: string): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = documents.find((item) => item.id === id)
    if (doc) doc.updatedAt = Date.now()
  })
}

function queuePageDeletions(manifest: Manifest, pageIds: string[]): void {
  manifest.pendingPageDeletions = [...new Set([...manifest.pendingPageDeletions, ...pageIds])]
}

export function deleteDocumentMeta(id: string): Promise<void> {
  return updateManifest((manifest) => {
    const doc = requireDocument(manifest.documents, id)
    manifest.documents = manifest.documents.filter((item) => item.id !== id)
    queuePageDeletions(manifest, doc.pageIds)
  })
}

export function pendingPageDeletions(): string[] {
  return readManifest().pendingPageDeletions
}

export function completePageDeletion(pageId: string): Promise<void> {
  return updateManifest((manifest) => {
    manifest.pendingPageDeletions = manifest.pendingPageDeletions.filter((id) => id !== pageId)
  })
}

export function addPage(docId: string): Promise<string> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, docId)
    const pageId = crypto.randomUUID()
    doc.pageIds.push(pageId)
    doc.updatedAt = Date.now()
    return pageId
  })
}

/** Publish a duplicate only after its content and image copies are ready. */
export function insertDuplicatedPage(docId: string, sourcePageId: string, duplicatePageId: string): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, docId)
    const pageIds = doc.pageIds
    const sourceIndex = pageIds.indexOf(sourcePageId)
    if (sourceIndex < 0) throw new Error('Page not found.')

    const nextPageIds = [...pageIds]
    nextPageIds.splice(sourceIndex + 1, 0, duplicatePageId)
    doc.pageIds = nextPageIds

    const sourceName = doc.pageNames?.[sourcePageId]
    if (sourceName) {
      doc.pageNames = { ...(doc.pageNames ?? {}), [duplicatePageId]: `${sourceName} copy` }
    }
    if (doc.pageNumberSettings?.hiddenPageIds?.includes(sourcePageId)) {
      doc.pageNumberSettings = {
        ...doc.pageNumberSettings,
        hiddenPageIds: [...doc.pageNumberSettings.hiddenPageIds, duplicatePageId],
      }
    }
    doc.updatedAt = Date.now()
  })
}

/** Commit the page removal and its cleanup record in one storage write. */
export function removePage(docId: string, pageId: string): Promise<void> {
  return updateManifest((manifest) => {
    const doc = requireDocument(manifest.documents, docId)
    const pageIds = doc.pageIds
    const removedIndex = pageIds.indexOf(pageId)
    if (removedIndex < 0) throw new Error('Page not found.')
    const nextPageIds = pageIds.filter((id) => id !== pageId)
    if (nextPageIds.length === 0) throw new Error('A document must keep at least one page.')

    doc.pageIds = nextPageIds
    if (doc.pageNames) delete doc.pageNames[pageId]
    if (doc.pageNumberSettings) {
      const settings = doc.pageNumberSettings
      settings.hiddenPageIds = (settings.hiddenPageIds ?? []).filter((id) => id !== pageId)
      if (settings.startPageId === pageId) {
        settings.startPageId = nextPageIds[Math.min(removedIndex, nextPageIds.length - 1)]
      }
    }
    doc.updatedAt = Date.now()
    queuePageDeletions(manifest, [pageId])
  })
}

export function renamePage(docId: string, pageId: string, name: string): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, docId)
    if (!doc.pageIds.includes(pageId)) throw new Error('Page not found.')
    const nextNames = { ...(doc.pageNames ?? {}) }
    const trimmedName = name.trim()
    if (trimmedName) nextNames[pageId] = trimmedName
    else delete nextNames[pageId]
    doc.pageNames = nextNames
    doc.updatedAt = Date.now()
  })
}

export function setPageNumberSettings(docId: string, settings: PageNumberSettings): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, docId)
    doc.pageNumberSettings = { ...settings }
    doc.updatedAt = Date.now()
  })
}

export function samePageOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

export class PageOrderConflictError extends Error {
  constructor() {
    super('The page order changed. Try again from the updated list.')
    this.name = 'PageOrderConflictError'
  }
}

export function reorderPages(
  docId: string,
  pageIds: readonly string[],
  expectedOrder: readonly string[],
): Promise<void> {
  return updateManifest(({ documents }) => {
    const doc = requireDocument(documents, docId)
    const current = doc.pageIds
    // Compare inside the manifest lock, immediately before editing the list.
    if (!samePageOrder(current, expectedOrder)) throw new PageOrderConflictError()

    const requested = new Set(pageIds)
    if (requested.size !== current.length || pageIds.length !== current.length || current.some((id) => !requested.has(id))) {
      throw new Error('The new order must include each current page exactly once.')
    }
    doc.pageIds = [...pageIds]
    doc.updatedAt = Date.now()
  })
}
