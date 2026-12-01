import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { ROOT_ID, toPlainTree, updateNodeLabel } from '@/lib/yjs/layout-store.ts'
import { createLayoutTreeCache } from '@/lib/yjs/layout-tree-cache.ts'

function createPage(t: TestContext) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  const { promise: synced, resolve: finishLoading } = Promise.withResolvers<void>()
  return { doc, synced, finishLoading }
}

test('preloading shares a pending load and keeps snapshots separate for each page', async (t) => {
  const first = createPage(t)
  const second = createPage(t)
  const pageForId = (id: string) => id === 'first' ? first : second
  const loadPage = t.mock.fn(pageForId)
  const initialized: string[] = []
  const cache = createLayoutTreeCache({
    loadPage,
    initializeHistory(id) {
      assert.equal(toPlainTree(pageForId(id).doc)?.id, ROOT_ID)
      initialized.push(id)
    },
  })
  const firstStore = cache.getLayoutTreeStore('first')
  const secondStore = cache.getLayoutTreeStore('second')

  const firstPreload = cache.preloadLayoutTree('first')
  assert.equal(cache.preloadLayoutTree('first'), firstPreload)
  assert.equal(cache.getLayoutTreeStore('first'), firstStore)
  assert.equal(loadPage.mock.callCount(), 1)

  second.finishLoading()
  await cache.preloadLayoutTree('second')
  assert.equal(firstStore.getSnapshot(), null)
  assert.deepEqual(initialized, ['second'])
  const secondSnapshot = secondStore.getSnapshot()
  assert.equal(secondSnapshot?.id, ROOT_ID)

  first.finishLoading()
  await firstPreload
  assert.equal(loadPage.mock.callCount(), 2)
  assert.deepEqual(initialized, ['second', 'first'])
  assert.equal(firstStore.getSnapshot()?.id, ROOT_ID)
  assert.notEqual(firstStore.getSnapshot(), secondSnapshot)
  assert.equal(secondStore.getSnapshot(), secondSnapshot)
})

test('the cache refreshes after re-subscribing and invalidation detaches observers', async (t) => {
  const page = createPage(t)
  const cache = createLayoutTreeCache({ loadPage: () => page, initializeHistory() {} })
  page.finishLoading()
  await cache.preloadLayoutTree('page')
  const store = cache.getLayoutTreeStore('page')
  const listener = t.mock.fn()

  const unsubscribe = store.subscribe(listener)
  const snapshot = store.getSnapshot()
  const unsubscribeSecond = store.subscribe(() => undefined)
  assert.equal(store.getSnapshot(), snapshot)
  unsubscribeSecond()
  updateNodeLabel(page.doc, ROOT_ID, 'First label')
  assert.equal(store.getSnapshot()?.label, 'First label')
  assert.equal(listener.mock.callCount(), 1)

  unsubscribe()
  updateNodeLabel(page.doc, ROOT_ID, 'While away')
  assert.equal(listener.mock.callCount(), 1)
  store.subscribe(listener)
  assert.equal(store.getSnapshot()?.label, 'While away')

  cache.clearLayoutTreeCache('page')
  updateNodeLabel(page.doc, ROOT_ID, 'After invalidation')
  assert.equal(listener.mock.callCount(), 1)
  assert.equal(store.getSnapshot(), null)
  assert.notEqual(cache.getLayoutTreeStore('page'), store)
  await cache.preloadLayoutTree('page')
  assert.equal(cache.getLayoutTreeStore('page').getSnapshot()?.label, 'After invalidation')
})

test('invalidating a pending preload keeps it from publishing a snapshot or starting history', async (t) => {
  const page = createPage(t)
  const initializeHistory = t.mock.fn()
  const cache = createLayoutTreeCache({ loadPage: () => page, initializeHistory })
  const store = cache.getLayoutTreeStore('page')
  const listener = t.mock.fn()
  store.subscribe(listener)
  const preload = cache.preloadLayoutTree('page')

  cache.clearLayoutTreeCache('page')
  page.finishLoading()
  await preload

  assert.equal(toPlainTree(page.doc), null)
  assert.equal(store.getSnapshot(), null)
  assert.equal(initializeHistory.mock.callCount(), 0)
  assert.equal(listener.mock.callCount(), 0)
})
