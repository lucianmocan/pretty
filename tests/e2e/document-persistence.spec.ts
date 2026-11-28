import { expect, test } from 'playwright/test'

test('a document created in the dashboard keeps its text after reload', async ({ page }) => {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'New document', exact: true }).click()
  const templates = page.getByRole('dialog', { name: 'New document' })
  await templates.getByRole('button', { name: /^Blank\b/ }).click()
  await expect(page).toHaveURL(/\/doc\/[^/?]+$/)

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
