import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import { LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import {
  copyNodesToClipboard,
  pageImageSources,
  pasteClipboard,
  removeNode,
  ROOT_ID,
  seedRootFrame,
  toPlainTree,
  updateImageProps,
} from '../lib/yjs/layout-store.ts'

test('deleted image bytes survive undo and redo after the notice expires', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const page = new Y.Doc()
  seedRootFrame(page, { children: [{
    id: 'photo',
    kind: 'image',
    src: 'local:photo',
    retainedSources: ['local:original'],
  }] })
  const manager = new Y.UndoManager(page, { trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]) })
  t.after(() => {
    manager.destroy()
    page.destroy()
  })
  const blobs = new Map([
    ['local:photo', new Blob(['edited pixels'])],
    ['local:original', new Blob(['original pixels'])],
  ])

  removeNode(page, 'photo')
  t.mock.timers.tick(10_000)
  assert.deepEqual(toPlainTree(page)?.children, [])
  assert.deepEqual([...pageImageSources(page)], ['local:photo', 'local:original'])

  assert.ok(manager.undo())
  const restored = findNode(toPlainTree(page)!, 'photo')
  assert.equal(await blobs.get(restored!.src!)?.text(), 'edited pixels')
  assert.equal(await blobs.get(restored!.retainedSources![0])?.text(), 'original pixels')
  assert.ok(manager.redo())
  t.mock.timers.tick(10_000)
  assert.deepEqual(toPlainTree(page)?.children, [])
  assert.ok(manager.undo())
  assert.equal(await blobs.get(findNode(toPlainTree(page)!, 'photo')!.src!)?.text(), 'edited pixels')
})

test('a delayed cut and paste can read the image even after deleting the source page', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const source = new Y.Doc()
  const destination = new Y.Doc()
  t.after(async () => {
    await copyNodesToClipboard(destination, [])
    source.destroy()
    destination.destroy()
  })
  const blobs = new Map([['local:source', new Blob(['cut pixels'])]])
  seedRootFrame(source, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  await copyNodesToClipboard(source, ['image'], {
    async readImage(src) {
      const blob = blobs.get(src)
      assert.ok(blob)
      return blob
    },
  })
  removeNode(source, 'image')
  t.mock.timers.tick(10_000)
  assert.deepEqual([...pageImageSources(source)], ['local:source'])
  await deletePageResources('source', {
    loadImageSources: async () => pageImageSources(source),
    loadProtectedImageSources: async () => new Set(),
    deleteImage: async (src) => { blobs.delete(src) },
    deleteLocalPage: async () => { source.destroy() },
  })
  assert.equal(blobs.has('local:source'), false)

  const [pastedId] = await pasteClipboard(destination, ROOT_ID, {
    images: {
      async storeImage(blob) {
        blobs.set('local:destination', blob)
        return 'local:destination'
      },
      async deleteImage(src) {
        blobs.delete(src)
      },
    },
  })
  const pasted = findNode(toPlainTree(destination)!, pastedId)
  assert.equal(pasted?.src, 'local:destination')
  assert.equal(await blobs.get(pasted.src)?.text(), 'cut pixels')
})

test('permanent page deletion can reclaim retired sources even after reopening', async (t) => {
  const page = new Y.Doc()
  const reopened = new Y.Doc()
  t.after(() => {
    page.destroy()
    reopened.destroy()
  })
  seedRootFrame(page, { children: [{ id: 'image', kind: 'image', src: 'local:original' }] })
  updateImageProps(page, 'image', { src: 'local:replacement' })
  removeNode(page, 'image')
  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(page))
  const deleted: string[] = []

  await deletePageResources('reopened', {
    loadImageSources: async () => pageImageSources(reopened),
    loadProtectedImageSources: async () => new Set(),
    deleteImage: async (src) => { deleted.push(src) },
    deleteLocalPage: async () => { reopened.destroy() },
  })
  assert.deepEqual(deleted, ['local:original', 'local:replacement'])
})
