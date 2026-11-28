import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { deletePageResources } from '../lib/documents/delete-resources.ts'
import { collectLocalImageSources } from '../lib/images/image-sources.ts'
import { pageImageSources, removeNode, seedRootFrame } from '../lib/yjs/layout-store.ts'

test('page cleanup removes unique images before local IndexedDB', async () => {
  const calls: string[] = []
  await deletePageResources('page-1', {
    async loadImageSources(pageId) {
      calls.push(`load:${pageId}`)
      return collectLocalImageSources([{
        id: 'root',
        kind: 'frame',
        children: [
          { id: 'a', kind: 'image', src: 'local:one' },
          { id: 'b', kind: 'frame', children: [{ id: 'c', kind: 'image', src: 'local:one' }] },
          { id: 'd', kind: 'image', src: 'local:two', retainedSources: ['local:old'] },
        ],
      }])
    },
    loadProtectedImageSources: async () => new Set(),
    async deleteImage(src) {
      calls.push(`image:${src}`)
    },
    async deleteLocalPage(pageId) {
      calls.push(`local:${pageId}`)
    },
  })

  assert.deepEqual(calls, [
    'load:page-1',
    'image:local:one',
    'image:local:two',
    'image:local:old',
    'local:page-1',
  ])
})

test('page cleanup keeps local page data when image cleanup fails', async () => {
  const calls: string[] = []
  await assert.rejects(
    deletePageResources('page-1', {
      loadImageSources: async () => new Set(['local:one']),
      loadProtectedImageSources: async () => new Set(),
      async deleteImage() {
        calls.push('image')
        throw new Error('could not delete image')
      },
      async deleteLocalPage() {
        calls.push('local')
      },
    }),
    /could not delete image/
  )
  assert.deepEqual(calls, ['image'])
})

test('page cleanup skips blobs referenced by a legacy page or its history', async (t) => {
  const source = new Y.Doc()
  const legacyPage = new Y.Doc()
  t.after(() => {
    source.destroy()
    legacyPage.destroy()
  })
  seedRootFrame(source, {
    children: [
      { id: 'shared', kind: 'image', src: 'local:shared' },
      { id: 'history', kind: 'image', src: 'local:history' },
      { id: 'exclusive', kind: 'image', src: 'local:exclusive' },
    ],
  })
  seedRootFrame(legacyPage, {
    children: [
      { id: 'legacy-image', kind: 'image', src: 'local:shared' },
      { id: 'history', kind: 'image', src: 'local:history' },
    ],
  })
  removeNode(legacyPage, 'history')

  const deleted: string[] = []
  await deletePageResources('page-1', {
    loadImageSources: async () => pageImageSources(source),
    loadProtectedImageSources: async () => pageImageSources(legacyPage),
    async deleteImage(src) {
      deleted.push(src)
    },
    async deleteLocalPage() {},
  })
  assert.deepEqual(deleted, ['local:exclusive'])
})
