import assert from 'node:assert/strict'
import test from 'node:test'
import type { JSONContent } from '@tiptap/core'
import { renderToReactElement } from '@tiptap/static-renderer'
import { renderToStaticMarkup } from 'react-dom/server'
import * as Y from 'yjs'
import { baseExtensions } from '../lib/tiptap/extensions.ts'
import { setStaticBlockContent, staticBlockJSON } from '../lib/tiptap/static-block-document.ts'
import {
  googleFontsInDocument,
  googleFontsStylesheetUrl,
  textFontFamilyCss,
} from '../lib/google-fonts.ts'

const richDocument: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { textAlign: 'center' },
      content: [
        {
          type: 'text',
          text: 'Styled prose',
          marks: [
            { type: 'bold' },
            {
              type: 'format',
              attrs: {
                highlight: 'rgba(96, 165, 250, 0.4)',
                fontFamily: 'Crimson Pro',
                fontSource: 'google',
                fontSize: '22px',
                textColor: '#1d4ed8',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }],
        },
      ],
    },
  ],
}

test('a pasted rich-text block preserves its formatting across reload and export', () => {
  const page = new Y.Doc()
  const reopenedPage = new Y.Doc()
  const fragmentName = 'block:rich-text'

  try {
    setStaticBlockContent(page.getXmlFragment(fragmentName), richDocument)
    Y.applyUpdate(reopenedPage, Y.encodeStateAsUpdate(page))
    const restored = staticBlockJSON(reopenedPage.getXmlFragment(fragmentName))
    assert.equal(restored.content?.[0]?.attrs?.textAlign, 'center')
    assert.equal(restored.content?.[1]?.type, 'taskList')
    assert.equal(restored.content?.[1]?.content?.[0]?.attrs?.checked, true)

    const markup = renderToStaticMarkup(
      renderToReactElement({ content: restored, extensions: baseExtensions() })
    )
    assert.match(markup, /text-align:center/)
    assert.match(markup, /font-size:22px/)
    assert.match(markup, /data-font-source="google"/)
    assert.match(markup, /<strong>.*Styled prose.*<\/strong>/)
    assert.match(markup, /data-checked="true"/)
    assert.match(markup, /Done/)
  } finally {
    page.destroy()
    reopenedPage.destroy()
  }
})

test('Google font discovery includes both block defaults and marked ranges', () => {
  assert.deepEqual(
    googleFontsInDocument(richDocument, 'Source Serif 4', 'google'),
    ['Crimson Pro', 'Source Serif 4']
  )
  assert.equal(
    googleFontsStylesheetUrl(['Source Serif 4', 'Crimson Pro']),
    'https://fonts.googleapis.com/css2?family=Crimson+Pro&family=Source+Serif+4&display=swap'
  )
  assert.equal(textFontFamilyCss('Geist Sans', 'local'), 'var(--font-geist-sans), sans-serif')
  assert.equal(textFontFamilyCss('Avenir Next', 'system'), "'Avenir Next', var(--font-geist-sans), sans-serif")
})
