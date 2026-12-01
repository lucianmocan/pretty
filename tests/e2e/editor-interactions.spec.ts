import { expect, test, type Page } from 'playwright/test'
import { PDFDocument } from 'pdf-lib'

async function openFreshDocument(page: Page) {
  const id = `e2e-${Date.now()}-${Math.random().toString(16).slice(2)}`
  await page.goto('/')
  await page.evaluate((docId) => {
    const now = Date.now()
    localStorage.setItem(
      'scripture:documents',
      JSON.stringify([
        {
          id: docId,
          name: 'Interaction test',
          createdAt: now,
          updatedAt: now,
          pageIds: [docId],
        },
      ])
    )
  }, id)
  await page.goto(`/doc/${id}`)
  await expect(page.getByRole('complementary', { name: 'Pages and layers' })).toBeVisible()
  return id
}

test('PNG export works when a later page fails to prepare', async ({ page }) => {
  const code = 'const shouldFailExport = true'
  const failure = 'Could not highlight the second page'
  await page.addInitScript(({ code, failure }) => {
    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      const request = message as { type?: string; code?: string; id?: number } | null
      if (request?.type === 'tokenize' && request.code === code) {
        queueMicrotask(() => {
          this.dispatchEvent(new MessageEvent('message', { data: { id: request.id, error: failure } }))
        })
        return
      }
      Reflect.apply(postMessage, this, [message, options])
    }
  }, { code, failure })
  await openFreshDocument(page)

  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  await pages.getByRole('button', { name: 'Add page', exact: true }).click()
  await expect(pages.locator('[data-page-id]').nth(1)).toHaveClass(/\bis-active\b/)
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add code block', exact: true }).click()
  const editor = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-code-editor')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText(code)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveText(code)
  await page.getByRole('tree', { name: 'Document layers' }).getByRole('button', { name: 'Canvas', exact: true }).click()

  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByText('Could not prepare syntax highlighting for export: ' + failure)).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByRole('button', { name: 'PNG', exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.png$/)
  expect(await download.failure()).toBeNull()
})

test('Command-Z and the history buttons can undo the first edit on a blank page', async ({ page }) => {
  await openFreshDocument(page)
  const layers = page.getByRole('tree', { name: 'Document layers' }).getByRole('treeitem')
  const history = page.getByRole('group', { name: 'Page history' })
  const undo = history.getByRole('button', { name: 'Undo', exact: true })
  const redo = history.getByRole('button', { name: 'Redo', exact: true })
  await expect(layers).toHaveCount(1)
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()

  await page.getByRole('button', { name: 'Add nested frame', exact: true }).click()
  await expect(layers).toHaveCount(2)
  await expect(undo).toBeEnabled()
  await page.keyboard.press('Meta+z')
  await expect(layers).toHaveCount(1)
  await expect(undo).toBeDisabled()

  await redo.click()
  await expect(layers).toHaveCount(2)
  await expect(redo).toBeDisabled()
  await undo.click()
  await expect(layers).toHaveCount(1)
  await expect(redo).toBeEnabled()
})

test('the history buttons undo and redo text while keeping the editor focused', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('button', { name: 'Add text block', exact: true }).click()
  const textBlock = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-text-editor')
  await expect(textBlock).toBeFocused()
  await page.keyboard.insertText('Original text')
  await expect(page.getByRole('button', { name: 'Original text', exact: true })).toBeVisible()
  await expect(page.locator('.scripture-save-status')).toHaveText('Saved')
  await page.reload()

  await page.getByRole('button', { name: 'Original text', exact: true }).click()
  await page.keyboard.press('Enter')
  await expect(textBlock).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('Edited text')
  await expect(textBlock).toHaveText('Edited text')

  const history = page.getByRole('group', { name: 'Page history' })
  const undo = history.getByRole('button', { name: 'Undo', exact: true })
  const redo = history.getByRole('button', { name: 'Redo', exact: true })
  await undo.click()
  await expect(textBlock).toHaveText('Original text')
  await expect(textBlock).toBeFocused()
  await redo.click()
  await expect(textBlock).toHaveText('Edited text')
  await expect(textBlock).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(textBlock).toHaveText('Original text')
})

