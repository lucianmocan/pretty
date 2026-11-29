import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { duplicateLayers } from '../lib/editor/duplicate-layers.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types.ts'
import { setStaticBlockContent, setStaticBlockPlainText, staticBlockJSON } from '../lib/tiptap/static-block-document.ts'
import { blockFragmentName, LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import { ROOT_ID, seedRootFrame, toPlainTree, updateNodeLabel } from '../lib/yjs/layout-store.ts'
import { retainedPageImageSources } from '../lib/yjs/retained-page-images.ts'

function createPage(t: TestContext, children: LayoutNode[]) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children })
  const undoManager = new Y.UndoManager(doc, {
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
    captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    captureTimeout: 60_000,
  })
  return { doc, undoManager }
}

test('duplicates a frame and the other selected layers once, with their contents and layout', (t) => {
  const { doc, undoManager } = createPage(t, [
    {
      id: 'frame', kind: 'frame', childLayout: 'canvas', x: 50, y: 70, width: 320,
      callouts: [{ id: 'callout', targetId: 'text', dx: 15, dy: 30, text: 'Note' }],
      children: [
        { id: 'text', kind: 'text', x: 35, y: 45 },
        { id: 'image', kind: 'image', x: 90, y: 110, src: 'local:photo', cropX: 0.2, cropWidth: 0.7 },
      ],
    },
    { id: 'other', kind: 'code', x: 450, y: 80, language: 'typescript' },
  ])
  const original = doc.getXmlFragment(blockFragmentName('text'))
  setStaticBlockContent(original, {
    type: 'doc',
    content: [{
      type: 'paragraph',
      attrs: { textAlign: 'center' },
      content: [{ type: 'text', text: 'Keep the formatting', marks: [{ type: 'bold' }] }],
    }],
  })
  const originalText = staticBlockJSON(original)
  setStaticBlockPlainText(doc.getXmlFragment(blockFragmentName('other')), 'const sample = 1')
  updateNodeLabel(doc, 'other', 'Previous edit')
  let layoutTransactions = 0
  doc.on('afterTransaction', (transaction) => {
    if (transaction.origin === LAYOUT_MUTATION_ORIGIN) layoutTransactions += 1
  })

  const copies = duplicateLayers(doc, undoManager, ['text', 'frame', 'other', 'frame', ROOT_ID, 'missing', 'image'])
  assert.equal(copies.length, 2)
  const [copyFrameId, copyOtherId] = copies
  const tree = toPlainTree(doc)!
  assert.deepEqual(tree.children?.map(({ id }) => id), ['frame', copyFrameId, 'other', copyOtherId])
  assert.deepEqual(findNode(tree, 'frame')?.children?.map(({ id }) => id), ['text', 'image'])
  const copyFrame = findNode(tree, copyFrameId)!
  const [copyText, copyImage] = copyFrame.children!
  assert.deepEqual([copyFrame.x, copyFrame.y, copyFrame.width], [74, 94, 320])
  assert.deepEqual([copyText.kind, copyText.x, copyText.y], ['text', 35, 45])
  assert.deepEqual([copyImage.kind, copyImage.src, copyImage.cropX, copyImage.cropWidth], ['image', 'local:photo', 0.2, 0.7])
  assert.notEqual(copyText.id, 'text')
  assert.notEqual(copyImage.id, 'image')
  assert.notEqual(copyFrame.callouts?.[0].id, 'callout')
  assert.equal(copyFrame.callouts?.[0].targetId, copyText.id)
  assert.equal(findNode(tree, copyOtherId)?.language, 'typescript')
  assert.deepEqual(
    staticBlockJSON(doc.getXmlFragment(blockFragmentName(copyOtherId))),
    staticBlockJSON(doc.getXmlFragment(blockFragmentName('other'))),
  )
  const copyTextFragment = doc.getXmlFragment(blockFragmentName(copyText.id))
  assert.deepEqual(staticBlockJSON(copyTextFragment), originalText)
  assert.deepEqual([...retainedPageImageSources(doc)], ['local:photo'])
  assert.equal(layoutTransactions, 1)
  assert.equal(undoManager.undoStack.length, 2)

  assert.ok(undoManager.undo())
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['frame', 'other'])
  assert.equal(findNode(toPlainTree(doc)!, 'other')?.label, 'Previous edit')
  assert.ok(undoManager.redo())
  assert.deepEqual(staticBlockJSON(copyTextFragment), originalText)

  const reopened = new Y.Doc()
  t.after(() => reopened.destroy())
  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(doc))
  assert.equal(findNode(toPlainTree(reopened)!, copyImage.id)?.src, 'local:photo')
  const reopenedCopy = reopened.getXmlFragment(blockFragmentName(copyText.id))
  const expectedText = structuredClone(originalText)
  assert.deepEqual(staticBlockJSON(reopenedCopy), expectedText)
  setStaticBlockPlainText(reopenedCopy, 'Changed copy')
  assert.deepEqual(staticBlockJSON(reopened.getXmlFragment(blockFragmentName('text'))), expectedText)
  assert.notDeepEqual(staticBlockJSON(reopenedCopy), expectedText)
})

test('keeps each copy beside its source and gives quick duplications separate undo steps', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'flex', kind: 'frame', childLayout: 'flex', children: [{ id: 'inner', kind: 'text', x: 72, y: 91 }] },
    { id: 'outer', kind: 'text', x: 100, y: 130 },
  ])
  const [innerCopy, outerCopy] = duplicateLayers(doc, undoManager, ['inner', 'outer'])
  const tree = toPlainTree(doc)!
  assert.deepEqual(tree.children?.map(({ id }) => id), ['flex', 'outer', outerCopy])
  assert.deepEqual(findNode(tree, 'flex')?.children?.map(({ id }) => id), ['inner', innerCopy])
  assert.equal(findNode(tree, innerCopy)?.x, null)
  assert.equal(findNode(tree, innerCopy)?.y, null)
  assert.equal(findNode(tree, outerCopy)?.x, 124)
  assert.equal(findNode(tree, outerCopy)?.y, 154)

  const [second] = duplicateLayers(doc, undoManager, ['outer'])
  assert.ok(undoManager.undo())
  assert.equal(findNode(toPlainTree(doc)!, second), null)
  assert.ok(findNode(toPlainTree(doc)!, outerCopy))
  assert.ok(undoManager.undo())
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['flex', 'outer'])
  assert.deepEqual(findNode(toPlainTree(doc)!, 'flex')?.children?.map(({ id }) => id), ['inner'])
})

test('ignores root and missing layers without adding to history', (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'text', kind: 'text' }])
  const before = Y.encodeStateAsUpdate(doc)
  assert.deepEqual(duplicateLayers(doc, undoManager, [ROOT_ID, 'missing']), [])
  assert.deepEqual(duplicateLayers(doc, undoManager, []), [])
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})
