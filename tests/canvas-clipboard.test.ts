import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import { collectByKind } from '../lib/layout/tree-utils.ts'
import { blockFragmentName } from '../lib/yjs/doc-store.ts'
import { copyNodesToClipboard, pageImageSources, pasteClipboard, ROOT_ID, seedRootFrame, toPlainTree } from '../lib/yjs/layout-store.ts'
import { setStaticBlockPlainText, staticBlockText } from '../lib/tiptap/static-block-document.ts'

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
    async duplicateImage(src: string) {
      const blob = blobs.get(src)
      assert.ok(blob)
      copied.push(src)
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

  copyNodesToClipboard(source, ['frame'])
  const [pastedId] = await pasteClipboard(destination, ROOT_ID, { images })
  assert.ok(pastedId)
  copyNodesToClipboard(source, [])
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
  copyNodesToClipboard(source, ['first', 'missing'])
  const assets = new Set(['local:first'])

  await assert.rejects(pasteClipboard(destination, ROOT_ID, {
    images: {
      async duplicateImage(src) {
        if (!assets.has(src)) throw new Error('Image unavailable')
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
  copyNodesToClipboard(source, ['image'])
  const deleted: string[] = []
  let destinationAvailable = true

  await assert.rejects(pasteClipboard(destination, ROOT_ID, {
    canCommit: () => destinationAvailable,
    images: {
      async duplicateImage() {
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

test('pasting on the same page keeps the existing local image reference', async (t) => {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children: [{ id: 'image', kind: 'image', src: 'local:source' }] })
  copyNodesToClipboard(doc, ['image'])

  // This path works without a browser blob store because the page owns the image.
  const [id] = await pasteClipboard(doc, ROOT_ID)
  const tree = toPlainTree(doc)
  assert.ok(tree)
  assert.notEqual(id, 'image')
  assert.deepEqual(collectByKind(tree, 'image').map(({ src }) => src), ['local:source', 'local:source'])
})
