import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import type { NodeGeometry } from '../lib/layout/geometry.ts'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types'
import { setStaticBlockContent, staticBlockJSON } from '../lib/tiptap/static-block-document.ts'
import { blockFragmentName, LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import {
  groupNodes, ROOT_ID, seedRootFrame, toPlainTree, ungroupNode, updateNodeGeometry, updateNodeLabel, updateNodePositions,
} from '../lib/yjs/layout-store.ts'

function createPage(t: TestContext, children: LayoutNode[]) {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children })
  const undoManager = new Y.UndoManager(doc, {
    captureTimeout: 60_000,
    trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN]),
  })
  return { doc, undoManager }
}

test('a group move undoes and redoes every layer together without touching the previous edit', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'one', kind: 'frame', x: 10, y: 20 },
    { id: 'two', kind: 'text', x: 40, y: 30 },
  ])
  const positions = () => toPlainTree(doc)?.children?.map(({ x, y }) => [x, y])
  updateNodeLabel(doc, 'one', 'Keep this rename')
  let transactions = 0
  doc.on('afterTransaction', (transaction) => {
    if (transaction.origin === LAYOUT_MUTATION_ORIGIN) transactions += 1
  })

  updateNodePositions(doc, undoManager, [{ id: 'one', x: 30, y: 35 }, { id: 'two', x: 60, y: 45 }])
  assert.equal(transactions, 1)
  assert.deepEqual(positions(), [[30, 35], [60, 45]])
  assert.ok(undoManager.undo())
  assert.deepEqual(positions(), [[10, 20], [40, 30]])
  assert.equal(findNode(toPlainTree(doc)!, 'one')?.label, 'Keep this rename')

  updateNodePositions(doc, undoManager, [{ id: 'one', x: 10 }, { id: 'missing', y: 90 }])
  assert.equal(transactions, 1)
  assert.ok(undoManager.redo())
  assert.deepEqual(positions(), [[30, 35], [60, 45]])
})

test('undoing a near-edge resize restores both size and position apart from the preceding move', (t) => {
  const { doc, undoManager } = createPage(t, [{ id: 'frame', kind: 'frame', x: 30, y: 35, width: 100, height: 80 }])
  function geometry() {
    const { x, y, width, height } = findNode(toPlainTree(doc)!, 'frame')!
    return { x, y, width, height }
  }
  updateNodePositions(doc, undoManager, [{ id: 'frame', x: 50 }])
  updateNodeGeometry(doc, undoManager, 'frame', { width: 120 }, { x: 30 })
  assert.deepEqual(geometry(), { x: 30, y: 35, width: 120, height: 80 })

  assert.ok(undoManager.undo())
  assert.deepEqual(geometry(), { x: 50, y: 35, width: 100, height: 80 })
  assert.ok(undoManager.undo())
  assert.deepEqual(geometry(), { x: 30, y: 35, width: 100, height: 80 })
  assert.ok(undoManager.redo())
  assert.ok(undoManager.redo())
  assert.deepEqual(geometry(), { x: 30, y: 35, width: 120, height: 80 })
})

test('group and ungroup preserve positions and content in separate undo steps', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'behind', kind: 'frame' },
    { id: 'text', kind: 'text', x: 40, y: 70 },
    { id: 'photo', kind: 'image', x: 90, y: 50, src: 'local:photo', cropX: 0.2, cropWidth: 0.7 },
    { id: 'above', kind: 'frame' },
  ])
  const measured = {
    text: { id: 'text', parentId: ROOT_ID, x: 40, y: 70, width: 120, height: 60 },
    photo: { id: 'photo', parentId: ROOT_ID, x: 90, y: 50, width: 80, height: 90 },
  }
  const text = doc.getXmlFragment(blockFragmentName('text'))
  setStaticBlockContent(text, {
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [{ type: 'text', text: 'Keep the formatting', marks: [{ type: 'bold' }] }],
    }],
  })
  const formatted = staticBlockJSON(text)
  const tree = () => toPlainTree(doc)!
  const beforeRename = tree()
  updateNodeLabel(doc, 'behind', 'Keep this rename')
  const ungrouped = tree()

  const groupId = groupNodes(doc, undoManager, ['photo', 'text', 'photo'], measured)
  assert.ok(groupId)
  const grouped = tree()
  assert.deepEqual(grouped.children?.map(({ id }) => id), ['behind', groupId, 'above'])
  const group = findNode(grouped, groupId)!
  assert.deepEqual([group.x, group.y, group.width, group.height], [40, 50, 130, 90])
  assert.deepEqual(group.children?.map(({ id, x, y }) => [id, x, y]), [['text', 0, 20], ['photo', 50, 0]])
  const photo = findNode(group, 'photo')!
  assert.deepEqual([photo.src, photo.cropX, photo.cropWidth], ['local:photo', 0.2, 0.7])
  assert.deepEqual(staticBlockJSON(text), formatted)

  assert.deepEqual(ungroupNode(doc, undoManager, groupId), ['text', 'photo'])
  assert.deepEqual(tree(), ungrouped)
  for (const expected of [grouped, ungrouped, beforeRename]) {
    assert.ok(undoManager.undo())
    assert.deepEqual(tree(), expected)
    assert.deepEqual(staticBlockJSON(text), formatted)
  }
  for (const expected of [ungrouped, grouped, ungrouped]) {
    assert.ok(undoManager.redo())
    assert.deepEqual(tree(), expected)
    assert.deepEqual(staticBlockJSON(text), formatted)
  }
})

