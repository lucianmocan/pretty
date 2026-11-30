import assert from 'node:assert/strict'
import test from 'node:test'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { comparePageVersions } from '@/lib/documents/page-version-diff.ts'
import { setStaticBlockPlainText, staticBlockText } from '@/lib/tiptap/static-block-document.ts'
import { blockFragmentName, LAYOUT_MUTATION_ORIGIN } from '@/lib/yjs/doc-store.ts'
import { capturePageSnapshot, removeNode, seedRootFrame, toPlainTree, updateNodePositions } from '@/lib/yjs/layout-store.ts'
import { encodePageWithoutVersions, readPageVersions, startPageVersionHistory } from '@/lib/yjs/page-version-history.ts'

test('restoring an older version appends history and makes Undo recover the prior page', async (t) => {
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  seedRootFrame(doc, { children: [{ id: 'code', kind: 'code' }, { id: 'photo', kind: 'image', src: 'local:photo' }] })
  const fragment = doc.getXmlFragment(blockFragmentName('code'))
  setStaticBlockPlainText(fragment, 'before')
  const undo = new Y.UndoManager(doc, { trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN, ySyncPluginKey]) })
  const history = startPageVersionHistory(doc, undo)
  const [first] = readPageVersions(doc)
  assert.equal(undo.undoStack.length, 0)

  setStaticBlockPlainText(fragment, 'after')
  updateNodePositions(doc, undo, [{ id: 'code', x: 84, y: 72 }])
  removeNode(doc, 'photo')
  history.flush()
  const [, edit] = readPageVersions(doc)
  assert.deepEqual(comparePageVersions(first.snapshot, edit.snapshot).map(({ id, kind }) => [id, kind]), [
    ['code', 'changed'], ['photo', 'removed'],
  ])
  assert.deepEqual(comparePageVersions(first.snapshot, edit.snapshot)[0].text, { before: 'before', after: 'after' })

  assert.equal(history.restore(first.id), true)
  const restored = readPageVersions(doc)
  assert.deepEqual(restored.slice(0, 2).map(({ id }) => id), [first.id, edit.id])
  assert.equal(restored[2].kind, 'restore')
  assert.equal(restored[2].restoredFrom, first.id)
  assert.equal(restored[2].previousId, edit.id)
  assert.deepEqual(capturePageSnapshot(doc), first.snapshot)
  assert.deepEqual(toPlainTree(doc)?.children?.map(({ id }) => id), ['code', 'photo'])

  assert.ok(undo.undo())
  await Promise.resolve()
  assert.equal(staticBlockText(fragment), 'after')
  assert.deepEqual(capturePageSnapshot(doc), edit.snapshot)
  assert.equal(readPageVersions(doc).at(-1)?.kind, 'undo')
  assert.ok(undo.redo())
  await Promise.resolve()
  assert.deepEqual(capturePageSnapshot(doc), first.snapshot)
  assert.equal(readPageVersions(doc).at(-1)?.kind, 'redo')
})

test('versions survive loading the saved page and page duplicates start a fresh timeline', (t) => {
  const doc = new Y.Doc()
  const reopened = new Y.Doc()
  const duplicate = new Y.Doc()
  t.after(() => {
    doc.destroy()
    reopened.destroy()
    duplicate.destroy()
  })
  seedRootFrame(doc, { children: [{ id: 'text', kind: 'text' }] })
  const manager = new Y.UndoManager(doc, { trackedOrigins: new Set([LAYOUT_MUTATION_ORIGIN, ySyncPluginKey]) })
  const history = startPageVersionHistory(doc, manager)
  setStaticBlockPlainText(doc.getXmlFragment(blockFragmentName('text')), 'saved version')
  history.flush()
  const versions = readPageVersions(doc)
  assert.equal(versions.length, 2)

  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(doc))
  assert.deepEqual(readPageVersions(reopened), versions)
  Y.applyUpdate(duplicate, encodePageWithoutVersions(doc))
  assert.deepEqual(readPageVersions(duplicate), [])
  assert.deepEqual(capturePageSnapshot(duplicate), capturePageSnapshot(doc))
})
