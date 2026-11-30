import * as Y from 'yjs'
import type { JSONContent } from '@tiptap/core'
import { blockFragmentName, LAYOUT_MAP, LAYOUT_MUTATION_ORIGIN } from './doc-store.ts'
import { prepareStaticBlockContent, staticBlockJSON, setStaticBlockContent } from '@/lib/tiptap/static-block-document.ts'
import {
  DEFAULT_FRAME_PROPS,
  DEFAULT_ROOT_FRAME_PROPS,
  DEFAULT_CODE_BLOCK_PROPS,
  DEFAULT_CODE_BLOCK_WIDTH,
  DEFAULT_CODE_BLOCK_HEIGHT,
  DEFAULT_TEXT_BLOCK_PROPS,
  DEFAULT_IMAGE_BLOCK_PROPS,
  type FrameProps,
  type CodeBlockProps,
  type TextBlockProps,
  type ImageBlockProps,
  type LayoutNode,
  type CalloutAnnotation,
} from '@/lib/layout/types.ts'
import { toggleLine } from '@/lib/layout/line-ranges.ts'
import { MIN_NODE_SIZE, type PositionPatch, type SizePatch } from '@/lib/layout/resize-geometry.ts'
import { planNodeDuplicate } from '@/lib/layout/duplicate-node.ts'
import type { FrameOffset, NodeGeometry } from '@/lib/layout/geometry'
import { computeGroupBounds } from '@/lib/layout/group-geometry.ts'
import { planFlexToCanvasPositions } from '@/lib/layout/layout-transition.ts'
import { collectByKind } from '@/lib/layout/tree-utils.ts'
import { withCopiedImageSources } from '@/lib/images/copy-sources.ts'
import { collectLocalImageSources } from '@/lib/images/image-sources.ts'
import { readUploadedImage } from '@/lib/images/client.ts'
import { withImageStorageLock } from '@/lib/images/image-storage-lock.ts'
import type { ImageWriteStorage } from '@/lib/images/staged-images.ts'
import { retainPageImages, retainedPageImageSources } from './retained-page-images.ts'
import {
  resolveThemeBackground,
  resolveThemeLineNumberForeground,
} from '@/lib/presets/custom-syntax-themes.ts'

export const ROOT_ID = 'root'

function transactInUndoStep(doc: Y.Doc, undoManager: Y.UndoManager | undefined, change: () => void) {
  undoManager?.stopCapturing()
  try {
    doc.transact(change, LAYOUT_MUTATION_ORIGIN)
  } finally {
    undoManager?.stopCapturing()
  }
}

/** Files owned by a page, including edits reachable through Undo or Redo. */
export function pageImageSources(doc: Y.Doc): Set<string> {
  const tree = toPlainTree(doc)
  // Older pages can still have references stored only on image layers.
  const all = collectLocalImageSources(tree ? [tree] : [])
  for (const src of retainedPageImageSources(doc)) all.add(src)
  return all
}

function getRootMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap(LAYOUT_MAP)
}

/** Client-only bootstrap: seeds a default root frame on a brand new doc. */
export function ensureRootFrame(doc: Y.Doc): Y.Map<unknown> {
  const root = getRootMap(doc)
  if (!root.has('id')) {
    doc.transact(() => {
      root.set('id', ROOT_ID)
      root.set('kind', 'frame')
      setFrameFields(root, DEFAULT_ROOT_FRAME_PROPS)
      root.set('children', new Y.Array())
    }, LAYOUT_MUTATION_ORIGIN)
  } else if (root.get('backgroundAuto') !== false) {
    // Older documents let the most recently used syntax theme paint the
    // entire canvas. Theme backgrounds now belong to code blocks, so clear
    // that auto-derived root color once while preserving manually chosen
    // canvas backgrounds (those already have backgroundAuto === false).
    doc.transact(() => {
      root.set('background', null)
      root.set('backgroundAuto', false)
    }, LAYOUT_MUTATION_ORIGIN)
  }
  return root
}

/** Seeds a freshly-created (still-empty) root frame from a chosen template
 * (see lib/templates.ts) -- applies the template's root-level prop overrides
 * (e.g. direction: 'row' for a side-by-side layout) and pushes its starter
 * children. Called once, right after ensureRootFrame, before the user has
 * navigated to the editor -- a no-op set of overrides/children (the "Blank"
 * template) leaves the plain default root untouched. */