test('the history buttons restore a frame position after a drag or keyboard move', async ({ page }) => {
  await openFreshDocument(page)
  // Keep the edits within Yjs's capture interval regardless of browser speed.
  await page.clock.setFixedTime(new Date())
  await page.getByRole('button', { name: 'Add nested frame', exact: true }).click()

  const frame = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-frame:not(.scripture-card)')
  const position = () => frame.evaluate((element) => ({ x: parseFloat(element.style.left), y: parseFloat(element.style.top) }))
  const original = await position()
  const nudged = { x: original.x + 10, y: original.y }
  const history = page.getByRole('group', { name: 'Page history' })
  const undo = history.getByRole('button', { name: 'Undo', exact: true })
  const redo = history.getByRole('button', { name: 'Redo', exact: true })

  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(position).toEqual(nudged)
  await undo.click()
  await expect.poll(position).toEqual(original)
  await redo.click()
  await expect.poll(position).toEqual(nudged)

  const box = await frame.boundingBox()
  if (!box) throw new Error('The frame is outside the canvas')
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 90, box.y + 55, { steps: 5 })
  await page.mouse.up()
  await expect.poll(position).not.toEqual(nudged)
  const dragged = await position()
  await undo.click()
  await expect.poll(position).toEqual(nudged)
  await redo.click()
  await expect.poll(position).toEqual(dragged)
})