test('ungroup offers the parent for selection when the released frame is empty', (t) => {
  const { doc, undoManager } = createPage(t, [{
    id: 'parent', kind: 'frame', childLayout: 'canvas',
    children: [{ id: 'empty', kind: 'frame', childLayout: 'canvas' }],
  }])

  assert.deepEqual(ungroupNode(doc, undoManager, 'empty'), ['parent'])
  assert.equal(findNode(toPlainTree(doc)!, 'empty'), null)
  assert.equal(ungroupNode(doc, undoManager, 'empty'), null)
  assert.equal(ungroupNode(doc, undoManager, ROOT_ID), null)
  assert.ok(undoManager.undo())
  assert.ok(findNode(toPlainTree(doc)!, 'empty'))
})

test('ungroup transfers callouts to the parent and undoes the transfer with the frame', (t) => {
  const existing = { id: 'existing-note', targetId: null, dx: 8, dy: 12, text: 'Parent note' }
  const attached = { id: 'attached-note', targetId: 'child', dx: 14, dy: 21, text: 'Keep near the child' }
  const frameNote = { id: 'frame-note', targetId: 'group', dx: 31, dy: 22, text: 'Keep without the frame' }
  const nested = { id: 'nested-note', targetId: null, dx: 5, dy: 8, text: 'Child note' }
  const { doc, undoManager } = createPage(t, [{
    id: 'parent', kind: 'frame', childLayout: 'canvas', x: 100, y: 30, callouts: [existing],
    children: [{
      id: 'group', kind: 'frame', childLayout: 'canvas', x: 60, y: 90, callouts: [attached, frameNote],
      children: [{ id: 'child', kind: 'frame', x: 12, y: 16, callouts: [nested] }],
    }],
  }])
  const before = toPlainTree(doc)!

  assert.deepEqual(ungroupNode(doc, undoManager, 'group'), ['child'])
  const after = toPlainTree(doc)!
  assert.equal(findNode(after, 'group'), null)
  assert.deepEqual(findNode(after, 'parent')?.callouts, [
    existing,
    { ...attached, dx: 74, dy: 111 },
    { ...frameNote, targetId: null, dx: 91, dy: 112 },
  ])
  assert.deepEqual(findNode(after, 'child')?.callouts, [nested])
  assert.ok(undoManager.undo())
  assert.deepEqual(toPlainTree(doc), before)
  assert.ok(undoManager.redo())
  assert.deepEqual(toPlainTree(doc), after)
})

test('ungroup uses the visible frame position to place callouts in a flex parent', (t) => {
  const note = { id: 'note', targetId: null, dx: 10, dy: 5, text: 'Keep my position' }
  const { doc, undoManager } = createPage(t, [{
    id: 'parent', kind: 'frame', childLayout: 'flex',
    children: [{ id: 'empty', kind: 'frame', childLayout: 'canvas', x: 140, y: 300, callouts: [note] }],
  }])

  assert.deepEqual(ungroupNode(doc, undoManager, 'empty', { parentId: 'parent', x: 24, y: 56 }), ['parent'])
  assert.deepEqual(findNode(toPlainTree(doc)!, 'parent')?.callouts, [{ ...note, dx: 34, dy: 61 }])
})

test('a group of nonadjacent layers stays at the frontmost selected layer', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'back', kind: 'text', x: 20, y: 30 },
    { id: 'middle', kind: 'frame' },
    { id: 'front', kind: 'text', x: 30, y: 40 },
    { id: 'above', kind: 'frame' },
  ])
  const measured = {
    back: { id: 'back', parentId: ROOT_ID, x: 20, y: 30, width: 100, height: 60 },
    front: { id: 'front', parentId: ROOT_ID, x: 30, y: 40, width: 100, height: 60 },
  }
  const groupId = groupNodes(doc, undoManager, ['front', 'back'], measured)
  assert.ok(groupId)
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['middle', groupId, 'above'])
  assert.ok(undoManager.undo())
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['back', 'middle', 'front', 'above'])
})

test('group rejects incomplete or stale measurements without changing the page or history', (t) => {
  const { doc, undoManager } = createPage(t, [
    { id: 'one', kind: 'text' },
    { id: 'two', kind: 'text' },
  ])
  const measured: Record<string, NodeGeometry> = {
    one: { id: 'one', parentId: ROOT_ID, x: 24, y: 24, width: 100, height: 60 },
  }
  updateNodeLabel(doc, 'one', 'Keep this edit for redo')
  assert.ok(undoManager.undo())
  const before = Y.encodeStateAsUpdate(doc)

  assert.equal(groupNodes(doc, undoManager, ['one', 'two'], measured), null)
  measured.two = { id: 'two', parentId: 'old-parent', x: 40, y: 40, width: 100, height: 60 }
  assert.equal(groupNodes(doc, undoManager, ['one', 'two'], measured), null)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  assert.equal(undoManager.undoStack.length, 0)
  assert.ok(undoManager.redo())
  assert.equal(findNode(toPlainTree(doc)!, 'one')?.label, 'Keep this edit for redo')
})
