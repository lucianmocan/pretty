import { expect, test, type Page } from 'playwright/test'
import * as Y from 'yjs'

const laterPage = 'scripture:audit-page-19-2'
const resultPreview = 'scripture:audit-page-19-0'
const secondPage = 'scripture:audit-page-0-1'
const phrase = 'Cerulean lighthouse ledger'

interface PageHandle {
  number: number
  name: string
}

interface StorageProbe {
  opened: PageHandle[]
  live: PageHandle[]
  peak: number
  reading: string[]
  failed: string[]
}

type ProbeWindow = Window & {
  storageProbe: () => StorageProbe
  holdPageUpdates: (name: string) => Promise<void>
  releasePageUpdates: () => void
}

function readProbe(page: Page) {
  return page.evaluate(() => (window as ProbeWindow).storageProbe())
}

async function prepareLibrary(page: Page, failRead?: string) {
  await page.setViewportSize({ width: 390, height: 600 })
  await page.addInitScript((failedDatabase) => {
    if (location.pathname !== '/dashboard') return
    const opened: PageHandle[] = []
    const live = new Map<IDBDatabase, PageHandle>()
    const reading: string[] = []
    const failed: string[] = []
    let peak = 0
    let holding = false
    const { open } = IDBFactory.prototype
    const { close } = IDBDatabase.prototype
    const { getAll } = IDBObjectStore.prototype

    IDBFactory.prototype.open = function (name, version?) {
      const request = open.call(this, name, version)
      if (name.startsWith('scripture:audit-page-')) {
        request.addEventListener('success', () => {
          const handle = { number: opened.length + 1, name }
          opened.push(handle)
          live.set(request.result, handle)
          peak = Math.max(peak, live.size)
        })
      }
      return request
    }
    IDBDatabase.prototype.close = function () {
      live.delete(this)
      close.call(this)
    }
    IDBObjectStore.prototype.getAll = function (query?, count?) {
      const request = getAll.call(this, query, count)
      const { db, mode } = this.transaction
      if (mode === 'readonly' && db.name.startsWith('scripture:audit-page-') && this.name === 'updates') {
        reading.push(db.name)
        if (db.name === failedDatabase) {
          failed.push(db.name)
          this.transaction.abort()
        }
      }
      return request
    }

    const probe = window as ProbeWindow
    probe.storageProbe = () => ({ opened, live: [...live.values()], peak, reading, failed })
    probe.releasePageUpdates = () => { holding = false }
    // Hold a real write transaction to queue a reader on the same store.
    // The test's own connection is kept out of the application counts.
    probe.holdPageUpdates = (name) => new Promise<void>((resolve, reject) => {
      holding = true
      const request = open.call(indexedDB, name)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const transaction = db.transaction('updates', 'readwrite')
        const store = transaction.objectStore('updates')
        transaction.oncomplete = () => close.call(db)
        const keepAlive = () => {
          const read = store.get(1)
          read.onsuccess = () => {
            resolve()
            if (holding) keepAlive()
          }
        }
        keepAlive()
      }
    })
  }, failRead)

  const doc = new Y.Doc()
  const root = doc.getMap('layout')
  root.set('id', 'root')
  root.set('kind', 'frame')
  root.set('children', [{ id: 'audit-text', kind: 'text' }])
  const layout = Array.from(Y.encodeStateAsUpdate(doc))
  const version = Y.encodeStateVector(doc)
  const paragraph = new Y.XmlElement('paragraph')
  const text = new Y.XmlText()
  text.insert(0, phrase)
  paragraph.insert(0, [text])
  doc.getXmlFragment('block:audit-text').insert(0, [paragraph])
  const edit = Array.from(Y.encodeStateAsUpdate(doc, version))
  doc.destroy()

  await page.goto('/')
  await page.evaluate(async ({ laterPage, updates }) => {
    const documents = Array.from({ length: 20 }, (_, index) => ({
      id: `audit-doc-${index}`,
      name: `Audit document ${index}`,
      pageIds: Array.from({ length: 3 }, (_, pageIndex) => `audit-page-${index}-${pageIndex}`),
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
    }))
    await Promise.all(documents.flatMap(({ pageIds }) => pageIds).map((id) => new Promise<void>((resolve, reject) => {
      const name = `scripture:${id}`
      const request = indexedDB.open(name)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('updates', { autoIncrement: true })
        request.result.createObjectStore('custom')
        if (name === laterPage) for (const update of updates) store.add(Uint8Array.from(update))
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
    })))
    localStorage.setItem('scripture:documents', JSON.stringify(documents))
  }, { laterPage, updates: [layout, edit] })
  await page.goto('/dashboard')
  const library = page.getByRole('region', { name: 'Document library' })
  await expect(library.getByRole('status')).toHaveText('20 documents')
  await expect(library.locator('.scripture-doc-card-preview [data-export-page-id="audit-page-2-0"][data-export-ready="true"]')).toHaveCount(1)
  const before = await readProbe(page)
  expect(before.live).toHaveLength(3)
  return { before, library, search: page.getByRole('searchbox', { name: 'Search documents' }) }
}

