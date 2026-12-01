import { expect, test, type Page } from 'playwright/test'

async function seedLibrary(page: Page, names: string[]) {
  await page.goto('/dashboard')
  await page.evaluate((titles) => {
    const now = Date.now()
    localStorage.setItem('scripture:documents', JSON.stringify(titles.map((name, index) => {
      const id = `dashboard-${index}`
      return { id, name, pageIds: [id], createdAt: now, updatedAt: now - index * 1000, pinned: index < 2 }
    })))
  }, names)
  await page.reload()
}

test('dashboard finds and opens a pinned document by keyboard', async ({ page }) => {
  await seedLibrary(page, ['Query performance comparison', 'Migration walkthrough', 'Sprint demo'])
  const library = page.getByRole('region', { name: 'Document library' })

  await library.getByRole('button', { name: 'Actions for Query performance comparison' }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  const name = library.getByRole('textbox', { name: 'Document name' })
  await expect(name).toBeFocused()
  await name.fill('Query performance report')
  await name.press('Enter')
  const result = library.getByRole('link', { name: 'Query performance report', exact: true })
  await expect(result).toBeVisible()

  const search = page.getByRole('searchbox', { name: 'Search documents' })
  await page.getByRole('button', { name: 'New document', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(search).toBeFocused()
  await search.fill('  query PERFORMANCE  ')
  await expect(library.getByRole('status')).toHaveText('1 match')
  await expect(library.getByRole('listitem')).toHaveCount(1)
  await expect(library.getByRole('img', { name: 'Pinned' })).toBeVisible()
  await expect(library.locator('.scripture-doc-card-preview [data-export-page-id="dashboard-0"][data-export-ready="true"]')).toHaveCount(1)

  const settings = page.getByRole('button', { name: 'Settings', exact: true })
  const [wordmark, dashboardSettings] = await Promise.all([
    page.getByRole('link', { name: 'pretty', exact: true }).boundingBox(),
    settings.boundingBox(),
  ])

  await page.keyboard.press('Tab') // Clear search
  await page.keyboard.press('Tab') // First matching document
  await expect(result).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/doc\/dashboard-0$/)

  const homeIcon = page.getByRole('link', { name: 'Back to workspace' }).locator('svg')
  await expect(homeIcon).toBeVisible()
  const [home, editorSettings] = await Promise.all([homeIcon.boundingBox(), settings.boundingBox()])
  if (!wordmark || !dashboardSettings || !home || !editorSettings) throw new Error('Page header controls did not render')
  expect(Math.abs(home.x - wordmark.x)).toBeLessThan(1)
  expect(Math.abs(editorSettings.x - dashboardSettings.x)).toBeLessThan(1)
})

test('dashboard reports pending content search and previews a content-only result', async ({ page }) => {
  await page.addInitScript(() => {
    if (window.location.pathname !== '/dashboard') return
    const idle = window.requestIdleCallback.bind(window)
    window.requestIdleCallback = (callback, options) => {
      if (options?.timeout !== 250) return idle(callback, options)
      window.addEventListener('release-dashboard-index', () => idle(callback, options), { once: true })
      return 0
    }
  })
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'New document', exact: true }).click()
  await page.getByRole('dialog', { name: 'New document' }).getByRole('button', { name: /^Blank\b/ }).click()
  await expect(page).toHaveURL(/\/doc\/[^/?]+$/)
  const toolbar = page.locator('.scripture-canvas-toolbar')
  await toolbar.getByRole('button', { name: 'Add text block', exact: true }).click()
  const editor = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-text-editor')
  await expect(editor).toBeFocused()
  const content = 'A rare aquamarine phrase'
  await page.keyboard.insertText(content)
  await expect(page.locator('.scripture-save-status')).toHaveText('Saved')

  await page.goto('/dashboard')
  const library = page.getByRole('region', { name: 'Document library' })
  const search = page.getByRole('searchbox', { name: 'Search documents' })
  await search.fill('aquamarine')
  await expect(library.getByRole('status')).toContainText('0 matches so far')
  await expect(library.getByRole('status')).toContainText('Searching document content…')
  await expect(library.getByText(/No documents match/)).toHaveCount(0)

  await page.evaluate(() => window.dispatchEvent(new Event('release-dashboard-index')))
  await expect(library.getByRole('status')).toHaveText('1 match')
  await expect(library.getByRole('link', { name: 'Untitled', exact: true })).toBeVisible()
  const preview = library.locator('.scripture-doc-card-preview')
  // The preview surface is decorative to assistive technology, so inspect its actual render state.
  await expect(preview.locator('[data-export-ready="true"]')).toContainText(content)
  await expect.poll(() => preview.evaluate((element) => {
    const documentBounds = element.querySelector('.is-ready .scripture-card')?.getBoundingClientRect()
    const card = element.getBoundingClientRect()
    return documentBounds ? Math.min(documentBounds.width / card.width, documentBounds.height / card.height) : 0
  })).toBeGreaterThanOrEqual(0.99)

  await search.fill('no matching text here')
  await expect(library.getByRole('status')).toHaveText('0 matches')
  await expect(library.getByText('No documents match “no matching text here”.')).toBeVisible()
  await expect(preview).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(library.getByRole('status')).toHaveText('1 document')
})

