import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { importImage, importImages } from '../lib/editor/import-image.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types.ts'
import { LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import { pageImageSources, removeNode, ROOT_ID, seedRootFrame, toPlainTree, updateNodeLabel } from '../lib/yjs/layout-store.ts'

const file = new File(['pixels'], 'Photo.png', { type: 'image/png' })
const renderedPages = [
  { blob: new Blob(['first page']), name: 'Report (1)' },
  { blob: new Blob(['second page']), name: 'Report (2)' },
]

function createPage(t: TestContext, children: LayoutNode[]) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children })
  const undoManager = new Y.UndoManager(doc, {
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
    captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    captureTimeout: 60_000,
  })
  return { doc, undoManager }
}

function imageStorage() {
  const blobs = new Map<string, Blob>()
  let writes = 0
  const storage = {
    async storeImage(blob: Blob) {
      writes += 1
      const src = writes === 1 ? 'local:upload' : `local:upload-${writes}`
      blobs.set(src, blob)
      return src
    },
    async deleteImage(src: string) { blobs.delete(src) },
  }
  return { blobs, storage }
}

test('releases a saved image if the picker block is deleted while saving', async (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'image', kind: 'image' }])
  const { blobs, storage } = imageStorage()
  const staged = Promise.withResolvers<void>()
  const finishSaving = Promise.withResolvers<void>()
  const upload = importImage(doc, undoManager, file, { id: 'image', kind: 'image' }, {
    storage: {
      ...storage,
      async storeImage(blob) {
        const src = await storage.storeImage(blob)
        staged.resolve()
        await finishSaving.promise
        return src
      },
    },
  })

  await staged.promise
  removeNode(doc, 'image')
  finishSaving.resolve()
  await assert.rejects(upload, /image destination is no longer available/)
  assert.equal(blobs.size, 0)
  assert.equal(pageImageSources(doc).size, 0)
  assert.equal(undoManager.undoStack.length, 1)
  assert.ok(undoManager.undo())
  assert.equal(findNode(toPlainTree(doc)!, 'image')?.src, '')
})

test('releases the image if its page is removed from the document while saving', async (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'existing', kind: 'text' }])
  const { blobs, storage } = imageStorage()
  let pageExists = true
  const before = Y.encodeStateAsUpdate(doc)

  await assert.rejects(importImage(doc, undoManager, file, { id: ROOT_ID, kind: 'frame' }, {
    canCommit: () => pageExists,
    storage: {
      ...storage,
      async storeImage(blob) {
        const src = await storage.storeImage(blob)
        pageExists = false
        return src
      },
    },
  }), /destination page is no longer available/)

  assert.equal(blobs.size, 0)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})

test('a failed storage write for a drop leaves the page and history intact', async (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'existing', kind: 'text' }])
  const before = Y.encodeStateAsUpdate(doc)
  const quotaError = new DOMException('Storage full', 'QuotaExceededError')

  await assert.rejects(importImage(doc, undoManager, file, { id: ROOT_ID, kind: 'frame' }, {
    storage: {
      async storeImage() { throw quotaError },
      async deleteImage() { assert.fail('The failed write saved no image to remove') },
    },
  }), quotaError)

  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})

test('adds a complete dropped image in one undo step and retains it for redo', async (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'existing', kind: 'text' }])
  const { blobs, storage } = imageStorage()
  updateNodeLabel(doc, 'existing', 'Previous edit')
  let transactions = 0
  doc.on('afterTransaction', (transaction) => {
    if (transaction.origin === LAYOUT_MUTATION_ORIGIN) transactions += 1
  })

  const insertedIds = await importImage(doc, undoManager, file, { id: ROOT_ID, kind: 'frame' }, { storage })
  const image = toPlainTree(doc)?.children?.[1]
  assert.ok(image)
  assert.deepEqual(insertedIds, [image.id])
  assert.equal(image.kind, 'image')
  assert.equal(image.label, 'Photo')
  assert.equal(image.alt, 'Photo')
  assert.equal(image.src, 'local:upload')
  assert.equal(transactions, 1)
  assert.equal(undoManager.undoStack.length, 2)
  assert.ok(undoManager.undo())
  assert.equal(findNode(toPlainTree(doc)!, image.id), null)
  assert.equal(findNode(toPlainTree(doc)!, 'existing')?.label, 'Previous edit')
  assert.deepEqual([...pageImageSources(doc)], ['local:upload'])
  assert.ok(undoManager.redo())
  assert.equal(findNode(toPlainTree(doc)!, image.id)?.src, 'local:upload')
  assert.equal(await blobs.get('local:upload')?.text(), 'pixels')
})