test('version history previews another page and restores it as an undoable edit', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('button', { name: 'Add text block', exact: true }).click()
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const editor = canvas.locator('.scripture-text-editor')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText('First draft')

  const versionButton = page.getByRole('button', { name: 'Version history', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Version history' })
  const timeline = dialog.getByRole('complementary', { name: 'Versions' })
  const pageOneEdits = timeline.getByRole('button', { name: /Page 1 Edited page/ })
  await versionButton.click()
  await expect(pageOneEdits).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await expect(editor).toHaveAttribute('contenteditable', 'true')
  await editor.selectText()
  await page.keyboard.insertText('Second draft')
  await expect(editor).toHaveText('Second draft')
  await page.getByRole('button', { name: 'Add page', exact: true }).click()
  await expect(editor).toHaveCount(0)

  await versionButton.click()
  await expect(pageOneEdits).toHaveCount(2)
  await pageOneEdits.first().click()
  const preview = dialog.getByRole('region', { name: 'Page preview' })
  await expect(preview.getByText('Second draft', { exact: true })).toBeVisible()
  await expect(preview.locator('[data-version-change="changed"]')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Before', exact: true }).click()
  await expect(preview.getByText('First draft', { exact: true })).toBeVisible()

  await pageOneEdits.last().click()
  await dialog.getByRole('button', { name: 'Restore version', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(editor).toHaveText('First draft')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(editor).toHaveText('Second draft')
  await expect(page.locator('.scripture-save-status')).toHaveText('Saved')
  await page.reload()
  await versionButton.click()
  await expect(pageOneEdits).toHaveCount(2)
  await expect(timeline.getByRole('button', { name: /Page 1 Restored version/ })).toBeVisible()
  await expect(timeline.getByRole('button', { name: /Page 1 Undo/ })).toBeVisible()
})

test('version history keeps the displayed page while the next preview loads', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 700 })
  await openFreshDocument(page)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Add image or PDF', exact: true }).click(),
  ])
  await chooser.setFiles({
    name: 'History image.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="white"/></svg>'),
  })
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  await expect(canvas.locator('img.scripture-image')).toHaveJSProperty('naturalWidth', 320)
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode
    const released = new Promise<void>((resolve) => {
      window.addEventListener('test:release-preview-image', () => resolve(), { once: true })
    })
    HTMLImageElement.prototype.decode = function () {
      return this.isConnected ? decode.call(this) : released.then(() => decode.call(this))
    }

    let heldImage: HTMLImageElement | undefined
    function holdPreviewLoad(event: Event) {
      const target = event.target
      if (!(target instanceof HTMLImageElement) || !target.closest('.scripture-version-preview')) return
      event.stopImmediatePropagation()
      heldImage = target
      target.dataset.testLoadHeld = 'true'
    }
    document.addEventListener('load', holdPreviewLoad, true)
    window.addEventListener('test:release-preview-load', () => {
      document.removeEventListener('load', holdPreviewLoad, true)
      heldImage?.dispatchEvent(new Event('load'))
    }, { once: true })
  })

  const history = page.getByRole('group', { name: 'Page history' })
  await history.getByRole('button', { name: 'Version history' }).click()
  const dialog = page.getByRole('dialog', { name: 'Version history' })
  const preview = dialog.getByRole('region', { name: 'Page preview' })
  const previewImage = preview.locator('img.scripture-image')
  await expect(preview.getByRole('status')).toHaveText('Loading preview')
  await expect(previewImage).toBeHidden()

  await dialog.getByRole('button', { name: 'Before', exact: true }).click()
  await expect(preview).toHaveAttribute('aria-busy', 'false')
  await expect(previewImage).toHaveCount(0)
  const visiblePage = preview.locator('.scripture-canvas-root:visible')
  await visiblePage.evaluate((element) => element.setAttribute('data-test-displayed', 'before'))
  await dialog.getByRole('button', { name: 'After', exact: true }).click()
  await expect(visiblePage).toHaveAttribute('data-test-displayed', 'before')

  const timeline = dialog.getByRole('complementary', { name: 'Versions' })
  await timeline.getByRole('button', { name: /Page 1 Starting version/ }).click()
  await expect(preview).toHaveAttribute('aria-busy', 'false')
  await visiblePage.evaluate((element) => element.setAttribute('data-test-displayed', 'starting'))
  await timeline.getByRole('button', { name: /Page 1 Edited page/ }).click()
  await expect(dialog.getByRole('button', { name: 'After', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const loading = preview.getByRole('status')
  await expect(loading).toHaveCSS('backdrop-filter', 'blur(4px)')
  await expect(loading).toHaveCSS('opacity', '1')
  await expect(visiblePage).toHaveAttribute('data-test-displayed', 'starting')

  await page.evaluate(() => window.dispatchEvent(new Event('test:release-preview-image')))
  await expect(previewImage).toHaveAttribute('data-test-load-held', 'true')
  await page.evaluate(async () => {
    // Give layout and its resize observer time to settle with the image load still held.
    await document.fonts.ready
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
  })
  await expect(previewImage).toBeHidden()
  await expect(visiblePage).toHaveAttribute('data-test-displayed', 'starting')
  await expect(loading).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('test:release-preview-load')))
  await expect(loading).toBeHidden()
  await expect(preview.locator('[data-test-displayed]')).toHaveCount(0)
  await expect(previewImage).toBeVisible()
  const highlight = preview.locator('[data-version-image-change][data-version-change="added"]')
  await expect(highlight).toBeVisible()
  const { displayedStroke, shadow } = await highlight.evaluate((element) => {
    const surface = element.closest('.scripture-canvas-root')?.parentElement
    if (!surface) throw new Error('Could not find the scaled page')
    const scale = new DOMMatrixReadOnly(getComputedStyle(surface).transform).a
    const stroke = getComputedStyle(element, '::after')
    return { displayedStroke: parseFloat(stroke.borderTopWidth) * scale, shadow: stroke.boxShadow }
  })
  expect(displayedStroke).toBeCloseTo(2, 0)
  expect(shadow).toBe('none')

  await page.keyboard.press('Escape')
  const divider = history.locator('button[aria-label="Redo"] + .scripture-canvas-controls-divider')
  const zoomDivider = page.locator('.scripture-zoom-controls .scripture-canvas-controls-divider')
  await expect(divider).toBeVisible()
  for (const property of ['width', 'height', 'background-color', 'margin-inline-start', 'margin-inline-end']) {
    const zoomValue = await zoomDivider.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property)
    await expect(divider).toHaveCSS(property, zoomValue)
  }
})

