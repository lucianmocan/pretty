import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import { duplicatePage } from '../lib/documents/duplicate-page.ts'
import { withImageStorageLock } from '../lib/images/image-storage-lock.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types.ts'
import { setStaticBlockPlainText, staticBlockText } from '../lib/tiptap/static-block-document.ts'
import { blockFragmentName } from '../lib/yjs/doc-store.ts'
import { pageImageSources, seedRootFrame, toPlainTree, updateImageProps } from '../lib/yjs/layout-store.ts'

function createPage(t: TestContext, children: LayoutNode[] = []) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  if (children.length > 0) seedRootFrame(doc, { children })
  return doc
}

function imageStorage(blobs: Map<string, Blob>) {
  let nextCopy = 1
  return {
    async readImage(src: string) {
      const blob = blobs.get(src)
      if (!blob) throw new Error('Source image is missing')
      return blob
    },
    storage: {
      async storeImage(blob: Blob) {
        const copy = `local:copy-${nextCopy++}`
        blobs.set(copy, blob)
        return copy
      },
      async deleteImage(src: string) { blobs.delete(src) },
    },
  }
}

test('page duplication uses the same snapshot for layout, text, and images', async (t) => {
  const source = createPage(t, [
    { id: 'image', kind: 'image', src: 'local:original', retainedSources: ['local:retired'] },
    { id: 'same-image', kind: 'image', src: 'local:original' },
    { id: 'legacy', kind: 'image', src: '/legacy.png' },
    { id: 'text', kind: 'text' },
  ])
  const destination = createPage(t)
  const textFragment = blockFragmentName('text')
  setStaticBlockPlainText(source.getXmlFragment(textFragment), 'Before duplication')
  const blobs = new Map(['original', 'retired', 'replacement'].map((name) => [`local:${name}`, new Blob([name])]))
  const images = imageStorage(blobs)
  const loading = Promise.withResolvers<string>()
  const destinationReady = Promise.withResolvers<void>()
  const duplication = duplicatePage('document', 'source', {
    async loadPage(id) {
      if (id === 'source') return source
      loading.resolve(id)
      await destinationReady.promise
      return destination
    },
    async publishPage(docId, sourceId, id) {
      assert.equal(docId, 'document')
      assert.equal(sourceId, 'source')
      assert.equal(id, await loading.promise)
      assert.deepEqual([...pageImageSources(destination)], ['local:copy-1'])
    },
    async deleteLocalPage() { assert.fail('The duplicate should succeed') },
    images,
  })

  const destinationId = await loading.promise
  updateImageProps(source, 'image', { src: 'local:replacement' })
  seedRootFrame(source, { children: [{ id: 'later-image', kind: 'image', src: 'local:replacement' }] })
  setStaticBlockPlainText(source.getXmlFragment(textFragment), 'Changed during duplication')
  destinationReady.resolve()
  assert.equal(await duplication, destinationId)

  await deletePageResources('source', {
    loadImageSources: async () => pageImageSources(source),
    loadProtectedImageSources: async () => pageImageSources(destination),
    deleteImage: images.storage.deleteImage,
    deleteLocalPage: async () => source.destroy(),
  })
  const reopened = createPage(t)
  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(destination))
  const tree = toPlainTree(reopened)!
  assert.equal(findNode(tree, 'image')?.src, 'local:copy-1')
  assert.equal(findNode(tree, 'same-image')?.src, 'local:copy-1')
  assert.equal(findNode(tree, 'legacy')?.src, '/legacy.png')
  assert.equal(findNode(tree, 'later-image'), null)
  assert.equal(staticBlockText(reopened.getXmlFragment(textFragment)), 'Before duplication')
  assert.deepEqual([...blobs.keys()], ['local:copy-1'])
  assert.equal(await blobs.get('local:copy-1')?.text(), 'original')
})

test('page cleanup waits while duplication is reading the source image', async (t) => {
  const source = createPage(t, [{ id: 'image', kind: 'image', src: 'local:original' }])
  const destination = createPage(t)
  const blobs = new Map([['local:original', new Blob(['pixels'])]])
  const images = imageStorage(blobs)
  const reading = Promise.withResolvers<void>()
  const continueReading = Promise.withResolvers<void>()
  const duplication = duplicatePage('document', 'source', {
    loadPage: async (id) => id === 'source' ? source : destination,
    publishPage: async () => undefined,
    deleteLocalPage: async () => destination.destroy(),
    images: {
      ...images,
      async readImage(src) {
        reading.resolve()
        await continueReading.promise
        return images.readImage(src)
      },
    },
  })
  await reading.promise
  let cleanupStarted = false
  const cleanup = withImageStorageLock(async () => {
    cleanupStarted = true
    await images.storage.deleteImage('local:original')
  })
  await new Promise<void>((resolve) => setImmediate(resolve))
  const readWasProtected = !cleanupStarted
  continueReading.resolve()
  const [result] = await Promise.allSettled([duplication, cleanup])

  assert.equal(readWasProtected, true)
  assert.equal(result.status, 'fulfilled')
  assert.deepEqual([...blobs.keys()], ['local:copy-1'])
  assert.deepEqual([...pageImageSources(destination)], ['local:copy-1'])
})

test('a failed page publication releases the staged page and image', async (t) => {
  const source = createPage(t, [{ id: 'image', kind: 'image', src: 'local:original' }])
  const destination = createPage(t)
  const blobs = new Map([['local:original', new Blob(['pixels'])]])
  let stagedPageId: string | undefined
  const cleaned: string[] = []

  await assert.rejects(duplicatePage('document', 'source', {
    async loadPage(id) {
      if (id === 'source') return source
      stagedPageId = id
      return destination
    },
    async publishPage(_docId, _sourceId, id) {
      assert.equal(id, stagedPageId)
      assert.deepEqual([...pageImageSources(destination)], ['local:copy-1'])
      throw new Error('The page could not be published')
    },
    async deleteLocalPage(id) { cleaned.push(id) },
    images: imageStorage(blobs),
  }), /could not be published/)

  assert.ok(stagedPageId)
  assert.deepEqual(cleaned, [stagedPageId])
  assert.deepEqual([...blobs.keys()], ['local:original'])
  assert.equal(findNode(toPlainTree(source)!, 'image')?.src, 'local:original')
})
