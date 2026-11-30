'use client'

import { getSchema, type JSONContent } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import {
  initProseMirrorDoc,
  updateYFragment,
  ySyncPluginKey,
  yXmlFragmentToProsemirrorJSON,
} from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { baseExtensions } from './extensions.ts'
import {
  findMatchesInDocument,
  type LocalMatch,
} from './find-replace.ts'

const schema = getSchema(baseExtensions())

function currentDocument(fragment: Y.XmlFragment) {
  return initProseMirrorDoc(fragment, schema)
}

function commitDocument(
  fragment: Y.XmlFragment,
  document: ReturnType<typeof currentDocument>['doc'],
  meta: ReturnType<typeof currentDocument>['meta']
) {
  const ydoc = fragment.doc
  if (!ydoc) throw new Error('Cannot update a detached block fragment')

  const transactionHost = {
    transact(callback: () => void) {
      ydoc.transact((transaction) => {
        transaction.meta.set('addToHistory', true)
        callback()
      }, ySyncPluginKey)
    },
  }
  updateYFragment(transactionHost, fragment, document, meta)
}

export function staticBlockJSON(fragment: Y.XmlFragment) {
  return yXmlFragmentToProsemirrorJSON(fragment)
}

export function staticBlockText(fragment: Y.XmlFragment): string {
  return currentDocument(fragment).doc.textContent
}

export function findMatchesInStaticBlock(
  fragment: Y.XmlFragment,
  query: string
): LocalMatch[] {
  return findMatchesInDocument(currentDocument(fragment).doc, query)
}

/**
 * Replaces a block's entire content with plain text, one paragraph per
 * line -- used to seed a brand-new text block (e.g. pasting onto the
 * canvas) without needing a mounted Tiptap editor instance first.
 */
export function setStaticBlockPlainText(fragment: Y.XmlFragment, text: string) {
  const current = currentDocument(fragment)
  const lines = text.split(/\r\n?|\n/)
  const paragraphs = lines.map((line) =>
    line.length > 0 ? schema.nodes.paragraph.create(null, schema.text(line)) : schema.nodes.paragraph.create()
  )
  const nextDoc = schema.node('doc', null, paragraphs.length > 0 ? paragraphs : [schema.nodes.paragraph.create()])
  commitDocument(fragment, nextDoc, current.meta)
}

/**
 * Replaces a block's entire content with a previously captured ProseMirror
 * JSON document (see staticBlockJSON) -- used to paste a copied block's rich
 * content into a freshly created block's fragment. Deliberately goes through
 * plain JSON rather than cloning the original's Y types directly: a cloned
 * Y.XmlText/Y.XmlElement is only readable once integrated into a doc (per
 * Yjs's own Y.XmlText.clone() doc comment), so a clone that's held in memory
 * across a copy/paste gesture -- possibly pasted more than once -- can't
 * itself be safely re-cloned each time. A plain JSON snapshot has no such
 * lifecycle and can be materialized into a fresh fragment as many times as
 * needed.
 */
export function setStaticBlockContent(fragment: Y.XmlFragment, document: JSONContent) {
  prepareStaticBlockContent(fragment, document)()
}

export function prepareStaticBlockContent(fragment: Y.XmlFragment, document: JSONContent) {
  const current = currentDocument(fragment)
  const nextDoc = schema.nodeFromJSON(document)
  return () => commitDocument(fragment, nextDoc, current.meta)
}

export function replaceMatchInStaticBlock(
  fragment: Y.XmlFragment,
  match: LocalMatch,
  replacement: string
) {
  const current = currentDocument(fragment)
  const state = EditorState.create({ schema, doc: current.doc })
  const transaction = replacement
    ? state.tr.replaceWith(match.from, match.to, schema.text(replacement))
    : state.tr.delete(match.from, match.to)
  commitDocument(fragment, transaction.doc, current.meta)
}

export function replaceAllInStaticBlock(
  fragment: Y.XmlFragment,
  query: string,
  replacement: string
): number {
  const current = currentDocument(fragment)
  const matches = findMatchesInDocument(current.doc, query)
  if (matches.length === 0) return 0

  let transaction = EditorState.create({ schema, doc: current.doc }).tr
  for (const match of [...matches].reverse()) {
    transaction = replacement
      ? transaction.replaceWith(match.from, match.to, schema.text(replacement))
      : transaction.delete(match.from, match.to)
  }
  commitDocument(fragment, transaction.doc, current.meta)
  return matches.length
}

/** Removes only the requested format attributes while preserving every other
 * inline style on the same mark. Used when a block-level typography value is
 * changed so stale selection overrides do not keep winning in parts of it. */
export function clearFormatAttributesInStaticBlock(
  fragment: Y.XmlFragment,
  attributes: string[]
) {
  const current = currentDocument(fragment)
  const state = EditorState.create({ schema, doc: current.doc })
  const formatType = schema.marks.format
  if (!formatType) return

  const transaction = state.tr
  current.doc.descendants((node, position) => {
    if (!node.isText) return
    const mark = node.marks.find((candidate) => candidate.type === formatType)
    if (!mark) return

    const nextAttributes = { ...mark.attrs }
    for (const attribute of attributes) nextAttributes[attribute] = null
    transaction.removeMark(position, position + node.nodeSize, mark)
    if (Object.values(nextAttributes).some((value) => value != null)) {
      transaction.addMark(position, position + node.nodeSize, formatType.create(nextAttributes))
    }
  })

  if (transaction.docChanged) commitDocument(fragment, transaction.doc, current.meta)
}