test('version history restores focus without reopening its tooltip', async ({ page }) => {
  await openFreshDocument(page)
  const versionButton = page.getByRole('button', { name: 'Version history', exact: true })
  const tooltip = page.getByRole('tooltip', { name: 'Version history', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Version history' })

  await versionButton.hover()
  await expect(tooltip).toBeVisible()
  await versionButton.click()
  const startingVersion = dialog.getByRole('button', { name: /Starting version/ })
  await startingVersion.click()
  await expect(startingVersion).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(versionButton).toBeFocused()
  await expect(tooltip).toBeHidden()

  await page.keyboard.press('Tab')
  await expect(versionButton).not.toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(versionButton).toBeFocused()
  await expect(tooltip).toBeVisible()
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(versionButton).toBeFocused()
  await expect(tooltip).toBeHidden()
})

test('switching between warm slides keeps their previews and refreshes only edited content', async ({ page }) => {
  await openFreshDocument(page)
  const pages = page.getByRole('region', { name: 'Pages', exact: true })
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const text = canvas.locator('.scripture-text-editor')
  const addText = page.getByRole('button', { name: 'Add text block', exact: true })
  await addText.click()
  await expect(text).toBeFocused()
  await page.keyboard.insertText('First slide')
  await page.keyboard.press('Escape')
  await pages.getByRole('button', { name: 'Add page', exact: true }).click()
  await addText.click()
  await expect(text).toBeFocused()
  await page.keyboard.insertText('Second slide')
  await page.keyboard.press('Escape')
  await pages.getByRole('button', { name: 'Switch to presentation view', exact: true }).click()

  const firstCard = pages.locator('[data-page-id]').nth(0)
  const secondCard = pages.locator('[data-page-id]').nth(1)
  const readyPreview = '.scripture-page-preview-document.is-ready [data-export-ready="true"]'
  await expect(firstCard.locator(readyPreview)).toHaveText('First slide')
  await expect(secondCard.locator(readyPreview)).toHaveText('Second slide')
  await page.evaluate(() => {
    const stage = document.querySelector('.scripture-canvas-stage')!
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const added of record.addedNodes) {
          if (added instanceof Element && added.matches('.scripture-canvas-switch-preview')) {
            stage.setAttribute('data-test-preview-handoff', 'shown')
          }
        }
      }
    })
    observer.observe(stage, { childList: true })
  })
  await firstCard.locator(readyPreview).evaluate((element) => element.setAttribute('data-test-preview', 'first'))
  await secondCard.locator(readyPreview).evaluate((element) => element.setAttribute('data-test-preview', 'second'))

  const firstSlide = firstCard.getByRole('button', { name: 'Page 1', exact: true })
  const secondSlide = secondCard.getByRole('button', { name: 'Page 2', exact: true })
  for (const [slide, content] of [[firstSlide, 'First slide'], [secondSlide, 'Second slide'], [firstSlide, 'First slide']] as const) {
    await slide.click()
    await expect(text).toHaveText(content)
  }
  await expect(firstCard.locator(readyPreview)).toHaveAttribute('data-test-preview', 'first')
  await expect(secondCard.locator(readyPreview)).toHaveAttribute('data-test-preview', 'second')
  await expect(page.locator('.scripture-canvas-stage')).not.toHaveAttribute('data-test-preview-handoff', 'shown')

  await text.dblclick()
  await expect(text).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('First slide updated')
  await expect(text).toHaveText('First slide updated')
  await secondSlide.click()
  await expect(firstCard.locator(readyPreview)).toHaveText('First slide updated')
  await expect(secondCard.locator(readyPreview)).toHaveAttribute('data-test-preview', 'second')
})

test('Layers selection, rename, duplicate, and delete stay synchronized', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('button', { name: 'Add code block', exact: true }).click()
  const codeBlocks = page.locator('.scripture-cached-canvas-page:not([hidden]) .scripture-code-editor')
  const code = 'const sample = 42'
  await expect(codeBlocks).toBeFocused()
  await page.keyboard.insertText(code)
  await page.keyboard.press('Escape')

  const layerItems = page.getByRole('treeitem')
  await expect(layerItems).toHaveCount(2)
  const codeLabel = layerItems.nth(1).getByRole('button').last()
  await codeLabel.dblclick()
  const nameInput = layerItems.nth(1).getByRole('textbox')
  await nameInput.fill('Hero snippet')
  await nameInput.press('Enter')
  await expect(layerItems.nth(1)).toContainText('Hero snippet')
  await expect(codeBlocks).not.toBeFocused()

  await page.keyboard.press('ControlOrMeta+d')
  await expect(layerItems).toHaveCount(3)
  await expect(codeBlocks).toHaveText([code, code])
  await page.keyboard.press('Delete')
  await expect(layerItems).toHaveCount(2)
  await expect(codeBlocks).toHaveText([code])
})

