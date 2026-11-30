import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import {
  addPage,
  createDocument,
  deleteDocumentMeta,
  DOCUMENT_MANIFEST_KEY,
  getPageIds,
  insertDuplicatedPage,
  listDocuments,
  pendingPageDeletions,
  removePage,
  renameDocument,
  reorderPages,
} from '../lib/documents/manifest.ts'
import { processPendingPageDeletions } from '../lib/documents/pending-page-deletions.ts'
import { withCopiedImageSources } from '../lib/images/copy-sources.ts'

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original)
    else Reflect.deleteProperty(globalThis, name)
  })
}

function mockStorage(t: TestContext, initial: string | null = null) {
  let stored = initial
  let rejectWrites = false
  setGlobal(t, 'window', {})
  setGlobal(t, 'navigator', {})
  setGlobal(t, 'localStorage', {
    getItem(key: string) {
      assert.equal(key, DOCUMENT_MANIFEST_KEY)
      return stored
    },
    setItem(key: string, next: string) {
      assert.equal(key, DOCUMENT_MANIFEST_KEY)
      if (rejectWrites) throw new DOMException('Storage full', 'QuotaExceededError')
      stored = next
    },
  })
  return {
    read: () => stored,
    rejectWrites(reject: boolean) { rejectWrites = reject },
  }
}

test('a manifest quota failure never reports a newly created document', async (t) => {
  const storage = mockStorage(t)
  storage.rejectWrites(true)
  await assert.rejects(createDocument(), /save document changes/)
  assert.deepEqual(listDocuments(), [])
})

test('invalid stored data stays intact when a mutation is attempted', async (t) => {
  const storage = mockStorage(t, '{"documents":')
  await assert.rejects(createDocument(), /read your document list/)
  assert.equal(storage.read(), '{"documents":')
})

test('a legacy single-page document keeps its page ID when the manifest is upgraded', async (t) => {
  mockStorage(t, JSON.stringify([{ id: 'legacy', name: 'Legacy', createdAt: 1, updatedAt: 2 }]))
  assert.deepEqual(getPageIds('legacy'), ['legacy'])
  assert.deepEqual(listDocuments()[0].pageIds, ['legacy'])
  const newPage = await addPage('legacy')
  const startingOrder = getPageIds('legacy')
  await renameDocument('legacy', 'Renamed')
  await reorderPages('legacy', [newPage, 'legacy'], startingOrder)
  assert.deepEqual(getPageIds('legacy'), [newPage, 'legacy'])
  assert.equal(listDocuments()[0].name, 'Renamed')
  assert.deepEqual(pendingPageDeletions(), [])
})

test('a second reorder from the same starting order cannot overwrite the first', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  const second = await addPage(doc.id)
  const third = await addPage(doc.id)
  const startingOrder = getPageIds(doc.id)
  const firstOrder = [third, doc.id, second]
  await reorderPages(doc.id, firstOrder, startingOrder)
  const committed = storage.read()

  await assert.rejects(
    reorderPages(doc.id, [second, third, doc.id], startingOrder),
    /page order changed/,
  )
  assert.deepEqual(getPageIds(doc.id), firstOrder)
  assert.equal(storage.read(), committed)

  await reorderPages(doc.id, startingOrder, getPageIds(doc.id))
  assert.deepEqual(getPageIds(doc.id), startingOrder)
})

test('a reorder rejects duplicate, missing, and foreign pages even from the latest order', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  const second = await addPage(doc.id)
  const current = getPageIds(doc.id)
  const committed = storage.read()

  for (const malformed of [[second, second], [second], [second, 'foreign']]) {
    await assert.rejects(reorderPages(doc.id, malformed, current), /each current page exactly once/)
  }
  assert.equal(storage.read(), committed)
  assert.deepEqual(getPageIds(doc.id), current)
})

