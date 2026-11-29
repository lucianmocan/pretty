import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { pasteLayers } from '../lib/editor/paste-layers.ts'
import { findNode, findParent } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types.ts'
import { setStaticBlockPlainText, staticBlockText } from '../lib/tiptap/static-block-document.ts'
import { blockFragmentName, LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import {
  copyNodesToClipboard, pageImageSources, removeNode, ROOT_ID, seedRootFrame, toPlainTree, updateNodeLabel,
} from '../lib/yjs/layout-store.ts'

function createPage(t: TestContext, children: LayoutNode[]): Y.Doc {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children })
  return doc
}

function trackHistory(doc: Y.Doc): Y.UndoManager {
  return new Y.UndoManager(doc, {
    captureTimeout: 60_000,
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
    captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
  })
}

test('undo removes the whole paste and keeps edits made while the image was copying', async (t) => {
  const source = createPage(t, [
    { id: 'text', kind: 'text' },
    { id: 'image', kind: 'image', src: 'local:original' },
  ])
  setStaticBlockPlainText(source.getXmlFragment(blockFragmentName('text')), 'Copied text')
  await copyNodesToClipboard(source, ['text', 'image'], { readImage: async () => new Blob(['pixels']) })

  const destination = createPage(t, [{ id: 'frame', kind: 'frame', children: [{ id: 'selected', kind: 'text' }] }])
  const undoManager = trackHistory(destination)
  const [pastedText, pastedImage] = await pasteLayers(destination, undoManager, ['selected'], {
    images: {
      async storeImage() {
        updateNodeLabel(destination, 'selected', 'Edited while copying')
        return 'local:copy'
      },
      async deleteImage() { assert.fail('The pasted image should remain available for redo') },
    },
  })
  assert.deepEqual(findNode(toPlainTree(destination)!, 'frame')?.children?.map(({ id }) => id), [
    'selected', pastedText, pastedImage,
  ])
  const text = destination.getXmlFragment(blockFragmentName(pastedText))
  assert.equal(staticBlockText(text), 'Copied text')
  updateNodeLabel(destination, 'selected', 'Edited after paste')

  assert.equal(undoManager.undoStack.length, 3)
  assert.ok(undoManager.undo())
  assert.ok(findNode(toPlainTree(destination)!, pastedImage))
  assert.ok(undoManager.undo())
  const undone = toPlainTree(destination)!
  assert.equal(findNode(undone, 'selected')?.label, 'Edited while copying')
  assert.equal(findNode(undone, pastedText), null)
  assert.equal(findNode(undone, pastedImage), null)
  assert.equal(staticBlockText(text), '')
  assert.deepEqual([...pageImageSources(destination)], ['local:copy'])

  assert.ok(undoManager.redo())
  assert.equal(staticBlockText(text), 'Copied text')
  assert.equal(findNode(toPlainTree(destination)!, pastedImage)?.src, 'local:copy')
})

test('paste releases temporary images if the selected frame disappears during copying', async (t) => {
  const source = createPage(t, [{ id: 'image', kind: 'image', src: 'local:original' }])
  await copyNodesToClipboard(source, ['image'], { readImage: async () => new Blob(['pixels']) })
  const destination = createPage(t, [{ id: 'frame', kind: 'frame' }, { id: 'survivor', kind: 'text' }])
  const undoManager = trackHistory(destination)
  const assets = new Set<string>()

  await assert.rejects(pasteLayers(destination, undoManager, ['frame'], {
    images: {
      async storeImage() {
        removeNode(destination, 'frame')
        assets.add('local:copy')
        return 'local:copy'
      },
      async deleteImage(src) { assets.delete(src) },
    },
  }), /destination frame/)

  assert.equal(assets.size, 0)
  assert.equal(pageImageSources(destination).size, 0)
  assert.deepEqual(toPlainTree(destination)?.children?.map(({ id }) => id), ['survivor'])
  assert.equal(undoManager.undoStack.length, 1)
  assert.ok(undoManager.undo())
  assert.deepEqual(findNode(toPlainTree(destination)!, 'frame')?.children, [])
})

test('paste uses the page root when there is no current selection', async (t) => {
  const doc = createPage(t, [{ id: 'text', kind: 'text' }])
  await copyNodesToClipboard(doc, ['text'])
  const undoManager = trackHistory(doc)

  for (const selection of [[], ['missing']]) {
    const [pasted] = await pasteLayers(doc, undoManager, selection)
    assert.equal(findParent(toPlainTree(doc)!, pasted)?.id, ROOT_ID)
  }
  assert.equal(toPlainTree(doc)?.children?.length, 3)
  assert.equal(undoManager.undoStack.length, 2)
})