test('canvas paste uses newer clipboard text after copying a layer', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('button', { name: 'Add code block', exact: true }).click()
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  const code = canvas.locator('.scripture-code-editor')
  await expect(code).toBeFocused()
  await page.keyboard.insertText('print("copied layer")')
  await page.keyboard.press('Escape')

  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(code).toHaveCount(2)

  const name = page.getByRole('textbox', { name: 'Document name' })
  await name.selectText()
  await page.keyboard.press('ControlOrMeta+c')
  await name.blur()
  await page.keyboard.press('ControlOrMeta+v')

  await expect(canvas.locator('.scripture-text-editor')).toHaveText('Interaction test')
  await expect(code).toHaveCount(2)
})

test('zoom controls and keyboard zoom shortcuts update the canvas scale', async ({ page }) => {
  await openFreshDocument(page)
  const percent = page.locator('.scripture-zoom-percent')
  await expect(percent).toContainText(/\d+(?:\.\d+)?%/)
  await percent.click()
  await page.getByRole('option', { name: '100%' }).click()
  await expect(percent).toHaveText('100%')
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(percent).toHaveText('105%')
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(percent).toHaveText('100%')
  await page.keyboard.press('Control+-')
  await expect(percent).toHaveText('95%')
  await page.keyboard.press('Control+0')
  await expect(percent).toHaveText('100%')
})

test('trackpad and button zoom preserve their respective anchor points', async ({ page }) => {
  await openFreshDocument(page)
  const percent = page.locator('.scripture-zoom-percent')
  await percent.click()
  await page.getByRole('option', { name: '200%' }).click()
  await expect(percent).toHaveText('200%')

  const readCanvasPointAtViewportCenter = () =>
    page.evaluate(() => {
      const area = document.querySelector('.scripture-canvas-area')
      const scaleBox = document.querySelector('.scripture-canvas-scale-box')
      const viewport = document.querySelector('.scripture-canvas-viewport')
      if (!(area instanceof HTMLElement) || !(scaleBox instanceof HTMLElement) || !(viewport instanceof HTMLElement)) {
        throw new Error('Canvas did not mount')
      }
      const areaRect = area.getBoundingClientRect()
      const boxRect = scaleBox.getBoundingClientRect()
      const zoom = new DOMMatrix(getComputedStyle(viewport).transform).a
      return {
        x: (areaRect.left + area.clientLeft + area.clientWidth / 2 - boxRect.left) / zoom,
        y: (areaRect.top + area.clientTop + area.clientHeight / 2 - boxRect.top) / zoom,
      }
    })

  const centerPointBeforeButtonZoom = await readCanvasPointAtViewportCenter()
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(percent).toHaveText('190%')
  const centerPointAfterButtonZoom = await readCanvasPointAtViewportCenter()
  expect(Math.abs(centerPointAfterButtonZoom.x - centerPointBeforeButtonZoom.x)).toBeLessThan(0.01)
  expect(Math.abs(centerPointAfterButtonZoom.y - centerPointBeforeButtonZoom.y)).toBeLessThan(0.01)

  await percent.click()
  await page.getByRole('option', { name: '200%' }).click()
  await expect(percent).toHaveText('200%')

  const maxAnchorError = await page.evaluate(async () => {
    const area = document.querySelector('.scripture-canvas-area')
    const scaleBox = document.querySelector('.scripture-canvas-scale-box')
    const viewport = document.querySelector('.scripture-canvas-viewport')
    if (!(area instanceof HTMLElement) || !(scaleBox instanceof HTMLElement) || !(viewport instanceof HTMLElement)) {
      throw new Error('Canvas did not mount')
    }

    const readZoom = () => new DOMMatrix(getComputedStyle(viewport).transform).a
    const areaRect = area.getBoundingClientRect()
    const boxRect = scaleBox.getBoundingClientRect()
    const cursor = {
      x: areaRect.left + areaRect.width * 0.58,
      y: areaRect.top + areaRect.height * 0.46,
    }
    const initialZoom = readZoom()
    const canvasPoint = {
      x: (cursor.x - boxRect.left) / initialZoom,
      y: (cursor.y - boxRect.top) / initialZoom,
    }
    let maxError = 0

    for (let index = 0; index < 20; index += 1) {
      area.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          clientX: cursor.x,
          clientY: cursor.y,
          deltaY: 0.5,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        })
      )
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

      const nextRect = scaleBox.getBoundingClientRect()
      const nextZoom = readZoom()
      maxError = Math.max(
        maxError,
        Math.abs(nextRect.left + canvasPoint.x * nextZoom - cursor.x),
        Math.abs(nextRect.top + canvasPoint.y * nextZoom - cursor.y)
      )
    }

    return maxError
  })

  expect(maxAnchorError).toBeLessThan(1)
})