test('a rejected manifest write leaves page and document deletion uncommitted', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  const pageId = await addPage(doc.id)
  const before = storage.read()
  storage.rejectWrites(true)
  await assert.rejects(removePage(doc.id, pageId), /save document changes/)
  await assert.rejects(deleteDocumentMeta(doc.id), /save document changes/)
  assert.equal(storage.read(), before)
  assert.deepEqual(getPageIds(doc.id), [doc.id, pageId])
  assert.deepEqual(pendingPageDeletions(), [])
  await processPendingPageDeletions(async () => assert.fail('A live page was queued for cleanup'))
})

test('a rejected duplicate publication releases the newly copied image', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  storage.rejectWrites(true)
  const copies = new Set<string>()
  await assert.rejects(withCopiedImageSources(
    [{ id: 'image', kind: 'image', src: 'local:source' }],
    () => insertDuplicatedPage(doc.id, doc.id, 'unpublished'),
    {
      async readImage() { return new Blob(['image']) },
      storage: {
        async storeImage() {
          copies.add('local:copy')
          return 'local:copy'
        },
        async deleteImage(src) { copies.delete(src) },
      },
    },
  ), /save document changes/)
  assert.equal(copies.size, 0)
  assert.deepEqual(getPageIds(doc.id), [doc.id])
})

test('a failed image cleanup leaves the page off the manifest and can resume from storage', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  const pageId = await addPage(doc.id)
  const startingOrder = getPageIds(doc.id)
  await removePage(doc.id, pageId)
  await assert.rejects(reorderPages(doc.id, [pageId, doc.id], startingOrder), /page order changed/)
  assert.deepEqual(getPageIds(doc.id), [doc.id])
  assert.deepEqual(pendingPageDeletions(), [pageId])

  const blobs = new Set(['image-1', 'image-2'])
  const pages = new Set([doc.id, pageId])
  let failSecondImage = true
  const cleanup = (id: string) => deletePageResources(id, {
    loadImageSources: async () => new Set(['image-1', 'image-2']),
    loadProtectedImageSources: async () => new Set(),
    async deleteImage(src) {
      if (failSecondImage && src === 'image-2') throw new Error('Could not delete image')
      blobs.delete(src)
    },
    async deleteLocalPage(id) { pages.delete(id) },
  })
  await assert.rejects(processPendingPageDeletions(cleanup), /still need cleanup/)
  assert.deepEqual([...blobs], ['image-2'])
  assert.deepEqual([...pages], [doc.id, pageId])
  assert.deepEqual(getPageIds(doc.id), [doc.id])

  assert.ok(storage.read()?.includes(pageId))
  failSecondImage = false
  await processPendingPageDeletions(cleanup)
  assert.deepEqual([...blobs], [])
  assert.deepEqual([...pages], [doc.id])
  assert.deepEqual(pendingPageDeletions(), [])
  assert.deepEqual(getPageIds(doc.id), [doc.id])
})

test('the queue retries completed resource cleanup if saving its acknowledgement failed', async (t) => {
  const storage = mockStorage(t)
  const doc = await createDocument()
  const pageId = await addPage(doc.id)
  await deleteDocumentMeta(doc.id)
  assert.deepEqual(listDocuments(), [])
  assert.deepEqual(pendingPageDeletions(), [doc.id, pageId])

  const storedPages = new Set([doc.id, pageId])
  const cleanup = async (id: string) => { storedPages.delete(id) }
  storage.rejectWrites(true)
  await assert.rejects(processPendingPageDeletions(cleanup), /still need cleanup/)
  assert.equal(storedPages.size, 0)
  assert.deepEqual(pendingPageDeletions(), [doc.id, pageId])

  storage.rejectWrites(false)
  await processPendingPageDeletions(cleanup)
  assert.deepEqual(pendingPageDeletions(), [])
})

test('the queue retains a blocked deletion and continues cleaning other pages', async (t) => {
  mockStorage(t)
  const doc = await createDocument()
  const pageId = await addPage(doc.id)
  await deleteDocumentMeta(doc.id)
  const cleaned: string[] = []
  await assert.rejects(processPendingPageDeletions(async (id) => {
    if (id === doc.id) throw new Error('Database blocked')
    cleaned.push(id)
  }), /still need cleanup/)
  assert.deepEqual(cleaned, [pageId])
  assert.deepEqual(pendingPageDeletions(), [doc.id])
})
