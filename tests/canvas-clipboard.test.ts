import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '@/lib/documents/delete-resources.ts'
import { withImageStorageLock } from '@/lib/images/image-storage-lock.ts'
import { collectByKind } from '@/lib/layout/tree-utils.ts'
import { blockFragmentName } from '@/lib/yjs/doc-store.ts'
import {
  copyNodesToClipboard, pageImageSources, pasteClipboard, removeNode, ROOT_ID, seedRootFrame, toPlainTree,
} from '@/lib/yjs/layout-store.ts'
import { setStaticBlockPlainText, staticBlockText } from '@/lib/tiptap/static-block-document.ts'

test('a pasted frame keeps its assets and text after the source page is deleted', async (t) => {
  const source = new Y.Doc()
  const destination = new Y.Doc()
  const reopened = new Y.Doc()
  t.after(() => {
    source.destroy()
    destination.destroy()
    reopened.destroy()
  })
  const blobs = new Map([
    ['local:source', new Blob(['image bytes'])],
    ['local:original', new Blob(['previous version'])],
  ])
  const copied: string[] = []
  const images = {
    async storeImage(blob: Blob) {
      blobs.set('local:destination', blob)
      return 'local:destination'
    },
    async deleteImage(src: string) {
      blobs.delete(src)
    },
  }
  seedRootFrame(source, {
    children: [{
      id: 'frame',
      kind: 'frame',
      children: [
        { id: 'image-a', kind: 'image', src: 'local:source', retainedSources: ['local:original'] },
        { id: 'image-b', kind: 'image', src: 'local:source' },
        { id: 'remote', kind: 'image', src: '/legacy.png' },
        { id: 'text', kind: 'text' },
      ],
    }],
  })
  setStaticBlockPlainText(source.getXmlFragment(blockFragmentName('text')), 'Copied text')

  await copyNodesToClipboard(source, ['frame'], {
    async readImage(src) {
      const blob = blobs.get(src)
      assert.ok(blob)
      copied.push(src)
      return blob
    },
  })
  const [pastedId] = await pasteClipboard(destination, ROOT_ID, { images })
  assert.ok(pastedId)
  await copyNodesToClipboard(source, [])
  await deletePageResources('source', {
    loadImageSources: async () => pageImageSources(source),
    loadProtectedImageSources: async () => pageImageSources(destination),
    deleteImage: images.deleteImage,
    deleteLocalPage: async () => source.destroy(),
  })

  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(destination))
  const tree = toPlainTree(reopened)
  assert.ok(tree)
  const pastedImages = collectByKind(tree, 'image')
  assert.deepEqual(copied, ['local:source'])
  assert.deepEqual(pastedImages.map(({ src }) => src), ['local:destination', 'local:destination', '/legacy.png'])
  assert.deepEqual(pastedImages[0].retainedSources, [])
  assert.equal(blobs.has('local:source'), false)
  assert.equal(await blobs.get(pastedImages[0].src!)?.text(), 'image bytes')
  const [text] = collectByKind(tree, 'text')
  assert.equal(staticBlockText(reopened.getXmlFragment(blockFragmentName(text.id))), 'Copied text')
})

test('a partial image copy failure leaves the destination and its storage untouched', async (t) => {
  const source = new Y.Doc()
  const destination = new Y.Doc()
  t.after(() => {
    source.destroy()
    destination.destroy()
  })
  seedRootFrame(source, {
    children: [
      { id: 'first', kind: 'image', src: 'local:first' },
      { id: 'missing', kind: 'image', src: 'local:missing' },
    ],
  })
  await copyNodesToClipboard(source, ['first', 'missing'], { readImage: async (src) => new Blob([src]) })
  const assets = new Set(['local:first'])

  await assert.rejects(pasteClipboard(destination, ROOT_ID, {
    images: {
      async storeImage(blob) {
        if (!assets.has(await blob.text())) throw new Error('Image unavailable')
        assets.add('local:copy')
        return 'local:copy'
      },
      async deleteImage(src) {
        assets.delete(src)
      },
    },
  }), /Image unavailable/)

  assert.equal(toPlainTree(destination), null)
  assert.deepEqual([...assets], ['local:first'])
})