test('trackpad zoom stays anchored at the right scroll boundary', async ({ page }) => {
  await openFreshDocument(page)
  const percent = page.locator('.scripture-zoom-percent')
  await percent.click()
  await page.getByRole('option', { name: '200%' }).click()
  await expect(percent).toHaveText('200%')

  const result = await page.evaluate(async () => {
    const area = document.querySelector('.scripture-canvas-area')
    const scaleBox = document.querySelector('.scripture-canvas-scale-box')
    const viewport = document.querySelector('.scripture-canvas-viewport')
    if (!(area instanceof HTMLElement) || !(scaleBox instanceof HTMLElement) || !(viewport instanceof HTMLElement)) {
      throw new Error('Canvas did not mount')
    }

    const nextLayout = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const readZoom = () => new DOMMatrix(getComputedStyle(viewport).transform).a
    area.scrollLeft = area.scrollWidth
    await nextLayout()

    const areaRect = area.getBoundingClientRect()
    const boxRect = scaleBox.getBoundingClientRect()
    const cursor = {
      x: areaRect.left + areaRect.width * 0.87,
      y: areaRect.top + areaRect.height * 0.48,
    }
    const initialZoom = readZoom()
    const canvasPoint = {
      x: (cursor.x - boxRect.left) / initialZoom,
      y: (cursor.y - boxRect.top) / initialZoom,
    }
    let maxAnchorError = 0
    let maxLayoutWidthError = 0

    for (let index = 0; index < 24; index += 1) {
      area.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          clientX: cursor.x,
          clientY: cursor.y,
          deltaY: 0.8,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        })
      )
      await nextLayout()

      const nextRect = scaleBox.getBoundingClientRect()
      const nextZoom = readZoom()
      maxAnchorError = Math.max(
        maxAnchorError,
        Math.abs(nextRect.left + canvasPoint.x * nextZoom - cursor.x),
        Math.abs(nextRect.top + canvasPoint.y * nextZoom - cursor.y)
      )
      maxLayoutWidthError = Math.max(maxLayoutWidthError, Math.abs(nextRect.width - parseFloat(scaleBox.style.width)))
    }

    return { maxAnchorError, maxLayoutWidthError }
  })

  expect(result.maxAnchorError).toBeLessThan(1)
  expect(result.maxLayoutWidthError).toBeLessThan(1)
})

test('a free-form code block can be re-entered after switching syntax theme', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('radio', { name: 'Free-form' }).check()
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add code block', exact: true }).click()

  const codeBlock = page.locator('.scripture-code-leaf')
  const liveEditor = codeBlock.locator('[contenteditable="true"]')
  await expect(liveEditor).toBeFocused()
  await page.keyboard.type('const answer = 42')
  await page.keyboard.press('Escape')
  await expect(liveEditor).toHaveCount(0)

  await page.getByRole('button', { name: 'nord' }).click()
  await expect(codeBlock).toHaveCSS('background-color', 'rgb(46, 52, 64)')
  await codeBlock.locator('code').dblclick()

  const reenteredEditor = codeBlock.locator('[contenteditable="true"]')
  await expect(reenteredEditor).toBeFocused()
  await page.keyboard.type('\nconst next = answer + 1')
  await expect(reenteredEditor).toContainText('const next = answer + 1')
})

