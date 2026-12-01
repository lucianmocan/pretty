import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from 'playwright/test'
import { PDFDocument } from 'pdf-lib'

async function useExample(page: Page, label: string) {
  await page.getByRole('tab', { name: label, exact: true }).click()
  await page.getByRole('button', { name: 'Use this example', exact: true }).click()
  await expect(page).toHaveURL(/\/doc\/[a-f0-9-]+$/)
}

test('landing showcases design, presentations, and code with keyboard access on narrow screens', async ({ page }) => {
  for (const [width, height] of [[1440, 768], [1920, 900], [320, 800]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Make your ideas visible.' })).toBeVisible()
    const design = page.getByRole('tab', { name: 'Design board', exact: true })
    await expect(design).toHaveAttribute('aria-selected', 'true')
    await design.focus()

    const heights = []
    for (const [index, label] of ['Design board', 'Presentation', 'Code walkthrough'].entries()) {
      if (index > 0) await page.keyboard.press('ArrowRight')
      const tab = page.getByRole('tab', { name: label, exact: true })
      await expect(tab).toBeFocused()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      const panel = page.getByRole('tabpanel')
      const previews = panel.getByRole('img')
      await expect(previews).toHaveCount(3)
      await expect.poll(() => previews.evaluateAll((images) => images.every((image) => image instanceof HTMLImageElement && image.naturalWidth > 0))).toBeTruthy()
      const bounds = await previews.evaluateAll((images) => images.map((image) => image.getBoundingClientRect().toJSON()))
      for (const image of bounds) {
        expect(Math.abs(image.y - bounds[0].y)).toBeLessThan(1)
        expect(Math.abs(image.height - bounds[0].height)).toBeLessThan(1)
        expect(image.width / image.height).toBeCloseTo(16 / 9, 1)
      }
      heights.push(bounds[0].height)

      if (width > 680) {
        expect(bounds[2].right).toBeLessThanOrEqual(width)
        const action = await panel.getByRole('button', { name: 'Use this example' }).boundingBox()
        if (!action) throw new Error('Example button was missing')
        expect(action.y + action.height).toBeLessThanOrEqual(height)
      }
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }

  await page.getByRole('link', { name: 'Open workspace', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
})

test('landing opens editable design boards as independent copies and can still start a blank project', async ({ page }) => {
  await page.goto('/')
  await useExample(page, 'Design board')
  const firstCopy = page.url()
  await expect(page.getByRole('region', { name: 'Pages', exact: true }).locator('[data-page-id]')).toHaveCount(3)
  const name = page.getByRole('textbox', { name: 'Document name' })
  await expect(name).toHaveValue('Farfield Walking Club')
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const artwork = canvas.getByRole('img', { name: 'Clay-red sun over pine-green hills' })
  await expect(artwork).toBeVisible()
  await expect(canvas.getByText(/Take the/)).toBeVisible()
  await name.fill('My Walking Club')
  await name.press('Tab')
  await page.reload()
  await expect(name).toHaveValue('My Walking Club')
  await expect(artwork).toBeVisible()

  await page.goto('/')
  await useExample(page, 'Design board')
  expect(page.url()).not.toBe(firstCopy)
  await expect(name).toHaveValue('Farfield Walking Club')

  await page.goto('/')
  await page.getByRole('button', { name: 'Start a project', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Choose your starting point' })).toBeVisible()
})

test('the presentation example exports all three editable slides to a wide PDF', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('scripture:export-margin', '0'))
  await page.goto('/')
  await useExample(page, 'Presentation')
  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  await expect(pages.locator('[data-page-id]')).toHaveCount(3)
  await pages.getByRole('button', { name: /Agenda/ }).click()
  await expect(page.locator('.scripture-cached-canvas-page:not([hidden])').getByText('03 Pick one question.')).toBeVisible()

  await page.getByRole('tree', { name: 'Document layers' }).getByRole('button', { name: 'Canvas', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'PDF', exact: true }).click(),
  ])
  const downloadPath = await download.path()
  const deck = await PDFDocument.load(await readFile(downloadPath))
  expect(deck.getPages().map((slide) => slide.getSize())).toEqual([
    { width: 960, height: 540 },
    { width: 960, height: 540 },
    { width: 960, height: 540 },
  ])
})

test('a failed example save removes the staged pages and artwork so it can be retried', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'scripture:documents' && document.documentElement.dataset.rejectExample) {
        throw new DOMException('Could not save the example', 'QuotaExceededError')
      }
      setItem.call(this, key, value)
    }
  })
  await page.goto('/')
  await page.evaluate(() => { document.documentElement.dataset.rejectExample = 'true' })
  await page.getByRole('button', { name: 'Use this example', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save document changes to browser storage.' })).toBeVisible()
  const staged = await page.evaluate(async () => {
    const pages = (await indexedDB.databases()).filter(({ name }) => name?.startsWith('scripture:')).length
    const images = await new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('scripture-images')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const request = open.result.transaction('images').objectStore('images').count()
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          open.result.close()
          resolve(request.result)
        }
      }
    })
    return { pages, images, manifest: localStorage.getItem('scripture:documents') }
  })
  expect(staged).toEqual({ pages: 0, images: 0, manifest: null })

  await page.evaluate(() => { delete document.documentElement.dataset.rejectExample })
  await useExample(page, 'Design board')
  await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue('Farfield Walking Club')
})