export function seedRootFrame(doc: Y.Doc, template: { rootProps?: Partial<FrameProps>; children: LayoutNode[] }) {
  const root = ensureRootFrame(doc)
  doc.transact(() => {
    if (template.rootProps) {
      for (const [key, value] of Object.entries(template.rootProps)) {
        root.set(key, value)
      }
    }
    if (template.children.length > 0) {
      const children = root.get('children') as Y.Array<Y.Map<unknown>>
      const startIndex = children.length
      children.push(template.children.map(buildYNode))
      // Root defaults to canvas mode (see DEFAULT_ROOT_FRAME_PROPS) -- a
      // template's own children (e.g. Before/After's two blocks) carry no
      // x/y of their own, since they're plain flex-oriented starters, same
      // as updateFrameProps' switch-to-canvas cascade below.
      if ((root.get('childLayout') ?? DEFAULT_ROOT_FRAME_PROPS.childLayout) === 'canvas') {
        template.children.forEach((_, i) => {
          const child = children.get(startIndex + i)
          if (child.get('x') == null || child.get('y') == null) {
            const { x, y } = cascadeOffset(startIndex + i)
            child.set('x', x)
            child.set('y', y)
          }
        })
      }
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

/** Read-only: the print route must never seed data into a doc it only reads. */
export function toPlainTree(doc: Y.Doc): LayoutNode | null {
  const root = getRootMap(doc)
  if (!root.has('id')) return null
  const tree = root.toJSON() as LayoutNode
  // Read-only consumers such as the print route do not call
  // ensureRootFrame. Normalize legacy auto-themed canvases here too so an
  // export cannot resurrect the old canvas/theme coupling.
  if (tree.backgroundAuto !== false) {
    tree.background = null
    tree.backgroundAuto = false
  }
  return tree
}

export interface PageSnapshot {
  tree: LayoutNode
  content: Record<string, JSONContent>
}

export function capturePageSnapshot(doc: Y.Doc): PageSnapshot | null {
  const tree = toPlainTree(doc)
  if (!tree) return null
  const blocks = [...collectByKind(tree, 'code'), ...collectByKind(tree, 'text')]
  const content = Object.fromEntries(blocks.map(({ id }) => [
    id, staticBlockJSON(doc.getXmlFragment(blockFragmentName(id))),
  ]))
  return structuredClone({ tree, content })
}

function restoreSnapshotNode(node: LayoutNode): Y.Map<unknown> {
  const { children, ...fields } = node
  const map = new Y.Map<unknown>(Object.entries(structuredClone(fields)))
  if (children) {
    const nested = new Y.Array<Y.Map<unknown>>()
    nested.push(children.map(restoreSnapshotNode))
    map.set('children', nested)
  }
  return map
}

export function restorePageSnapshot(doc: Y.Doc, undoManager: Y.UndoManager, snapshot: PageSnapshot) {
  const root = getRootMap(doc)
  const children = root.get('children') as Y.Array<Y.Map<unknown>>
  const { children: snapshotChildren = [], ...fields } = structuredClone(snapshot.tree)
  const nodes = snapshotChildren.map(restoreSnapshotNode)
  const contentEdits = Object.entries(snapshot.content).flatMap(([id, content]) => {
    const fragment = doc.getXmlFragment(blockFragmentName(id))
    return JSON.stringify(staticBlockJSON(fragment)) === JSON.stringify(content)
      ? []
      : [prepareStaticBlockContent(fragment, content)]
  })

  retainPageImages(doc, [...pageImageSources(doc), ...collectLocalImageSources([snapshot.tree])])
  transactInUndoStep(doc, undoManager, () => {
    for (const key of root.keys()) {
      if (key !== 'children' && !Object.hasOwn(fields, key)) root.delete(key)
    }
    for (const [key, value] of Object.entries(fields)) {
      if (JSON.stringify(root.get(key)) !== JSON.stringify(value)) root.set(key, value)
    }
    children.delete(0, children.length)
    children.push(nodes)
    for (const applyContent of contentEdits) applyContent()
  })
}

function setFrameFields(map: Y.Map<unknown>, props: FrameProps) {
  map.set('direction', props.direction)
  map.set('gap', props.gap)
  map.set('padding', props.padding)
  map.set('align', props.align)
  map.set('justify', props.justify)
  map.set('background', props.background)
  map.set('backgroundAuto', props.backgroundAuto)
  map.set('radius', props.radius)
  map.set('childLayout', props.childLayout)
  // Callouts are a small, infrequently-changed list -- stored as a plain JSON
  // value (not a nested Y.Array/Y.Map tree) since they don't need per-field
  // collaborative merging, only whole-list read/replace.
  map.set('callouts', props.callouts)
  map.set('pageSize', props.pageSize)
  map.set('customPageWidthMm', props.customPageWidthMm)
  map.set('customPageHeightMm', props.customPageHeightMm)
  map.set('canvasSizeMode', props.canvasSizeMode)
}

function setCodeFields(map: Y.Map<unknown>, props: CodeBlockProps) {
  map.set('language', props.language)
  map.set('theme', props.theme)
  map.set('themeBackground', props.themeBackground)
  map.set('themeLineNumberForeground', props.themeLineNumberForeground)
  map.set('fontFamily', props.fontFamily)
  map.set('filename', props.filename)
  map.set('chromeStyle', props.chromeStyle)
  // ?? null, not left unset -- buildYNode calls this to RECONSTRUCT a node
  // (moveNode/moveNodeBeforeSibling/groupNodes/ungroupNode all delete +
  // recreate rather than mutate in place, since a Yjs shared type can only
  // ever be integrated into a doc once). Without setting this explicitly,
  // any block carrying a customChrome silently lost it on every reorder/
  // group/ungroup, since the field was never enumerated here at all.
  map.set('customChrome', props.customChrome ?? null)
  map.set('showLineNumbers', props.showLineNumbers)
  map.set('startLineNumber', props.startLineNumber)
  map.set('ligatures', props.ligatures)
  map.set('lineHeight', props.lineHeight)
  map.set('letterSpacing', props.letterSpacing)
  map.set('highlightLines', props.highlightLines)
  map.set('trimRanges', props.trimRanges)
  map.set('diffLines', props.diffLines)
}

function setTextFields(map: Y.Map<unknown>, props: TextBlockProps) {
  map.set('textFontFamily', props.textFontFamily)
  map.set('textFontSource', props.textFontSource)
  map.set('textFontWeight', props.textFontWeight)
  map.set('textFontStyle', props.textFontStyle)
  map.set('textFontSize', props.textFontSize)
  map.set('textLineHeight', props.textLineHeight)
  map.set('textLetterSpacing', props.textLetterSpacing)
  map.set('textColor', props.textColor)
  map.set('background', props.background)
  map.set('radius', props.radius)
  map.set('borderColor', props.borderColor)
  map.set('borderWidth', props.borderWidth)
  map.set('padding', props.padding)
}

function setImageFields(map: Y.Map<unknown>, props: ImageBlockProps) {
  map.set('src', props.src)
  map.set('alt', props.alt)
  map.set('radius', props.radius)
  map.set('clipShape', props.clipShape)
  map.set('cropX', props.cropX)
  map.set('cropY', props.cropY)
  map.set('cropWidth', props.cropWidth)
  map.set('cropHeight', props.cropHeight)
  map.set('intrinsicWidth', props.intrinsicWidth)
  map.set('intrinsicHeight', props.intrinsicHeight)
  map.set('aspectRatioLocked', props.aspectRatioLocked)
  map.set('retainedSources', props.retainedSources)
  map.set('opacity', props.opacity)
  map.set('brightness', props.brightness)
  map.set('contrast', props.contrast)
  map.set('saturation', props.saturation)
  map.set('hue', props.hue)
  map.set('grayscale', props.grayscale)
  map.set('blur', props.blur)
  map.set('rotation', props.rotation)
  map.set('flipHorizontal', props.flipHorizontal)
  map.set('flipVertical', props.flipVertical)
  map.set('tintColor', props.tintColor)
  map.set('tintMode', props.tintMode)
}

function findNodeMap(node: Y.Map<unknown>, id: string): Y.Map<unknown> | null {
  if (node.get('id') === id) return node
  const children = node.get('children') as Y.Array<Y.Map<unknown>> | undefined
  if (!children) return null
  for (const child of children.toArray()) {
    const found = findNodeMap(child, id)
    if (found) return found
  }
  return null
}

interface ParentInfo {
  parent: Y.Map<unknown>
  children: Y.Array<Y.Map<unknown>>
  index: number
}

function findParentInfo(node: Y.Map<unknown>, id: string): ParentInfo | null {
  const children = node.get('children') as Y.Array<Y.Map<unknown>> | undefined
  if (!children) return null
  const arr = children.toArray()
  const index = arr.findIndex((child) => child.get('id') === id)
  if (index !== -1) return { parent: node, children, index }
  for (const child of arr) {
    const found = findParentInfo(child, id)
    if (found) return found
  }
  return null
}

/**
 * Rebuilds a fresh Y.Map (+ nested Y.Arrays/Y.Maps) from a plain snapshot.
 * Needed for moveNode: Yjs shared types can only be integrated into a doc
 * once, so "moving" an item means delete + recreate, not delete + reinsert
 * the same instance. Leaf ids are preserved, so each block's actual Tiptap
 * content (a separate top-level fragment keyed by id) is untouched.
 */
function buildYNode(plain: LayoutNode): Y.Map<unknown> {
  const map = new Y.Map<unknown>()
  map.set('id', plain.id)
  map.set('kind', plain.kind)
  if (plain.label) map.set('label', plain.label)
  map.set('width', plain.width ?? null)
  map.set('height', plain.height ?? null)
  map.set('x', plain.x ?? null)
  map.set('y', plain.y ?? null)
  if (plain.kind === 'frame') {
    setFrameFields(map, {
      direction: plain.direction ?? DEFAULT_FRAME_PROPS.direction,
      gap: plain.gap ?? DEFAULT_FRAME_PROPS.gap,
      padding: plain.padding ?? DEFAULT_FRAME_PROPS.padding,
      align: plain.align ?? DEFAULT_FRAME_PROPS.align,
      justify: plain.justify ?? DEFAULT_FRAME_PROPS.justify,
      background: plain.background ?? DEFAULT_FRAME_PROPS.background,
      backgroundAuto: plain.backgroundAuto ?? DEFAULT_FRAME_PROPS.backgroundAuto,
      radius: plain.radius ?? DEFAULT_FRAME_PROPS.radius,
      childLayout: plain.childLayout ?? DEFAULT_FRAME_PROPS.childLayout,
      callouts: plain.callouts ?? DEFAULT_FRAME_PROPS.callouts,
      pageSize: plain.pageSize ?? DEFAULT_FRAME_PROPS.pageSize,
      customPageWidthMm: plain.customPageWidthMm ?? DEFAULT_FRAME_PROPS.customPageWidthMm,
      customPageHeightMm: plain.customPageHeightMm ?? DEFAULT_FRAME_PROPS.customPageHeightMm,
      canvasSizeMode: plain.canvasSizeMode ?? DEFAULT_FRAME_PROPS.canvasSizeMode,
    })
    const children = new Y.Array<Y.Map<unknown>>()
    children.push((plain.children ?? []).map(buildYNode))
    map.set('children', children)
  } else if (plain.kind === 'code') {
    setCodeFields(map, {
      language: plain.language ?? DEFAULT_CODE_BLOCK_PROPS.language,
      theme: plain.theme ?? DEFAULT_CODE_BLOCK_PROPS.theme,
      themeBackground: plain.themeBackground ?? resolveThemeBackground(plain.theme),
      themeLineNumberForeground:
        plain.themeLineNumberForeground ?? resolveThemeLineNumberForeground(plain.theme),
      fontFamily: plain.fontFamily ?? DEFAULT_CODE_BLOCK_PROPS.fontFamily,
      filename: plain.filename ?? DEFAULT_CODE_BLOCK_PROPS.filename,
      chromeStyle: plain.chromeStyle ?? DEFAULT_CODE_BLOCK_PROPS.chromeStyle,
      customChrome: plain.customChrome,
      showLineNumbers: plain.showLineNumbers ?? DEFAULT_CODE_BLOCK_PROPS.showLineNumbers,
      startLineNumber: plain.startLineNumber ?? DEFAULT_CODE_BLOCK_PROPS.startLineNumber,
      ligatures: plain.ligatures ?? DEFAULT_CODE_BLOCK_PROPS.ligatures,
      lineHeight: plain.lineHeight ?? DEFAULT_CODE_BLOCK_PROPS.lineHeight,
      letterSpacing: plain.letterSpacing ?? DEFAULT_CODE_BLOCK_PROPS.letterSpacing,
      highlightLines: plain.highlightLines ?? DEFAULT_CODE_BLOCK_PROPS.highlightLines,
      trimRanges: plain.trimRanges ?? DEFAULT_CODE_BLOCK_PROPS.trimRanges,
      diffLines: plain.diffLines ?? DEFAULT_CODE_BLOCK_PROPS.diffLines,
    })
  } else if (plain.kind === 'text') {
    setTextFields(map, {
      textFontFamily: plain.textFontFamily ?? DEFAULT_TEXT_BLOCK_PROPS.textFontFamily,
      textFontSource: plain.textFontSource ?? DEFAULT_TEXT_BLOCK_PROPS.textFontSource,
      textFontWeight: plain.textFontWeight ?? DEFAULT_TEXT_BLOCK_PROPS.textFontWeight,
      textFontStyle: plain.textFontStyle ?? DEFAULT_TEXT_BLOCK_PROPS.textFontStyle,
      textFontSize: plain.textFontSize ?? DEFAULT_TEXT_BLOCK_PROPS.textFontSize,
      textLineHeight: plain.textLineHeight ?? DEFAULT_TEXT_BLOCK_PROPS.textLineHeight,
      textLetterSpacing: plain.textLetterSpacing ?? DEFAULT_TEXT_BLOCK_PROPS.textLetterSpacing,
      textColor: plain.textColor ?? DEFAULT_TEXT_BLOCK_PROPS.textColor,
      background: plain.background ?? DEFAULT_TEXT_BLOCK_PROPS.background,
      radius: plain.radius ?? DEFAULT_TEXT_BLOCK_PROPS.radius,
      borderColor: plain.borderColor ?? DEFAULT_TEXT_BLOCK_PROPS.borderColor,
      borderWidth: plain.borderWidth ?? DEFAULT_TEXT_BLOCK_PROPS.borderWidth,
      padding: plain.padding ?? DEFAULT_TEXT_BLOCK_PROPS.padding,
    })
  } else if (plain.kind === 'image') {
    setImageFields(map, {
      src: plain.src ?? DEFAULT_IMAGE_BLOCK_PROPS.src,
      alt: plain.alt ?? DEFAULT_IMAGE_BLOCK_PROPS.alt,
      radius: plain.radius ?? DEFAULT_IMAGE_BLOCK_PROPS.radius,
      clipShape: plain.clipShape ?? DEFAULT_IMAGE_BLOCK_PROPS.clipShape,
      cropX: plain.cropX ?? DEFAULT_IMAGE_BLOCK_PROPS.cropX,
      cropY: plain.cropY ?? DEFAULT_IMAGE_BLOCK_PROPS.cropY,
      cropWidth: plain.cropWidth ?? DEFAULT_IMAGE_BLOCK_PROPS.cropWidth,
      cropHeight: plain.cropHeight ?? DEFAULT_IMAGE_BLOCK_PROPS.cropHeight,
      intrinsicWidth: plain.intrinsicWidth ?? DEFAULT_IMAGE_BLOCK_PROPS.intrinsicWidth,
      intrinsicHeight: plain.intrinsicHeight ?? DEFAULT_IMAGE_BLOCK_PROPS.intrinsicHeight,
      aspectRatioLocked: plain.aspectRatioLocked ?? DEFAULT_IMAGE_BLOCK_PROPS.aspectRatioLocked,
      retainedSources: plain.retainedSources ?? DEFAULT_IMAGE_BLOCK_PROPS.retainedSources,
      opacity: plain.opacity ?? DEFAULT_IMAGE_BLOCK_PROPS.opacity,
      brightness: plain.brightness ?? DEFAULT_IMAGE_BLOCK_PROPS.brightness,
      contrast: plain.contrast ?? DEFAULT_IMAGE_BLOCK_PROPS.contrast,
      saturation: plain.saturation ?? DEFAULT_IMAGE_BLOCK_PROPS.saturation,
      hue: plain.hue ?? DEFAULT_IMAGE_BLOCK_PROPS.hue,
      grayscale: plain.grayscale ?? DEFAULT_IMAGE_BLOCK_PROPS.grayscale,
      blur: plain.blur ?? DEFAULT_IMAGE_BLOCK_PROPS.blur,
      rotation: plain.rotation ?? DEFAULT_IMAGE_BLOCK_PROPS.rotation,
      flipHorizontal: plain.flipHorizontal ?? DEFAULT_IMAGE_BLOCK_PROPS.flipHorizontal,
      flipVertical: plain.flipVertical ?? DEFAULT_IMAGE_BLOCK_PROPS.flipVertical,
      tintColor: plain.tintColor ?? DEFAULT_IMAGE_BLOCK_PROPS.tintColor,
      tintMode: plain.tintMode ?? DEFAULT_IMAGE_BLOCK_PROPS.tintMode,
    })
  }
  return map
}

// Return the id alongside the map rather than reading it back with .get() --
// Yjs warns ("Invalid access") when you read from a type before it's been
// inserted into a document, even though the read itself is functionally fine.
function createLeafMap(kind: 'code' | 'text' | 'image', language?: string): { map: Y.Map<unknown>; id: string } {
  const id = crypto.randomUUID()
  const map = new Y.Map<unknown>()
  map.set('id', id)
  map.set('kind', kind)
  map.set('width', kind === 'code' ? DEFAULT_CODE_BLOCK_WIDTH : null)
  map.set('height', kind === 'code' ? DEFAULT_CODE_BLOCK_HEIGHT : null)
  map.set('x', null)
  map.set('y', null)
  if (kind === 'code') {
    setCodeFields(map, { ...DEFAULT_CODE_BLOCK_PROPS, language: language ?? DEFAULT_CODE_BLOCK_PROPS.language })
  } else if (kind === 'text') {
    setTextFields(map, DEFAULT_TEXT_BLOCK_PROPS)
  } else if (kind === 'image') {
    setImageFields(map, DEFAULT_IMAGE_BLOCK_PROPS)
  }
  return { map, id }
}

function createFrameMap(): { map: Y.Map<unknown>; id: string } {
  const id = crypto.randomUUID()
  const map = new Y.Map<unknown>()
  map.set('id', id)
  map.set('kind', 'frame')
  map.set('width', null)
  map.set('height', null)
  map.set('x', null)
  map.set('y', null)
  setFrameFields(map, DEFAULT_FRAME_PROPS)
  map.set('children', new Y.Array())
  return { map, id }
}

/** Small cascading offset so newly-canvas-positioned nodes don't all stack
 * exactly on top of each other -- same idea as pasting in Figma/Illustrator.
 * A grid, not a single wrapping counter: x cycles every 8 (col), y grows
 * once per full row and never wraps, so no two indices ever land on the
 * exact same (x, y) -- unlike a single `24 + (index % 8) * 16` used
 * identically for both axes, which put index 8 exactly on top of index 0. */
function cascadeOffset(index: number): { x: number; y: number } {
  const col = index % 8
  const row = Math.floor(index / 8)
  return { x: 24 + col * 16, y: 24 + row * 16 }
}

function appendChild(doc: Y.Doc, parent: Y.Map<unknown>, { map, id }: { map: Y.Map<unknown>; id: string }): string {
  doc.transact(() => {
    const children = parent.get('children') as Y.Array<Y.Map<unknown>>
    if (parent.get('childLayout') === 'canvas') {
      const { x, y } = cascadeOffset(children.length)
      map.set('x', x)
      map.set('y', y)
    }
    children.push([map])
  }, LAYOUT_MUTATION_ORIGIN)
  return id
}

export function addBlock(
  doc: Y.Doc,
  parentId: string,
  kind: 'code' | 'text' | 'image',
  language?: string
): string {
  const parent = findNodeMap(ensureRootFrame(doc), parentId)
  if (!parent) throw new Error(`Frame ${parentId} not found`)
  return appendChild(doc, parent, createLeafMap(kind, language))
}

export function addImageBlock(doc: Y.Doc, parentId: string, src: string, name: string): string {
  const parent = findNodeMap(getRootMap(doc), parentId)
  if (!parent || parent.get('kind') !== 'frame') throw new Error('The destination frame is no longer available.')
  const image = createLeafMap('image')
  image.map.set('src', src)
  image.map.set('alt', name)
  image.map.set('label', name)
  retainPageImages(doc, [src])
  return appendChild(doc, parent, image)
}

export function addFrame(doc: Y.Doc, parentId: string): string {
  const parent = findNodeMap(ensureRootFrame(doc), parentId)
  if (!parent) throw new Error(`Frame ${parentId} not found`)
  return appendChild(doc, parent, createFrameMap())
}

export function removeNode(doc: Y.Doc, id: string) {
  removeNodes(doc, [id])
}

export function removeNodes(doc: Y.Doc, ids: readonly string[]): void {
  const root = getRootMap(doc)
  const targets = ids.filter((id) => id !== ROOT_ID)
  const nodes: LayoutNode[] = []
  for (const id of targets) {
    const node = findNodeMap(root, id)
    if (node) nodes.push(node.toJSON() as LayoutNode)
  }
  if (nodes.length === 0) return

  // Retained references are recorded outside the undoable layout change.
  retainPageImages(doc, collectLocalImageSources(nodes))
  doc.transact(() => {
    for (const id of targets) {
      const info = findParentInfo(root, id)
      if (info) info.children.delete(info.index, 1)
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export function moveNode(doc: Y.Doc, id: string, direction: 'up' | 'down') {
  const root = ensureRootFrame(doc)
  if (id === ROOT_ID) return
  const info = findParentInfo(root, id)
  if (!info) return
  const { children, index } = info
  const newIndex = direction === 'up' ? index - 1 : index + 1
  if (newIndex < 0 || newIndex >= children.length) return
  doc.transact(() => {
    const plain = children.get(index).toJSON() as LayoutNode
    children.delete(index, 1)
    children.insert(newIndex, [buildYNode(plain)])
  }, LAYOUT_MUTATION_ORIGIN)
}

export function moveNodeToEdge(doc: Y.Doc, id: string, edge: 'front' | 'back') {
  const root = ensureRootFrame(doc)
  if (id === ROOT_ID) return
  const info = findParentInfo(root, id)
  if (!info) return
  const { children, index } = info
  const newIndex = edge === 'front' ? children.length - 1 : 0
  if (newIndex === index) return
  doc.transact(() => {
    const plain = children.get(index).toJSON() as LayoutNode
    children.delete(index, 1)
    children.insert(newIndex, [buildYNode(plain)])
  }, LAYOUT_MUTATION_ORIGIN)
}

/** Inserts each copied subtree just after its source in one undo step. */
export function duplicateNodes(doc: Y.Doc, undoManager: Y.UndoManager, ids: readonly string[]): string[] {
  const root = getRootMap(doc)
  const prepared = ids.flatMap((id) => {
    const info = findParentInfo(root, id)
    if (!info) return []

    const source = info.children.get(info.index).toJSON() as LayoutNode
    const isCanvas = info.parent.get('childLayout') === 'canvas'
    const plan = planNodeDuplicate(source, {
      offset: isCanvas ? { x: 24, y: 24 } : undefined,
      resetPosition: !isCanvas,
    })
    const content = plan.contentPairs.map(({ sourceId, duplicateId }) => {
      const sourceFragment = doc.getXmlFragment(blockFragmentName(sourceId))
      // Tiptap collaboration fragments contain only XmlElement/XmlText.
      const children = sourceFragment.toArray().map((item) => item.clone()) as Array<Y.XmlElement | Y.XmlText>
      return { duplicateId, children }
    })
    return [{ info, plan, content, node: buildYNode(plan.node) }]
  })
  if (prepared.length === 0) return []

  retainPageImages(doc, collectLocalImageSources(prepared.map(({ plan }) => plan.node)))
  // Insert right to left within each parent so earlier source indexes stay valid.
  const insertionOrder = [...prepared].sort((a, b) => b.info.index - a.info.index)
  transactInUndoStep(doc, undoManager, () => {
    for (const { info, content, node } of insertionOrder) {
      for (const { duplicateId, children } of content) {
        if (children.length === 0) continue
        doc.getXmlFragment(blockFragmentName(duplicateId)).insert(0, children)
      }
      info.children.insert(info.index + 1, [node])
    }
  })

  return prepared.map(({ plan }) => plan.node.id)
}

// The system clipboard holds an identifier for these in-memory snapshots.
// Keeping the rich content and blobs here allows repeated layer pastes.
//
// Each entry keeps the ORIGINAL (unmodified) node snapshot plus its content
// captured as plain ProseMirror JSON, keyed by their ORIGINAL ids -- not
// re-keyed yet. Re-keying (via planNodeDuplicate, which mints fresh random
// ids on every call) happens fresh on each paste, so pasting the same
// clipboard repeatedly produces independent nodes instead of colliding ids.
// Content is captured as plain JSON rather than cloned Y types: a cloned
// Y.XmlText/Y.XmlElement is only readable once integrated into a doc (see
// Y.XmlText.clone()'s own doc comment), so a clone held across a possibly
// multi-paste gesture can't itself be safely re-cloned on each paste -- see
// setStaticBlockContent's doc comment in lib/tiptap/static-block-document.ts.
interface ClipboardEntry {
  node: LayoutNode
  content: Map<string, JSONContent>
}
interface ClipboardSnapshot {
  clipboardId?: string
  source: Y.Doc
  entries: ClipboardEntry[]
  images: ReadonlyMap<string, Blob>
}

let nodeClipboard: ClipboardSnapshot | null = null
let pendingClipboard: { clipboardId?: string; snapshot: Promise<ClipboardSnapshot> } | null = null

export function hasClipboardContent(clipboardId: string): boolean {
  return pendingClipboard?.clipboardId === clipboardId || nodeClipboard?.clipboardId === clipboardId
}

export async function copyNodesToClipboard(
  doc: Y.Doc,
  ids: string[],
  { readImage = readUploadedImage, onCopied, clipboardId }: {
    readImage?: (src: string) => Promise<Blob>
    onCopied?: () => void
    clipboardId?: string
  } = {},
): Promise<boolean> {
  const root = ensureRootFrame(doc)
  const entries: ClipboardEntry[] = []
  for (const id of ids) {
    if (id === ROOT_ID) continue
    const map = findNodeMap(root, id)
    if (!map) continue
    const node = map.toJSON() as LayoutNode
    const content = new Map<string, JSONContent>()
    const collect = (current: LayoutNode) => {
      if (current.kind === 'code' || current.kind === 'text') {
        const fragment = doc.getXmlFragment(blockFragmentName(current.id))
        content.set(current.id, staticBlockJSON(fragment))
      }
      current.children?.forEach(collect)
    }
    collect(node)
    entries.push({ node, content })
  }
  if (entries.length === 0) {
    nodeClipboard = null
    pendingClipboard = null
    return false
  }

  const sources = collectLocalImageSources(entries.map(({ node }) => node), false)
  const images = new Map<string, Blob>()
  async function captureImages(): Promise<ClipboardSnapshot> {
    for (const src of sources) images.set(src, await readImage(src))
    return { clipboardId, source: doc, entries, images }
  }

  // Keep Blob handles in this tab's clipboard. Purging a source page can
  // remove its IndexedDB entries as soon as this read finishes.
  const capture = {
    clipboardId,
    snapshot: sources.size ? withImageStorageLock(captureImages, 'shared') : captureImages(),
  }
  pendingClipboard = capture
  try {
    const snapshot = await capture.snapshot
    if (pendingClipboard !== capture) return false
    nodeClipboard = snapshot
    onCopied?.()
    return true
  } catch (error) {
    if (pendingClipboard !== capture) return false
    throw error
  } finally {
    if (pendingClipboard === capture) pendingClipboard = null
  }
}

export interface ClipboardPasteOptions {
  images?: ImageWriteStorage
  canCommit?: () => boolean
  clipboardId?: string
}

export async function pasteClipboard(
  doc: Y.Doc,
  parentId: string,
  options: ClipboardPasteOptions & { undoManager?: Y.UndoManager } = {},
): Promise<string[]> {
  const { clipboardId } = options
  const clipboard = pendingClipboard && (!clipboardId || pendingClipboard.clipboardId === clipboardId)
    ? await pendingClipboard.snapshot
    : nodeClipboard
  if (!clipboard || (clipboardId && clipboard.clipboardId !== clipboardId)) return []
  const { source, entries, images } = clipboard

  function getDestinationFrame() {
    if (doc.isDestroyed || options.canCommit?.() === false) {
      throw new Error('The destination page is no longer available.')
    }
    const root = getRootMap(doc)
    // A new page can accept a root paste once its images are ready.
    if (parentId === ROOT_ID && !root.has('id')) return root
    const parent = findNodeMap(root, parentId)
    if (!parent || parent.get('kind') !== 'frame') {
      throw new Error('The destination frame is no longer available.')
    }
    return parent
  }

  function insert(copies: ReadonlyMap<string, string>): string[] {
    const parent = getDestinationFrame()
    ensureRootFrame(doc)
    const isCanvas = parent.get('childLayout') === 'canvas'
    const prepared = entries.map((entry) => {
      const plan = planNodeDuplicate(entry.node, {
        offset: isCanvas ? { x: 24, y: 24 } : undefined,
        resetPosition: !isCanvas,
      })
      if (copies.size > 0) {
        for (const image of collectByKind(plan.node, 'image')) {
          if (image.src) image.src = copies.get(image.src) ?? image.src
        }
      }
      return { plan, content: entry.content, node: buildYNode(plan.node) }
    })

    retainPageImages(doc, collectLocalImageSources(prepared.map(({ plan }) => plan.node)))
    // Start the undo step at insertion, after any asynchronous image copies.
    transactInUndoStep(doc, options.undoManager, () => {
      for (const { plan, content } of prepared) {
        for (const { sourceId, duplicateId } of plan.contentPairs) {
          const storedContent = content.get(sourceId)
          if (!storedContent) continue
          setStaticBlockContent(doc.getXmlFragment(blockFragmentName(duplicateId)), storedContent)
        }
      }
      const children = parent.get('children') as Y.Array<Y.Map<unknown>>
      children.push(prepared.map(({ node }) => node))
    })
    return prepared.map(({ plan }) => plan.node.id)
  }

  if (source === doc) return insert(new Map())
  return withCopiedImageSources(entries.map(({ node }) => node), insert, {
    beforeCopy: getDestinationFrame,
    async readImage(src) {
      const blob = images.get(src)
      if (!blob) throw new Error('The copied image is unavailable.')
      return blob
    },
    storage: options.images,
  })
}

/**
 * Drag-and-drop reordering: moves `draggedId` to sit where `targetId`
 * currently is, among the same parent's children. Cross-parent dragging
 * (moving a block into a different frame) isn't supported yet -- dropping
 * on a node in a different frame is a silent no-op.
 */
export function moveNodeBeforeSibling(doc: Y.Doc, draggedId: string, targetId: string) {
  if (draggedId === targetId || draggedId === ROOT_ID || targetId === ROOT_ID) return
  const root = ensureRootFrame(doc)
  const draggedInfo = findParentInfo(root, draggedId)
  const targetInfo = findParentInfo(root, targetId)
  if (!draggedInfo || !targetInfo || draggedInfo.children !== targetInfo.children) return

  const { children, index } = draggedInfo
  let insertAt = targetInfo.index
  if (insertAt === index) return
  doc.transact(() => {
    const plain = children.get(index).toJSON() as LayoutNode
    children.delete(index, 1)
    if (insertAt > index) insertAt -= 1
    children.insert(insertAt, [buildYNode(plain)])
  }, LAYOUT_MUTATION_ORIGIN)
}

export function updateFrameProps(
  doc: Y.Doc,
  id: string,
  patch: Partial<FrameProps>,
  measuredChildren: Readonly<Record<string, NodeGeometry>> = {}
) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node || node.get('kind') !== 'frame') return
  const switchingToCanvas = patch.childLayout === 'canvas' && node.get('childLayout') !== 'canvas'
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      node.set(key, value)
    }
    // Explicit frame backgrounds are never controlled by syntax themes.
    if ('background' in patch) node.set('backgroundAuto', false)
    // Switching from flow to free-form captures every child's measured
    // parent-local position before absolute positioning takes over. If a
    // measurement is unavailable, retain previous coordinates or fall back
    // to a non-overlapping cascade.
    if (switchingToCanvas) {
      const children = node.get('children') as Y.Array<Y.Map<unknown>> | undefined
      if (children) {
        const childMaps = children.toArray()
        const positions = planFlexToCanvasPositions(
          id,
          childMaps.map((child) => ({
            id: child.get('id') as string,
            x: child.get('x') as number | null | undefined,
            y: child.get('y') as number | null | undefined,
          })),
          measuredChildren
        )
        childMaps.forEach((child) => {
          const position = positions[child.get('id') as string]
          if (!position) return
          child.set('x', position.x)
          child.set('y', position.y)
        })
      }
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export function updateCodeProps(
  doc: Y.Doc,
  id: string,
  patch: Partial<CodeBlockProps>,
  { addToHistory = true } = {},
) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node || node.get('kind') !== 'code') return
  doc.transact((transaction) => {
    if (!addToHistory) transaction.meta.set('addToHistory', false)
    for (const [key, value] of Object.entries(patch)) {
      node.set(key, value)
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export function updateTextProps(doc: Y.Doc, id: string, patch: Partial<TextBlockProps>) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node || node.get('kind') !== 'text') return
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      node.set(key, value)
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export type GutterClickMode = 'highlight' | 'diff' | 'trim'

/** Clicking a gutter line number cycles that line's state for whichever
 * mode is currently selected (see the Inspector's "Gutter click sets"
 * control) -- one shared interaction primitive reused three ways. Highlight
 * and trim are plain in/out toggles; diff cycles none -> add -> remove ->
 * none, since a line can be in one of three diff states, not two. */
export function cycleGutterLine(doc: Y.Doc, blockId: string, lineNumber: number, mode: GutterClickMode) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, blockId)
  if (!node || node.get('kind') !== 'code') return
  doc.transact(() => {
    if (mode === 'highlight') {
      const current = (node.get('highlightLines') as Array<[number, number]> | undefined) ?? []
      node.set('highlightLines', toggleLine(current, lineNumber))
    } else if (mode === 'trim') {
      const current = (node.get('trimRanges') as Array<[number, number]> | undefined) ?? []
      node.set('trimRanges', toggleLine(current, lineNumber))
    } else {
      const current = (node.get('diffLines') as Record<number, 'add' | 'remove'> | undefined) ?? {}
      const next = { ...current }
      if (next[lineNumber] === undefined) next[lineNumber] = 'add'
      else if (next[lineNumber] === 'add') next[lineNumber] = 'remove'
      else delete next[lineNumber]
      node.set('diffLines', next)
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export function updateImageProps(
  doc: Y.Doc,
  id: string,
  patch: Partial<ImageBlockProps> & { label?: string }
): boolean {
  if (doc.isDestroyed) return false
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node || node.get('kind') !== 'image') return false
  if ('src' in patch || 'retainedSources' in patch) {
    const image = node.toJSON() as LayoutNode
    retainPageImages(doc, [
      image.src,
      ...(image.retainedSources ?? []),
      patch.src,
      ...(patch.retainedSources ?? []),
    ])
  }
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      node.set(key, value)
    }
  }, LAYOUT_MUTATION_ORIGIN)
  return true
}

export function updateNodeLabel(doc: Y.Doc, id: string, label: string | undefined) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node) return
  doc.transact(() => {
    const next = label?.trim()
    if (next) node.set('label', next)
    else node.delete('label')
  }, LAYOUT_MUTATION_ORIGIN)
}

/** Explicit size override via resize handles -- works on any node kind.
 * Passing null for a dimension resets it to "size to content". */
export function updateNodeSize(doc: Y.Doc, id: string, size: { width?: number | null; height?: number | null }) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, id)
  if (!node) return
  doc.transact(() => {
    if ('width' in size) {
      node.set('width', size.width == null ? null : Math.max(MIN_NODE_SIZE, Math.round(size.width)))
    }
    if ('height' in size) {
      node.set('height', size.height == null ? null : Math.max(MIN_NODE_SIZE, Math.round(size.height)))
    }
  }, LAYOUT_MUTATION_ORIGIN)
}

export interface LayerPositionUpdate extends PositionPatch {
  id: string
}

/** Moves the affected layers together in one undo step. */
export function updateNodePositions(doc: Y.Doc, undoManager: Y.UndoManager, positions: readonly LayerPositionUpdate[]) {
  if (doc.isDestroyed) return
  const root = getRootMap(doc)
  const changes = positions.flatMap(({ id, x, y }) => {
    const node = findNodeMap(root, id)
    if (!node) return []
    const nextX = x !== (node.get('x') ?? 0) ? x : undefined
    const nextY = y !== (node.get('y') ?? 0) ? y : undefined
    return nextX !== undefined || nextY !== undefined ? [{ node, x: nextX, y: nextY }] : []
  })
  if (changes.length === 0) return

  transactInUndoStep(doc, undoManager, () => {
    for (const { node, x, y } of changes) {
      if (x !== undefined) node.set('x', x)
      if (y !== undefined) node.set('y', y)
    }
  })
}

/** Saves size and position together when a resize moves an edge. */
export function updateNodeGeometry(
  doc: Y.Doc,
  undoManager: Y.UndoManager,
  id: string,
  size: SizePatch,
  position?: PositionPatch
) {
  if (doc.isDestroyed) return
  const node = findNodeMap(getRootMap(doc), id)
  if (!node) return
  const fields: Array<[string, number | string]> = []
  if (size.width !== undefined) fields.push(['width', Math.max(MIN_NODE_SIZE, Math.round(size.width))])
  if (size.height !== undefined) fields.push(['height', Math.max(MIN_NODE_SIZE, Math.round(size.height))])
  if (id === ROOT_ID && fields.length > 0) fields.push(['canvasSizeMode', 'custom'])
  if (position?.x !== undefined) fields.push(['x', Math.max(0, Math.round(position.x))])
  if (position?.y !== undefined) fields.push(['y', Math.max(0, Math.round(position.y))])
  const changes = fields.filter(([key, value]) => node.get(key) !== value)
  if (changes.length === 0) return

  transactInUndoStep(doc, undoManager, () => {
    for (const [key, value] of changes) node.set(key, value)
  })
}

/**
 * Wraps N sibling nodes (must share the same parent) into a new canvas-mode
 * child frame, positioned at their bounding box's top-left, each child's x/y
 * rewritten relative to that new origin -- so moving/resizing the group
 * frame moves everything inside it for free. Only meaningful for children of
 * a canvas-mode parent (siblings without x/y have nothing to preserve).
 * No-ops if fewer than 2 ids resolve to siblings under the same parent.
 */
export function groupNodes(
  doc: Y.Doc,
  undoManager: Y.UndoManager,
  rawIds: readonly string[],
  measured: Readonly<Record<string, NodeGeometry>>
): string | null {
  if (doc.isDestroyed) return null
  const ids = [...new Set(rawIds)]
  if (ids.length < 2) return null
  const root = getRootMap(doc)
  const infos = ids.map((id) => findParentInfo(root, id)).filter((i): i is ParentInfo => i !== null)
  if (infos.length !== ids.length) return null
  const { parent, children } = infos[0]
  if (parent.get('childLayout') !== 'canvas') return null
  if (!infos.every((i) => i.children === children)) return null
  if (ids.some((id) => measured[id]?.parentId !== parent.get('id'))) return null

  // The sibling order determines which layer paints on top.
  const indices = infos.map(({ index }) => index).sort((a, b) => a - b)
  const plainNodes = indices.map((index) => children.get(index).toJSON() as LayoutNode)
  if (plainNodes.some(({ x, y }) => x == null || y == null)) return null

  const bounds = computeGroupBounds(ids, measured)
  if (!bounds) return null
  const groupId = crypto.randomUUID()
  const groupPlain: LayoutNode = {
    id: groupId,
    kind: 'frame',
    x: bounds.x,
    y: bounds.y,
    width: Math.max(MIN_NODE_SIZE, Math.ceil(bounds.width)),
    height: Math.max(MIN_NODE_SIZE, Math.ceil(bounds.height)),
    ...DEFAULT_FRAME_PROPS,
    padding: 0,
    childLayout: 'canvas',
    children: plainNodes.map((node) => {
      const box = measured[node.id]
      return { ...node, x: box.x - bounds.x, y: box.y - bounds.y }
    }),
  }
  const groupMap = buildYNode(groupPlain)

  transactInUndoStep(doc, undoManager, () => {
    // Delete highest index first so earlier indices stay valid mid-loop.
    const last = indices.length - 1
    for (let i = last; i >= 0; i--) children.delete(indices[i], 1)
    // Keep the group at the frontmost selected layer's former stacking position.
    children.insert(indices[last] - last, [groupMap])
  })
  return groupId
}

/** Unwraps a frame, transfers its callouts to the parent, and returns the
 * layers to select. For an empty frame, select its parent. */
export function ungroupNode(
  doc: Y.Doc,
  undoManager: Y.UndoManager,
  groupId: string,
  measuredOffset?: FrameOffset,
): string[] | null {
  if (doc.isDestroyed || groupId === ROOT_ID) return null
  const info = findParentInfo(getRootMap(doc), groupId)
  if (!info) return null
  const groupNode = info.children.get(info.index)
  if (groupNode.get('kind') !== 'frame') return null
  const groupPlain = groupNode.toJSON() as LayoutNode
  const originX = groupPlain.x ?? 0
  const originY = groupPlain.y ?? 0
  const children = groupPlain.children ?? []
  const restoredChildren = children.map((child) => buildYNode({
    ...child,
    x: child.x != null ? child.x + originX : child.x,
    y: child.y != null ? child.y + originY : child.y,
  }))
  const parentId = info.parent.get('id')
  const parentIsCanvas = info.parent.get('childLayout') === 'canvas'
  const calloutOffset = measuredOffset && measuredOffset.parentId === parentId
    ? measuredOffset
    : { x: parentIsCanvas ? originX : 0, y: parentIsCanvas ? originY : 0 }
  const callouts = groupPlain.callouts ?? []

  transactInUndoStep(doc, undoManager, () => {
    info.children.delete(info.index, 1)
    info.children.insert(info.index, restoredChildren)
    if (callouts.length > 0) {
      const existing = (info.parent.get('callouts') as CalloutAnnotation[] | undefined) ?? []
      info.parent.set('callouts', [...existing, ...callouts.map((callout) => ({
        ...callout,
        dx: callout.dx + calloutOffset.x,
        dy: callout.dy + calloutOffset.y,
        targetId: callout.targetId === groupId ? null : callout.targetId,
      }))])
    }
  })
  if (children.length > 0) return children.map(({ id }) => id)
  return [typeof parentId === 'string' ? parentId : ROOT_ID]
}

// Callouts are stored as a plain JSON array value on the owning frame (see
// setFrameFields) rather than a nested Y.Array/Y.Map tree -- small,
// infrequently-changed lists that don't need field-level collaborative
// merging, only whole-list read/replace. Both Inspector (the "+ Callout"
// action) and the Callout component (drag-to-reposition, text edits) call
// these directly, the same way Inspector already calls updateFrameProps/
// updateCodeProps directly rather than going through page-level callbacks.

export function addCallout(doc: Y.Doc, frameId: string): string | null {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, frameId)
  if (!node || node.get('kind') !== 'frame') return null
  const id = crypto.randomUUID()
  const callout: CalloutAnnotation = { id, targetId: null, dx: 40, dy: 40, text: '' }
  doc.transact(() => {
    const existing = (node.get('callouts') as CalloutAnnotation[] | undefined) ?? []
    node.set('callouts', [...existing, callout])
  }, LAYOUT_MUTATION_ORIGIN)
  return id
}

export function updateCallout(doc: Y.Doc, frameId: string, calloutId: string, patch: Partial<CalloutAnnotation>) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, frameId)
  if (!node || node.get('kind') !== 'frame') return
  doc.transact(() => {
    const existing = (node.get('callouts') as CalloutAnnotation[] | undefined) ?? []
    node.set(
      'callouts',
      existing.map((c) => (c.id === calloutId ? { ...c, ...patch } : c))
    )
  }, LAYOUT_MUTATION_ORIGIN)
}

export function removeCallout(doc: Y.Doc, frameId: string, calloutId: string) {
  const root = ensureRootFrame(doc)
  const node = findNodeMap(root, frameId)
  if (!node || node.get('kind') !== 'frame') return
  doc.transact(() => {
    const existing = (node.get('callouts') as CalloutAnnotation[] | undefined) ?? []
    node.set(
      'callouts',
      existing.filter((c) => c.id !== calloutId)
    )
  }, LAYOUT_MUTATION_ORIGIN)
}