test('an out-of-view selection stays beneath the docked editor chrome', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('radio', { name: 'Free-form' }).check()
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add code block', exact: true }).click()

  const block = page.locator('.scripture-code-leaf')
  const liveEditor = block.locator('[contenteditable="true"]')
  await expect(liveEditor).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(liveEditor).toHaveCount(0)

  const layersPanel = page.getByRole('complementary', { name: 'Pages and layers' })
  const [blockBox, panelBox] = await Promise.all([block.boundingBox(), layersPanel.boundingBox()])
  if (!blockBox || !panelBox) throw new Error('The code block and layers panel must be visible before dragging')

  await page.mouse.move(blockBox.x + blockBox.width / 2, blockBox.y + blockBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(panelBox.x + panelBox.width / 2, blockBox.y + blockBox.height / 2, { steps: 8 })
  await page.mouse.up()

  const outline = page.locator('.scripture-selection-outline')
  await expect(outline).toHaveClass(/is-clipped/)
  const grab = page.locator('.scripture-selection-outline-grab')
  await expect(grab).toBeVisible()
  const grabBox = await grab.boundingBox()
  if (!grabBox) throw new Error('The clipped selection must have a drag surface')

  const overlap = {
    left: Math.max(grabBox.x, panelBox.x),
    right: Math.min(grabBox.x + grabBox.width, panelBox.x + panelBox.width),
    top: Math.max(grabBox.y, panelBox.y),
    bottom: Math.min(grabBox.y + grabBox.height, panelBox.y + panelBox.height),
  }
  expect(overlap.right).toBeGreaterThan(overlap.left)
  expect(overlap.bottom).toBeGreaterThan(overlap.top)

  const y = (overlap.top + overlap.bottom) / 2
  const panelOwnsOverlap = await layersPanel.evaluate((panel, { x, y }) => (
    panel.contains(document.elementFromPoint(x, y))
  ), {
    x: (overlap.left + overlap.right) / 2,
    y,
  })
  expect(panelOwnsOverlap).toBe(true)

  const panelRight = panelBox.x + panelBox.width
  const grabRight = grabBox.x + grabBox.width
  expect(grabRight).toBeGreaterThan(panelRight)
  const canGrabFromCanvas = await grab.evaluate((surface, { x, y }) => (
    document.elementFromPoint(x, y) === surface
  ), {
    x: (panelRight + grabRight) / 2,
    y,
  })
  expect(canGrabFromCanvas).toBe(true)
})

test('device fonts can be granted, searched, and applied to text', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => [
        {
          family: 'Studio Sans',
          fullName: 'Studio Sans Regular',
          postscriptName: 'StudioSans-Regular',
          style: 'Regular',
        },
        {
          family: 'Studio Sans',
          fullName: 'Studio Sans Bold',
          postscriptName: 'StudioSans-Bold',
          style: 'Bold',
        },
        {
          family: 'Workstation Serif',
          fullName: 'Workstation Serif',
          postscriptName: 'WorkstationSerif-Regular',
          style: 'Regular',
        },
      ],
    })
  })
  await openFreshDocument(page)
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add text block' }).click()
  await page.keyboard.press('Escape')

  const fontPicker = page.locator('.scripture-inspector .scripture-font-picker-trigger')
  await fontPicker.click()
  await page.getByRole('button', { name: 'Use fonts from this device' }).click()

  const deviceFontRows = page.locator('.scripture-font-picker-row[data-font-source="system"]')
  await expect(deviceFontRows).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Search fonts', exact: true }).fill('Studio Sans')
  await expect(deviceFontRows).toHaveCount(1)
  const studioSans = page.locator(
    '.scripture-font-picker-row[data-font-source="system"][data-font-family="Studio Sans"]'
  )
  await expect(studioSans).toContainText('2 styles')
  await studioSans.click()

  await expect(fontPicker).toContainText('Studio Sans')
  const resolvedFont = await page.locator('.scripture-editor-wrapper').evaluate((element) =>
    element.style.getPropertyValue('--scripture-text-font')
  )
  expect(resolvedFont).toBe("'Studio Sans', var(--font-geist-sans), sans-serif")
})

test('the toolbar opens the file chooser and adds PDF pages only after confirmation', async ({ page }) => {
  await openFreshDocument(page)

  const pdf = await PDFDocument.create()
  pdf.addPage([240, 160]).drawText('Sample PDF', { x: 24, y: 100 })
  const file = { name: 'Sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
  const importButton = page.getByRole('button', { name: 'Add image or PDF', exact: true })
  const chooseFile = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), importButton.click()])
    return chooser
  }

  const layers = page.getByRole('tree', { name: 'Document layers' }).getByRole('treeitem')
  const history = page.getByRole('group', { name: 'Page history' })
  const undo = history.getByRole('button', { name: 'Undo', exact: true })
  const picker = page.getByRole('dialog', { name: 'Insert from PDF' })
  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')

  await (await chooseFile()).setFiles([])
  await expect(layers).toHaveCount(1)
  await expect(undo).toBeDisabled()

  await (await chooseFile()).setFiles(file)
  await expect(picker).toBeVisible()
  await expect(canvas.locator('.scripture-leaf')).toHaveCount(0)
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(layers).toHaveCount(1)
  await expect(undo).toBeDisabled()

  await (await chooseFile()).setFiles(file)
  await picker.getByRole('button', { name: 'Insert page', exact: true }).click()
  await expect(picker).toBeHidden()
  const images = canvas.locator('img.scripture-image')
  await expect(images).toHaveCount(1)
  await expect(images).toHaveJSProperty('naturalWidth', 240)
  await undo.click()
  await expect(layers).toHaveCount(1)
  await history.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(images).toHaveJSProperty('naturalWidth', 240)
})

