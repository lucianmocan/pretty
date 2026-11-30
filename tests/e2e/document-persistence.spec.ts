import { expect, test, type Page } from 'playwright/test'

async function openBlankDocument(page: Page) {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'New document', exact: true }).click()
  const templates = page.getByRole('dialog', { name: 'New document' })
  await templates.getByRole('button', { name: /^Blank\b/ }).click()
  await expect(page).toHaveURL(/\/doc\/[^/?]+$/)
}

test('a document created in the dashboard keeps its text after reload', async ({ page }) => {
  await openBlankDocument(page)

  const toolbar = page.locator('.scripture-canvas-toolbar')
  await toolbar.getByRole('button', { name: 'Add text block', exact: true }).click()
  const textBlock = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-text-editor')
  await expect(textBlock).toBeFocused()

  const text = 'This document keeps its text after a reload.'
  await page.keyboard.insertText(text)
  await expect(textBlock).toHaveText(text)
  await expect(page.locator('.scripture-save-status')).toHaveText('Saved')

  await page.reload()
  await expect(textBlock).toBeVisible()
  await expect(textBlock).toHaveText(text)
})

async function storedImageKeys(page: Page) {
  return page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(({ name }) => name === 'scripture-images')) return []
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('scripture-images')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      return await new Promise<IDBValidKey[]>((resolve, reject) => {
        const keys = database.transaction('images', 'readonly').objectStore('images').getAllKeys()
        keys.onsuccess = () => resolve(keys.result)
        keys.onerror = () => reject(keys.error)
      })
    } finally {
      database.close()
    }
  })
}

async function pageDatabases(page: Page) {
  return page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name))
}

const bluePixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOwKT37HwAE7QJ+g6UTqgAAAABJRU5ErkJggg==',
  'base64',
)
const redPixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO44WH8HwAFogJT0ubb5AAAAABJRU5ErkJggg==',
  'base64',
)

async function uploadImage(page: Page, name: string, buffer: Buffer) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Add image or PDF', exact: true }).click(),
  ])
  await chooser.setFiles({ name: `${name}.png`, mimeType: 'image/png', buffer })
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const image = canvas.getByRole('img', { name, exact: true })
  await expect(image).toBeVisible()
  await expect(image).toHaveJSProperty('naturalWidth', 1)
  await expect(page.locator('.scripture-save-status')).toHaveText('Saved')
}

test('deleting a page removes its saved data and image and preserves the other page', async ({ page }) => {
  await openBlankDocument(page)
  await uploadImage(page, 'Keep this image', bluePixel)
  const keptImages = await storedImageKeys(page)
  expect(keptImages).toHaveLength(1)

  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  const firstPageId = await pages.locator('[data-page-id]').getAttribute('data-page-id')
  expect(firstPageId).toBeTruthy()
  await pages.getByRole('button', { name: 'Add page', exact: true }).click()
  const secondPageActions = page.getByRole('button', { name: 'Page 2 actions', exact: true })
  const secondPage = pages.locator('[data-page-id]').filter({ has: secondPageActions })
  const secondPageId = await secondPage.getAttribute('data-page-id')
  expect(secondPageId).toBeTruthy()
  await expect(secondPage).toHaveClass(/\bis-active\b/)
  await uploadImage(page, 'Remove this image', redPixel)

  const bothImages = await storedImageKeys(page)
  expect(bothImages).toHaveLength(2)
  expect(bothImages).toEqual(expect.arrayContaining(keptImages))
  const firstDatabase = `scripture:${firstPageId}`
  const secondDatabase = `scripture:${secondPageId}`
  expect(await pageDatabases(page)).toEqual(expect.arrayContaining([firstDatabase, secondDatabase]))

  const deletion = page.getByRole('alertdialog', { name: 'Delete this page?' })
  await secondPageActions.click()
  await page.getByRole('menuitem', { name: 'Delete page', exact: true }).click()
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(secondPage).toBeVisible()
  expect(await storedImageKeys(page)).toEqual(bothImages)
  expect(await pageDatabases(page)).toContain(secondDatabase)

  await secondPageActions.click()
  await page.getByRole('menuitem', { name: 'Delete page', exact: true }).click()
  await deletion.getByRole('button', { name: 'Delete page', exact: true }).click()
  await expect(secondPage).toHaveCount(0)
  await expect.poll(() => pageDatabases(page)).not.toContain(secondDatabase)
  await expect.poll(() => storedImageKeys(page)).toEqual(keptImages)

  await page.reload()
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const keptImage = canvas.getByRole('img', { name: 'Keep this image', exact: true })
  await expect(keptImage).toBeVisible()
  await expect(keptImage).toHaveJSProperty('naturalWidth', 1)
  await expect(pages.locator('[data-page-id]')).toHaveCount(1)
  expect(await pageDatabases(page)).toContain(firstDatabase)
  expect(await pageDatabases(page)).not.toContain(secondDatabase)
  expect(await storedImageKeys(page)).toEqual(keptImages)
})

test('page deletion and image uploads continue while thumbnail storage is stalled', async ({ page }) => {
  await page.addInitScript(() => {
    const openDatabase = indexedDB.open.bind(indexedDB)
    indexedDB.open = (name, version) => {
      const request = openDatabase(name, version)
      if (name === 'scripture-preview-cache') {
        request.addEventListener('success', (event) => {
          // Leave the thumbnail cache's open promise pending without affecting other databases.
          event.stopImmediatePropagation()
          request.result.close()
        })
      }
      return request
    }
  })
  await openBlankDocument(page)

  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  await pages.getByRole('button', { name: 'Add page', exact: true }).click()
  const actions = page.getByRole('button', { name: 'Page 2 actions', exact: true })
  const secondPage = pages.locator('[data-page-id]').filter({ has: actions })
  const pageId = await secondPage.getAttribute('data-page-id')
  expect(pageId).toBeTruthy()
  const database = `scripture:${pageId}`
  await expect.poll(() => pageDatabases(page)).toContain(database)

  await actions.click()
  await page.getByRole('menuitem', { name: 'Delete page', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Delete this page?' })
    .getByRole('button', { name: 'Delete page', exact: true }).click()
  await expect(secondPage).toHaveCount(0)
  await expect.poll(() => pageDatabases(page)).not.toContain(database)
  await expect.poll(() => page.evaluate(() => {
    return JSON.parse(localStorage.getItem('scripture:documents') ?? '{}').pendingPageDeletions
  }), { message: 'The page deletion queue should clear while thumbnail storage is stalled' }).toEqual([])

  await uploadImage(page, 'Image added after deletion', bluePixel)
  expect(await storedImageKeys(page)).toHaveLength(1)
})