test('dashboard releases search-only database handles after finding text on the last page', async ({ page }) => {
  const { before, library, search } = await prepareLibrary(page)
  await search.fill(phrase)
  await expect(library.getByRole('status')).toHaveText('1 match', { timeout: 15_000 })
  await expect(library.getByRole('link', { name: 'Audit document 19', exact: true })).toBeVisible()
  await expect(library.locator('.scripture-doc-card-preview [data-export-ready="true"]')).toHaveCount(1)
  const after = await readProbe(page)
  console.log(JSON.stringify({ scenario: 'search completed', pagesRead: new Set(after.opened.map(({ name }) => name)).size, before: before.live.length, peak: after.peak, after: after.live.length }))
  expect(new Set(after.opened.map(({ name }) => name)).size).toBe(60)
  expect(after.live.filter(({ name }) => name !== resultPreview)).toEqual(before.live)
  expect(after.live.filter(({ name }) => name === resultPreview)).toHaveLength(1)
  expect(after.peak).toBeLessThanOrEqual(before.live.length + 2)
})

test('clearing dashboard search closes the reader while its query is queued', async ({ page }) => {
  const { before, library, search } = await prepareLibrary(page)
  await page.evaluate((name) => (window as ProbeWindow).holdPageUpdates(name), secondPage)
  try {
    await search.fill('cancel this search')
    await expect.poll(async () => (await readProbe(page)).reading).toContain(secondPage)
    const during = await readProbe(page)
    expect(during.live).toHaveLength(before.live.length + 1)
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(library.getByRole('status')).toHaveText('20 documents')
    await expect.poll(async () => (await readProbe(page)).live).toEqual(before.live)
    const after = await readProbe(page)
    expect(after.opened).toEqual(during.opened)
    console.log(JSON.stringify({ scenario: 'search cancelled', before: before.live.length, during: during.live.length, after: after.live.length }))
  } finally {
    await page.evaluate(() => (window as ProbeWindow).releasePageUpdates())
  }
})

test('dashboard releases a failed page read and still finds later documents', async ({ page }) => {
  const { before, library, search } = await prepareLibrary(page, secondPage)
  await search.fill(phrase)
  await expect(library.getByRole('status')).toContainText('Some document content couldn’t be searched.')
  await expect(library.getByRole('status')).toContainText('1 match')
  await expect(library.locator('.scripture-doc-card-preview [data-export-ready="true"]')).toHaveCount(1)
  const after = await readProbe(page)
  expect(after.failed).toEqual([secondPage])
  expect(after.live.filter(({ name }) => name !== resultPreview)).toEqual(before.live)
  console.log(JSON.stringify({ scenario: 'page read failed', before: before.live.length, peak: after.peak, after: after.live.length }))
})

test('a preview acquired during dashboard search keeps its own usable connection', async ({ page }) => {
  const { before, library, search } = await prepareLibrary(page)
  await page.evaluate((name) => (window as ProbeWindow).holdPageUpdates(name), resultPreview)
  try {
    await search.fill(phrase)
    await expect.poll(async () => (await readProbe(page)).reading).toContain(resultPreview)
    const [reader] = (await readProbe(page)).live.filter(({ name }) => name === resultPreview)
    expect(reader).toBeDefined()
    await search.fill('Audit document 19')
    const previewHandles = async () => (await readProbe(page)).live.filter(({ name }) => name === resultPreview)
    await expect.poll(previewHandles).toHaveLength(2)
    const [, shared] = await previewHandles()
    await page.evaluate(() => (window as ProbeWindow).releasePageUpdates())
    await expect(library.getByRole('status')).toHaveText('1 match')
    await expect(library.locator('.scripture-doc-card-preview [data-export-ready="true"]')).toHaveCount(1)
    expect(await previewHandles()).toEqual([shared])

    await library.getByRole('link', { name: 'Audit document 19', exact: true }).click()
    await expect(page).toHaveURL(/\/doc\/audit-doc-19$/)
    await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add text block', exact: true }).click()
    await page.keyboard.insertText('Shared page still editable')
    await expect(page.locator('.scripture-save-status')).toHaveText('Saved')
    await expect(page.locator('.scripture-text-editor')).toContainText('Shared page still editable')
    expect(await previewHandles()).toEqual([shared])
    const after = await readProbe(page)
    console.log(JSON.stringify({ scenario: 'overlapping preview and search', before: before.live.length, peak: after.peak, handlesForSharedPage: (await previewHandles()).length }))
  } finally {
    await page.evaluate(() => (window as ProbeWindow).releasePageUpdates())
  }

  await page.reload()
  await expect(page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-text-editor')).toContainText('Shared page still editable')
})