test('fills the picker block and keeps a label changed while the image was saving', async (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'image', kind: 'image' }])
  const { storage } = imageStorage()

  await importImage(doc, undoManager, file, { id: 'image', kind: 'image' }, {
    storage: {
      ...storage,
      async storeImage(blob) {
        updateNodeLabel(doc, 'image', 'My label')
        return storage.storeImage(blob)
      },
    },
  })
  const image = () => findNode(toPlainTree(doc)!, 'image')
  assert.equal(image()?.src, 'local:upload')
  assert.equal(image()?.label, 'My label')
  assert.equal(image()?.alt, 'Photo')
  assert.ok(undoManager.undo())
  assert.equal(image()?.src, '')
  assert.equal(image()?.label, 'My label')
})

test('fills the existing block and adds the rest of a PDF batch in one undo step', async (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'existing', kind: 'image', label: 'My report', retainedSources: ['local:earlier'] },
    { id: 'text', kind: 'text' },
  ])
  const { storage, blobs } = imageStorage()
  updateNodeLabel(doc, 'text', 'Previous edit')
  let layoutTransactions = 0
  doc.on('afterTransaction', (transaction) => {
    if (transaction.origin === LAYOUT_MUTATION_ORIGIN) layoutTransactions += 1
  })

  const [first, second] = await importImages(doc, undoManager, renderedPages, { id: 'existing', kind: 'image' }, { storage })
  const tree = toPlainTree(doc)!
  assert.equal(first, 'existing')
  assert.deepEqual(tree.children?.map(({ id }) => id), ['existing', 'text', second])
  assert.equal(findNode(tree, first)?.label, 'My report')
  assert.equal(findNode(tree, first)?.alt, 'Report (1)')
  assert.equal(findNode(tree, second)?.label, 'Report (2)')
  assert.equal(layoutTransactions, 1)
  assert.equal(undoManager.undoStack.length, 2)
  assert.ok(undoManager.undo())
  assert.equal(findNode(toPlainTree(doc)!, first)?.src, '')
  assert.equal(findNode(toPlainTree(doc)!, second), null)
  assert.equal(findNode(toPlainTree(doc)!, 'text')?.label, 'Previous edit')
  assert.deepEqual([...pageImageSources(doc)].sort(), ['local:earlier', 'local:upload', 'local:upload-2'])
  assert.ok(undoManager.redo())
  assert.equal(findNode(toPlainTree(doc)!, first)?.src, 'local:upload')
  assert.equal(findNode(toPlainTree(doc)!, second)?.src, 'local:upload-2')
  assert.equal(await blobs.get('local:upload-2')?.text(), 'second page')
})

test('a failed write for a later PDF page releases the earlier pages and changes no layers', async (t) => {
  const { doc, undoManager } = createPage(t, [])
  const { storage, blobs } = imageStorage()
  const before = Y.encodeStateAsUpdate(doc)
  const quotaError = new DOMException('Storage full', 'QuotaExceededError')

  await assert.rejects(importImages(doc, undoManager, renderedPages, { id: ROOT_ID, kind: 'frame' }, {
    storage: {
      ...storage,
      async storeImage(blob) {
        if (blobs.size === 1) throw quotaError
        return storage.storeImage(blob)
      },
    },
  }), quotaError)
  assert.equal(blobs.size, 0)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})

test('canceling while the last PDF page is saving releases the whole batch', async (t) => {
  const { doc, undoManager } = createPage(t, [])
  const { storage, blobs } = imageStorage()
  const controller = new AbortController()
  const before = Y.encodeStateAsUpdate(doc)

  await assert.rejects(importImages(doc, undoManager, renderedPages, { id: ROOT_ID, kind: 'frame' }, {
    signal: controller.signal,
    storage: {
      ...storage,
      async storeImage(blob) {
        const src = await storage.storeImage(blob)
        if (blobs.size === 2) controller.abort()
        return src
      },
    },
  }), { name: 'AbortError' })
  assert.equal(blobs.size, 0)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})