test('image adjustment sliders have accessible names and respond to the keyboard', async ({ page }) => {
  await openFreshDocument(page)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Add image or PDF', exact: true }).click(),
  ])

  const canvas = page.locator('.scripture-cached-canvas-page:not([hidden])')
  await chooser.setFiles({
    name: 'Sample.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="blue"/></svg>'),
  })
  await expect(canvas.locator('img.scripture-image')).toHaveJSProperty('naturalWidth', 160)

  const inspector = page.locator('.scripture-inspector')
  for (const name of ['Opacity', 'Brightness', 'Contrast', 'Saturation', 'Hue', 'Grayscale', 'Blur', 'Rotation']) {
    await expect(inspector.getByRole('slider', { name, exact: true })).toBeVisible()
  }

  const opacity = inspector.getByRole('slider', { name: 'Opacity', exact: true })
  await opacity.focus()
  await expect(opacity).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(opacity).toHaveAttribute('aria-valuenow', '99')
  await expect(canvas.locator('.scripture-image-visual')).toHaveCSS('opacity', '0.99')

  const rotation = inspector.getByRole('slider', { name: 'Rotation', exact: true })
  await rotation.focus()
  await expect(rotation).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(rotation).toHaveAttribute('aria-valuenow', '1')
})

test('inspector formatting targets the whole text block unless text is selected', async ({ page }) => {
  await openFreshDocument(page)
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add text block' }).click()

  const editor = page.locator('.scripture-text-editor')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Alpha Beta')

  const inspectorBold = page.locator('.scripture-inspector').getByRole('button', { name: 'Bold' })
  await inspectorBold.click()
  await expect(editor.locator('span[data-format]')).toHaveText('Alpha Beta')
  await expect(editor.locator('span[data-format]')).toHaveCSS('font-weight', '700')

  await expect(editor).toBeFocused()
  for (let index = 0; index < 4; index += 1) await page.keyboard.press('Shift+ArrowLeft')
  await inspectorBold.click()

  const formattedRuns = editor.locator('span[data-format]')
  await expect(formattedRuns).toHaveCount(2)
  await expect(formattedRuns.nth(0)).toHaveText('Alpha ')
  await expect(formattedRuns.nth(0)).toHaveCSS('font-weight', '700')
  await expect(formattedRuns.nth(1)).toHaveText('Beta')
  await expect(formattedRuns.nth(1)).toHaveCSS('font-weight', '400')
})

test('a selected free-form text block exposes formatting before text-editing', async ({ page }) => {
  await openFreshDocument(page)
  await page.getByRole('radio', { name: 'Free-form' }).check()
  await page.locator('.scripture-canvas-toolbar').getByRole('button', { name: 'Add text block' }).click()

  const editor = page.locator('.scripture-text-editor')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Format without editing')
  await page.keyboard.press('Escape')

  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByRole('button', { name: 'Edit text to format' })).toHaveCount(0)
  await expect(page.getByText('Content formatting', { exact: true })).toHaveCount(0)

  const textSection = page.locator('.scripture-inspector-section').filter({
    has: page.getByRole('button', { name: 'Text block' }),
  })
  await expect(textSection.locator('label').first()).toHaveText('Paragraph')

  const inspectorBold = page.locator('.scripture-inspector').getByRole('button', { name: 'Bold' })
  await expect(inspectorBold).toBeVisible()
  await inspectorBold.click()
  await expect(editor.locator('span[data-format]')).toHaveText('Format without editing')
  await expect(editor.locator('span[data-format]')).toHaveCSS('font-weight', '700')
  await expect(editor).toHaveAttribute('contenteditable', 'false')
})
