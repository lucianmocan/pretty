import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as Y from 'yjs'
import { findNode } from '../lib/layout/tree-utils.ts'
import type { LayoutNode } from '../lib/layout/types'
import { LAYOUT_MUTATION_ORIGIN } from '../lib/yjs/doc-store.ts'
import { seedRootFrame, toPlainTree, updateNodeGeometry, updateNodeLabel, updateNodePositions } from '../lib/yjs/layout-store.ts'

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