test('a destination that becomes unavailable during paste releases the copied image', async (t) => {
  const source = new Y.Doc()
  const destination = new Y.Doc()
  t.after(() => {
    source.destroy()
    destination.destroy()
  })
  seedRootFrame(source, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  await copyNodesToClipboard(source, ['image'], { readImage: async () => new Blob(['image']) })
  const deleted: string[] = []
  let destinationAvailable = true

  await assert.rejects(pasteClipboard(destination, ROOT_ID, {
    canCommit: () => destinationAvailable,
    images: {
      async storeImage() {
        destinationAvailable = false
        return 'local:copy'
      },
      async deleteImage(src) {
        deleted.push(src)
      },
    },
  }), /destination page/)

  assert.equal(toPlainTree(destination), null)
  assert.deepEqual(deleted, ['local:copy'])
})

test('paste skips image writes if the page or frame is gone when copying starts', async (t) => {
  const source = new Y.Doc()
  const destination = new Y.Doc()
  t.after(() => {
    source.destroy()
    destination.destroy()
  })
  seedRootFrame(source, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  await copyNodesToClipboard(source, ['image'], { readImage: async () => new Blob(['image']) })
  const images = {
    async storeImage() { assert.fail('An unavailable destination must not save any images') },
    async deleteImage() { assert.fail('There should be no images to release') },
  }
  await assert.rejects(pasteClipboard(destination, 'missing-frame', { images }), /destination frame/)

  const { promise: releaseCleanup, resolve: finishCleanup } = Promise.withResolvers<void>()
  const cleanup = withImageStorageLock(() => releaseCleanup)
  let available = true
  const paste = pasteClipboard(destination, ROOT_ID, { images, canCommit: () => available })
  available = false
  finishCleanup()
  await Promise.all([cleanup, assert.rejects(paste, /destination page/)])
  assert.equal(toPlainTree(destination), null)
})

test('paste reports both the copy failure and a failure to delete the unused image', async (t) => {
  const source = new Y.Doc()
  const destination = new Y.Doc()
  t.after(() => {
    source.destroy()
    destination.destroy()
  })
  seedRootFrame(source, {
    children: [
      { id: 'first', kind: 'image', src: 'local:first' },
      { id: 'second', kind: 'image', src: 'local:second' },
    ],
  })
  await copyNodesToClipboard(source, ['first', 'second'], { readImage: async (src) => new Blob([src]) })
  const writeError = new Error('Could not save the second image')
  const cleanupError = new Error('Could not delete the first copy')
  const released: string[] = []

  await assert.rejects(pasteClipboard(destination, ROOT_ID, {
    images: {
      async storeImage(blob) {
        if (await blob.text() === 'local:second') throw writeError
        return 'local:copy'
      },
      async deleteImage(src) {
        released.push(src)
        throw cleanupError
      },
    },
  }), (error) => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [writeError, cleanupError])
    return true
  })

  assert.equal(toPlainTree(destination), null)
  assert.deepEqual(released, ['local:copy'])
})

test('pasting on the same page keeps the existing local image reference', async (t) => {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  await copyNodesToClipboard(doc, ['image'], { readImage: async () => new Blob(['image']) })

  // This path works without a browser blob store because the page owns the image.
  const [id] = await pasteClipboard(doc, ROOT_ID)
  const tree = toPlainTree(doc)
  assert.ok(tree)
  assert.notEqual(id, 'image')
  assert.deepEqual(collectByKind(tree, 'image').map(({ src }) => src), ['local:source', 'local:source'])
})

test('an immediate paste waits for the clipboard snapshot and the accepted cut', async (t) => {
  const doc = new Y.Doc()
  t.after(async () => {
    await copyNodesToClipboard(doc, [])
    doc.destroy()
  })
  seedRootFrame(doc, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  const read = Promise.withResolvers<Blob>()
  const cut = copyNodesToClipboard(doc, ['image'], {
    clipboardId: 'cut',
    readImage: () => read.promise,
    onCopied: () => removeNode(doc, 'image'),
  })
  const paste = pasteClipboard(doc, ROOT_ID, { clipboardId: 'cut' })
  assert.deepEqual(await pasteClipboard(doc, ROOT_ID, { clipboardId: 'older-copy' }), [])
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['image'])

  read.resolve(new Blob(['image']))
  assert.equal(await cut, true)
  const [pasted] = await paste
  assert.notEqual(pasted, 'image')
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), [pasted])
})

test('a missing image does not cut the source or overwrite the last successful copy', async (t) => {
  const doc = new Y.Doc()
  t.after(async () => {
    await copyNodesToClipboard(doc, [])
    doc.destroy()
  })
  seedRootFrame(doc, { children: [
    { id: 'text', kind: 'text' },
    { id: 'image', kind: 'image', src: 'local:missing' },
  ] })
  await copyNodesToClipboard(doc, ['text'])
  await assert.rejects(copyNodesToClipboard(doc, ['image'], {
    async readImage() { throw new Error('Image unavailable') },
    onCopied: () => removeNode(doc, 'image'),
  }), /Image unavailable/)
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['text', 'image'])

  const [pasted] = await pasteClipboard(doc, ROOT_ID)
  assert.equal(toPlainTree(doc)?.children?.find(({ id }) => id === pasted)?.kind, 'text')
})