test('dashboard gives every document a preview and uses one column on narrow screens', async ({ page }) => {
  const library = page.getByRole('region', { name: 'Document library' })
  const cards = library.getByRole('listitem')
  const previews = library.locator('.scripture-doc-card-preview')
  const brand = page.getByRole('link', { name: 'pretty', exact: true })
  const search = page.getByRole('searchbox', { name: 'Search documents' })
  const create = page.getByRole('button', { name: 'New document', exact: true })
  for (const count of [3, 30]) {
    await seedLibrary(page, Array.from({ length: count }, (_, index) => `Project ${index + 1} with a descriptive name`))
    await expect(page.getByRole('heading', { name: 'Documents', exact: true })).toHaveCount(0)
    await expect(cards).toHaveCount(count)
    await expect(previews).toHaveCount(count)
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      const [gridBounds, first, second, searchBounds, createBounds, brandBounds, thumbnail] = await Promise.all([
        library.getByRole('list').boundingBox(), cards.nth(0).boundingBox(), cards.nth(1).boundingBox(), search.boundingBox(),
        create.boundingBox(), brand.boundingBox(), previews.first().boundingBox(),
      ])
      if (!gridBounds || !first || !second || !searchBounds || !createBounds || !brandBounds || !thumbnail) throw new Error('Dashboard layout did not render')
      expect(second.x).toBeGreaterThan(first.x + first.width)
      expect(second.y).toBe(first.y)
      expect(gridBounds.width).toBeGreaterThan(width * 0.85)
      expect(Math.abs(gridBounds.x - brandBounds.x)).toBeLessThan(1)
      expect(thumbnail.width / thumbnail.height).toBeCloseTo(16 / 9, 2)
      expect(Math.abs(createBounds.x - gridBounds.x)).toBeLessThan(1)
      expect(Math.abs(searchBounds.x + searchBounds.width - gridBounds.x - gridBounds.width)).toBeLessThan(1)
      expect(Math.abs(searchBounds.y - createBounds.y)).toBeLessThan(4)
    }
  }

  await expect(previews.last()).not.toBeInViewport()
  await previews.last().scrollIntoViewIfNeeded()
  await expect(previews.last()).toBeInViewport()
  await expect(previews.last().locator('[data-export-page-id="dashboard-29"][data-export-ready="true"]')).toHaveCount(1, { timeout: 10_000 })

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(library.getByRole('list')).toHaveCount(1)
    await expect(previews).toHaveCount(30)
    await expect(search).toBeVisible()
    await expect(create).toBeVisible()
    const [first, second, createBounds, searchBounds] = await Promise.all([
      cards.nth(0).boundingBox(), cards.nth(1).boundingBox(), create.boundingBox(), search.boundingBox(),
    ])
    if (!first || !second || !createBounds || !searchBounds) throw new Error('Dashboard layout did not render')
    expect(second.x).toBe(first.x)
    expect(second.y).toBeGreaterThan(first.y + first.height)
    expect(Math.abs(first.x - (await brand.boundingBox())!.x)).toBeLessThan(1)
    expect(Math.abs(createBounds.x - first.x)).toBeLessThan(1)
    expect(Math.abs(searchBounds.x + searchBounds.width - first.x - first.width)).toBeLessThan(1)
    expect(searchBounds.x).toBeGreaterThan(createBounds.x + createBounds.width)
    expect(Math.abs(searchBounds.y - createBounds.y)).toBeLessThan(4)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})
