import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { expect, test, type Page } from 'playwright/test'
import { PDFDocument } from 'pdf-lib'
import ts from 'typescript'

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
    const presentation = page.getByRole('tab', { name: 'Presentation', exact: true })
    await expect(presentation).toHaveAttribute('aria-selected', 'true')
    await presentation.focus()

    const heights = []
    for (const [index, label] of ['Presentation', 'Design board', 'Code walkthrough'].entries()) {
      if (index > 0) await page.keyboard.press('ArrowRight')
      const tab = page.getByRole('tab', { name: label, exact: true })
      await expect(tab).toBeFocused()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      const panel = page.getByRole('tabpanel')
      const previews = panel.getByRole('img')
      await expect(previews).toHaveCount(3)
      if (label === 'Design board') {
        await expect(previews.nth(1)).toHaveAttribute('src', /rindwave-citrus-lineup-v11\.webp/)
        await expect(panel.getByRole('link', { name: 'Evan-Amos source for Launch ad' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Grapefruit-Whole-%26-Split.jpg')
      }
      if (label === 'Presentation') {
        const credit = panel.getByRole('link', { name: 'NASA / Bill Anders source for Cover' })
        await expect(credit).toBeVisible()
        await expect(credit).toHaveAttribute('href', 'https://science.nasa.gov/resource/apollo-8s-iconic-earthrise/')
      }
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
  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  await expect(pages.locator('[data-page-id]')).toHaveCount(3)
  const name = page.getByRole('textbox', { name: 'Document name' })
  await expect(name).toHaveValue('Rindwave Grapefruit Soda')
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const artwork = canvas.getByRole('img', { name: 'A cut pink grapefruit half' })
  await expect(artwork).toBeVisible()
  await expect(canvas.getByText(/BITE\s*BACK/)).toBeVisible()
  await expect(canvas.getByText(/BACK\./)).toHaveCount(0)
  await expect(canvas.getByText('Photo · Evan-Amos')).toBeVisible()
  await expect(canvas.getByText('Pink grapefruit. A sharp finish.')).toHaveCount(0)
  await pages.getByRole('button', { name: /Packaging/ }).click()
  await expect(canvas.getByText('Blood orange', { exact: true })).toBeVisible()
  await expect(canvas.getByText('Lemon yuzu', { exact: true })).toBeVisible()
  await expect(canvas.getByText('Citrus, in full color.')).toHaveCount(0)
  for (const brandId of ['grapefruit can brand', 'blood orange can brand', 'yuzu can brand']) {
    const brand = canvas.locator(`[data-node-id="${brandId}"] .scripture-text-editor`)
    await expect(brand).toHaveCSS('font-weight', '900')
    const brandRuns = brand.locator('[data-format]')
    await expect(brandRuns).toHaveCount(2)
    await expect(brandRuns.first()).toHaveCSS('font-weight', '900')
    await expect(brandRuns.last()).toHaveCSS('font-weight', '900')
    await expect(brand).toHaveCSS('font-size', '91px')
  }
  await pages.getByRole('button', { name: /Sour Hour ad/ }).click()
  await expect(canvas.getByText('5:30')).toBeVisible()
  await expect(canvas.getByText('FEELING')).toBeVisible()
  await expect(canvas.getByText('The 5:30')).toHaveCount(0)
  await expect(canvas.getByText('Pink grapefruit soda.')).toHaveCount(0)
  await expect(canvas.getByText('330 mL', { exact: true })).toBeVisible()
  await expect(canvas.locator('[data-node-id="sour hour can brand"] .scripture-text-editor')).toHaveCSS('font-weight', '900')
  await expect(canvas.getByText('A LITTLE BREAK FROM THE ORDINARY')).toHaveCount(0)
  await expect(canvas.getByText('SOUR HOUR   /   RINDWAVE')).toHaveCount(0)
  await pages.getByRole('button', { name: /Launch ad/ }).click()
  await name.fill('My Soda Campaign')
  await name.press('Tab')
  await page.reload()
  await expect(name).toHaveValue('My Soda Campaign')
  await expect(artwork).toBeVisible()

  await page.goto('/')
  await useExample(page, 'Design board')
  expect(page.url()).not.toBe(firstCopy)
  await expect(name).toHaveValue('Rindwave Grapefruit Soda')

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
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  await expect(canvas.getByRole('img', { name: 'Earth rises above the Moon’s horizon during Apollo 8' })).toBeVisible()
  await expect(canvas.getByText('NASA / Bill Anders')).toBeVisible()
  await pages.getByRole('button', { name: /Schedule/ }).click()
  await expect(canvas.getByText('20:30', { exact: true })).toBeVisible()
  await expect(canvas.getByText('Stargazing', { exact: true })).toBeVisible()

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

test('the numbered TypeScript snippets reproduce the search study table', async ({ page }) => {
  await page.goto('/')
  await useExample(page, 'Code walkthrough')
  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const gutter = canvas.locator('.scripture-line-numbers > *')
  const source = canvas.locator('pre code')
  const snippets: string[] = []

  for (const { name, count, line, text, highlighted } of [
    { name: 'Question', count: 6, line: 3, text: '    if (a[i] === key) return i + 1', highlighted: true },
    { name: 'Method', count: 12, line: 5, text: '    const value = a[mid]', highlighted: true },
    { name: 'Result', count: 9, line: 8, text: '  console.log(n, scan, worst(binary))', highlighted: false },
  ]) {
    await pages.getByRole('button', { name: new RegExp(name) }).click()
    await expect(gutter).toHaveText(Array.from({ length: count }, (_, index) => String(index + 1)))
    const snippet = await source.textContent() ?? ''
    const lines = snippet.split('\n')
    expect(lines).toHaveLength(count)
    expect(lines[line - 1]).toBe(text)
    if (highlighted) await expect(gutter.nth(line - 1)).toHaveAttribute('data-highlighted', 'true')
    snippets.push(snippet)
  }

  const measured: number[][] = []
  const { outputText } = ts.transpileModule(snippets.join('\n\n'), { compilerOptions: { target: ts.ScriptTarget.ES2020 } })
  runInNewContext(outputText, {
    console: { log: (...row: number[]) => measured.push(row) },
  }, { timeout: 1000 })
  expect(measured).toEqual([[32, 32, 6], [256, 256, 9], [1024, 1024, 11]])

  for (const [index, row] of measured.entries()) {
    const cells = canvas.locator(`[data-node-id^="cell-${index + 1}-"]`)
    await expect(cells).toHaveText(row.map((value) => value.toLocaleString('en-US')))
  }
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
  await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue('Rindwave Grapefruit Soda')
})
