import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import { replaceImageSource } from '../lib/editor/replace-image-source.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import { LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import { pageImageSources, seedRootFrame, toPlainTree, updateImageProps, updateNodeLabel } from '../lib/yjs/layout-store.ts'
import { retainedPageImageSources } from '../lib/yjs/retained-page-images.ts'

const blob = new Blob(['new pixels'])

function createImage(t: TestContext) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children: [{
    id: 'image', kind: 'image', src: 'local:original', label: 'Image', alt: 'Description',
    cropX: 0.2, cropY: 0.1, cropWidth: 0.5, cropHeight: 0.6, intrinsicWidth: 300, intrinsicHeight: 200,
  }] })
  const undoManager = new Y.UndoManager(doc, {
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
    captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    captureTimeout: 60_000,
  })
  const assets = new Map([['local:original', new Blob(['original pixels'])]])
  const storage = {
    async storeImage(pixels: Blob) {
      assets.set('local:new', pixels)
      return 'local:new'
    },
    async deleteImage(src: string) { assets.delete(src) },
  }
  const image = () => findNode(toPlainTree(doc)!, 'image')!
  const request = { nodeId: 'image', expectedSrc: 'local:original', blob, storage }
  return { doc, undoManager, assets, image, request }
}

test('a manual replacement resets the crop and undoes separately from the previous edit', async (t) => {
  const { doc, undoManager, assets, image, request } = createImage(t)
  updateNodeLabel(doc, 'image', 'User label')

  assert.equal(await replaceImageSource(doc, undoManager, { ...request, resetCrop: true }), true)
  assert.equal(image().src, 'local:new')
  assert.equal(image().alt, 'Description')
  assert.deepEqual(image().retainedSources, [])
  assert.deepEqual([...retainedPageImageSources(doc)], ['local:original', 'local:new'])
  assert.deepEqual([image().cropX, image().cropY, image().cropWidth, image().cropHeight], [0, 0, 1, 1])
  assert.deepEqual([image().intrinsicWidth, image().intrinsicHeight], [0, 0])
  assert.ok(undoManager.undo())
  assert.equal(image().src, 'local:original')
  assert.equal(image().label, 'User label')
  assert.equal(image().cropX, 0.2)
  assert.deepEqual([...pageImageSources(doc)].sort(), ['local:new', 'local:original'])
  assert.ok(undoManager.redo())
  assert.equal(image().src, 'local:new')
  assert.equal(await assets.get('local:new')?.text(), 'new pixels')
})

test('a generated image keeps the existing crop and can be undone', async (t) => {
  const { doc, undoManager, image, request } = createImage(t)
  assert.equal(await replaceImageSource(doc, undoManager, request), true)
  assert.equal(image().src, 'local:new')
  assert.deepEqual([image().cropX, image().cropWidth, image().intrinsicWidth], [0.2, 0.5, 300])
  assert.ok(undoManager.undo())
  assert.equal(image().src, 'local:original')
})

test('deleting a page keeps a shared image needed by Redo until the last page is deleted', async (t) => {
  const { doc, undoManager, assets, image, request } = createImage(t)
  const legacyPage = new Y.Doc()
  t.after(() => legacyPage.destroy())

  assert.equal(await replaceImageSource(doc, undoManager, request), true)
  seedRootFrame(legacyPage, { children: [{
    id: 'shared-image', kind: 'image', src: 'local:new', retainedSources: ['local:legacy-retired'],
  }] })
  assets.set('local:legacy-retired', new Blob(['prior pixels']))
  assert.ok(undoManager.undo())
  assert.equal(image().src, 'local:original')

  await deletePageResources('legacy-page', {
    loadImageSources: async () => pageImageSources(legacyPage),
    loadProtectedImageSources: async () => pageImageSources(doc),
    deleteImage: request.storage.deleteImage,
    deleteLocalPage: async () => legacyPage.destroy(),
  })

  assert.equal(assets.has('local:legacy-retired'), false)
  assert.ok(undoManager.redo())
  assert.equal(image().src, 'local:new')
  assert.equal(await assets.get('local:new')?.text(), 'new pixels')

  assert.ok(undoManager.undo())
  await deletePageResources('last-page', {
    loadImageSources: async () => pageImageSources(doc),
    loadProtectedImageSources: async () => new Set(),
    deleteImage: request.storage.deleteImage,
    deleteLocalPage: async () => doc.destroy(),
  })
  assert.equal(assets.size, 0)
})

test('releases a saved result when the source changed while saving', async (t) => {
  const { doc, undoManager, assets, image, request } = createImage(t)
  assert.equal(await replaceImageSource(doc, undoManager, {
    ...request,
    storage: {
      ...request.storage,
      async storeImage(pixels) {
        const src = await request.storage.storeImage(pixels)
        updateImageProps(doc, 'image', { src: 'local:newer-edit' })
        return src
      },
    },
  }), false)
  assert.equal(image().src, 'local:newer-edit')
  assert.equal(assets.has('local:new'), false)
  assert.equal(undoManager.undoStack.length, 1)
})

test('releases a saved result if the page was removed during the write', async (t) => {
  const { doc, undoManager, assets, image, request } = createImage(t)
  let pageExists = true
  assert.equal(await replaceImageSource(doc, undoManager, {
    ...request,
    canCommit: () => pageExists,
    storage: {
      ...request.storage,
      async storeImage(pixels) {
        const src = await request.storage.storeImage(pixels)
        pageExists = false
        return src
      },
    },
  }), false)
  assert.equal(image().src, 'local:original')
  assert.equal(assets.has('local:new'), false)
  assert.equal(undoManager.undoStack.length, 0)
})

test('skips a stale result before writing and leaves the original in place on a failed write', async (t) => {
  const { doc, undoManager, image, request } = createImage(t)
  const quotaError = new DOMException('Storage full', 'QuotaExceededError')
  const rejected = {
    ...request,
    storage: {
      async storeImage() { throw quotaError },
      async deleteImage() { assert.fail('No image was stored') },
    },
  }

  assert.equal(await replaceImageSource(doc, undoManager, { ...rejected, expectedSrc: 'local:older' }), false)
  await assert.rejects(replaceImageSource(doc, undoManager, rejected), quotaError)
  assert.equal(image().src, 'local:original')
  assert.equal(undoManager.undoStack.length, 0)
})
