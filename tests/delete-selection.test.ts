import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Editor } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { deleteSelection } from '../lib/editor/delete-selection.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types'
import { PageCollaboration } from '../lib/tiptap/page-collaboration.ts'
import { LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import { pageImageSources, ROOT_ID, seedRootFrame, toPlainTree, updateNodeLabel } from '../lib/yjs/layout-store.ts'

function createPage(t: TestContext, children: LayoutNode[]) {
  const doc = new Y.Doc()
  seedRootFrame(doc, { children })
  const undoManager = new Y.UndoManager(doc, {
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
    captureTimeout: 60_000,
  })
  t.after(() => {
    undoManager.destroy()
    doc.destroy()
  })
  return { doc, undoManager }
}

test('deletes selected subtrees in one undo step and keeps image references', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'container', kind: 'frame', children: [
      { id: 'frame', kind: 'frame', children: [{ id: 'image', kind: 'image', src: 'local:photo' }] },
      { id: 'text', kind: 'text' },
    ] },
    { id: 'survivor', kind: 'code' },
  ])
  updateNodeLabel(doc, 'survivor', 'Previous change')
  let layoutTransactions = 0
  doc.on('afterTransaction', (transaction) => {
    if (transaction.origin === LAYOUT_MUTATION_ORIGIN && transaction.changed.size > 0) layoutTransactions += 1
  })

  const result = deleteSelection(doc, undoManager, ['image', 'missing', 'frame', 'text', 'text', ROOT_ID])
  assert.ok(result)
  assert.deepEqual(result.deletedIds, ['frame', 'text'])
  assert.equal(result.nextSelectionId, 'container')
  assert.equal(layoutTransactions, 1)
  assert.equal(undoManager.undoStack.length, 2)
  assert.equal(result.undoEntry, undoManager.undoStack.at(-1))
  assert.deepEqual(findNode(toPlainTree(doc)!, 'container')?.children, [])
  assert.deepEqual([...pageImageSources(doc)], ['local:photo'])

  assert.equal(undoManager.undo(), result.undoEntry)
  const restored = toPlainTree(doc)!
  assert.equal(findNode(restored, 'image')?.src, 'local:photo')
  assert.ok(findNode(restored, 'text'))
  assert.equal(findNode(restored, 'survivor')?.label, 'Previous change')
  assert.ok(undoManager.redo())
  assert.deepEqual(findNode(toPlainTree(doc)!, 'container')?.children, [])
  assert.deepEqual([...pageImageSources(doc)], ['local:photo'])
})

test('selection moves to the next surviving sibling, then the previous one if needed', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'before', kind: 'text' },
    { id: 'middle', kind: 'text' },
    { id: 'after', kind: 'text' },
  ])
  const middle = deleteSelection(doc, undoManager, ['middle'])
  assert.equal(middle?.nextSelectionId, 'after')

  const last = deleteSelection(doc, undoManager, ['after'])
  assert.equal(last?.nextSelectionId, 'before')
  assert.equal(undoManager.undoStack.length, 2)
  assert.ok(undoManager.undo())
  assert.ok(findNode(toPlainTree(doc)!, 'after'))
  assert.equal(findNode(toPlainTree(doc)!, 'middle'), null)
})

test('stale and root-only selections leave the document and history intact', (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'survivor', kind: 'text' }])
  const before = Y.encodeStateAsUpdate(doc)
  assert.equal(deleteSelection(doc, undoManager, ['missing', ROOT_ID]), null)
  assert.equal(deleteSelection(doc, undoManager, []), null)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
})

test('a block editor unmount leaves the page able to undo another deletion', (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'text', kind: 'text' }])
  const editor = new Editor({
    element: null,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      PageCollaboration.configure({ fragment: doc.getXmlFragment('block:text'), yUndoOptions: { undoManager } }),
    ],
  })
  t.after(() => editor.destroy())
  const plugins = editor.extensionManager.plugins
  editor.view.updateState(editor.state.reconfigure({ plugins }))
  const undoView = yUndoPluginKey.get(editor.state)?.spec.view?.(editor.view)
  assert.ok(undoView?.destroy)

  assert.ok(deleteSelection(doc, undoManager, ['text'])?.undoEntry)
  undoView.destroy()
  assert.ok(undoManager.undo())
  assert.ok(deleteSelection(doc, undoManager, ['text'])?.undoEntry)
  assert.ok(undoManager.undo())
  assert.ok(findNode(toPlainTree(doc)!, 'text'))
})
