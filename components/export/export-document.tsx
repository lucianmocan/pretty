import type { ReactNode } from 'react'
import type { JSONContent } from '@tiptap/core'
import { renderToReactElement } from '@tiptap/static-renderer'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { CanvasRoot } from '@/components/canvas/canvas-root'
import { CodeChrome } from '@/components/editor/code-chrome'
import {
  contentOverflowStyle,
  frameInnerStyle,
  frameOuterStyle,
  outerBoxStyle,
  textBlockDecorationStyle,
} from '@/lib/layout/frame-style'
import type { ChildLayout, LayoutNode } from '@/lib/layout/types'
import {
  resolveThemeBackground,
  resolveThemeForeground,
  resolveThemeLineNumberForeground,
} from '@/lib/presets/custom-syntax-themes'
import { baseExtensions } from '@/lib/tiptap/extensions'
import { blockFragmentName } from '@/lib/yjs/doc-store'
import { ROOT_ID, type PageSnapshot } from '@/lib/yjs/layout-store'
import type { SyntaxStyleRange } from '@/lib/shiki/token-types'
import { plainTextFromDocument, withSyntaxRanges } from '@/lib/tiptap/syntax-document'
import { codeLineFontSizes } from '@/lib/tiptap/line-font-sizes'
import { fontFamiliesInDocument, type GoogleFontFamily } from '@/lib/google-fonts'
import { GoogleFontStylesheet } from '@/components/editor/google-font-loader'
import { textBlockStyle } from '@/lib/layout/text-style'
import type { PageNumberSettings } from '@/lib/documents/manifest'
import { CanvasPageNumber } from '@/components/canvas/canvas-page-number'
import { LocalImageVisual } from '@/components/export/local-image-visual'
import type { PageVersionChange } from '@/lib/documents/page-version-diff'

export type ExportSyntaxSnapshots = Record<string, SyntaxStyleRange[]>
type ReadBlockContent = (id: string) => JSONContent
interface SnapshotPreviewOptions {
  highlights: ReadonlyMap<string, PageVersionChange['kind']>
  imageUrls: ReadonlyMap<string, string>
  onImageSettled: (id: string) => void
}

function canvasPositionStyle(node: LayoutNode, isRoot: boolean, parentChildLayout: ChildLayout) {
  if (isRoot || parentChildLayout !== 'canvas') return undefined
  return { position: 'absolute' as const, left: node.x ?? 0, top: node.y ?? 0 }
}

function autoSizeClasses(node: LayoutNode): string[] {
  return [
    node.width == null ? 'scripture-auto-width' : '',
    node.height == null ? 'scripture-auto-height' : '',
  ].filter(Boolean)
}

function renderCallouts(node: LayoutNode): ReactNode {
  return (node.callouts ?? []).map((callout) => (
    <div key={callout.id} className="scripture-callout" style={{ left: callout.dx, top: callout.dy }}>
      <div className="scripture-callout-tail" />
      <span className="scripture-callout-text">{callout.text}</span>
    </div>
  ))
}

function renderNode(
  node: LayoutNode,
  readContent: ReadBlockContent,
  syntaxSnapshots: ExportSyntaxSnapshots,
  parentChildLayout: ChildLayout = 'flex',
  pageNumber?: { number: number; settings: PageNumberSettings },
  preview?: SnapshotPreviewOptions,
): ReactNode {
  const highlight = preview?.highlights.get(node.id)
  if (node.kind === 'frame') {
    const isRoot = node.id === ROOT_ID
    const childLayout = node.childLayout ?? 'flex'
    return (
      <div
        key={node.id}
        data-version-change={highlight}
        className={[
          'scripture-frame',
          isRoot && 'scripture-card',
          childLayout === 'canvas' && 'scripture-frame-canvas',
          ...autoSizeClasses(node),
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ ...frameOuterStyle(node), ...canvasPositionStyle(node, isRoot, parentChildLayout) }}
      >
        <div
          className={isRoot
            ? 'scripture-frame-content scripture-page-number-host'
            : 'scripture-frame-content'}
          style={frameInnerStyle(node, 'clip')}
        >
          {(node.children ?? []).map((child) => renderNode(child, readContent, syntaxSnapshots, childLayout, undefined, preview))}
          {isRoot && pageNumber && (
            <CanvasPageNumber number={pageNumber.number} settings={pageNumber.settings} />
          )}
        </div>
        {renderCallouts(node)}
      </div>
    )
  }

  const positionStyle = canvasPositionStyle(node, false, parentChildLayout)
  if (node.kind === 'image') {
    const src = node.src && (preview ? preview.imageUrls.get(node.src) : node.src)
    const onSettled = preview && (() => preview.onImageSettled(node.id))
    return (
      <div
        key={node.id}
        data-version-change={highlight}
        data-version-image-change={highlight ? '' : undefined}
        className={['scripture-leaf', ...autoSizeClasses(node)].join(' ')}
        style={{ ...outerBoxStyle(node), ...positionStyle }}
      >
        <div className="scripture-leaf-content" style={contentOverflowStyle(node, 'clip')}>
          {src && (
            <LocalImageVisual
              src={src}
              onLoad={onSettled}
              onError={onSettled}
              alt={node.alt ?? ''}
              radius={node.radius ?? 0}
              clipShape={node.clipShape ?? 'none'}
              cropX={node.cropX ?? 0}
              cropY={node.cropY ?? 0}
              cropWidth={node.cropWidth ?? 1}
              cropHeight={node.cropHeight ?? 1}
              intrinsicWidth={node.intrinsicWidth}
              intrinsicHeight={node.intrinsicHeight}
              frameWidth={node.width}
              frameHeight={node.height}
              aspectRatioLocked={node.aspectRatioLocked ?? true}
              opacity={node.opacity}
              brightness={node.brightness}
              contrast={node.contrast}
              saturation={node.saturation}
              hue={node.hue}
              grayscale={node.grayscale}
              blur={node.blur}
              rotation={node.rotation}
              flipHorizontal={node.flipHorizontal}
              flipVertical={node.flipVertical}
              tintColor={node.tintColor}
              tintMode={node.tintMode}
            />
          )}
        </div>
      </div>
    )
  }

  const sourceDocJSON = readContent(node.id)
  const docJSON =
    node.kind === 'code' && syntaxSnapshots[node.id]
      ? withSyntaxRanges(sourceDocJSON, syntaxSnapshots[node.id])
      : sourceDocJSON
  const content = renderToReactElement({ content: docJSON, extensions: baseExtensions() })
  if (node.kind !== 'code') {
    return (
      <div
        key={node.id}
        data-version-change={highlight}
        className={[
          'scripture-leaf',
          node.id.endsWith(' can brand') && 'scripture-brand-wordmark',
          ...autoSizeClasses(node),
        ].filter(Boolean).join(' ')}
        style={{ ...outerBoxStyle(node), ...textBlockDecorationStyle(node), ...positionStyle }}
      >
        <div
          className="scripture-leaf-content"
          style={{ ...contentOverflowStyle(node, 'clip'), ...(node.padding && { padding: node.padding }) }}
        >
          <div
            className="scripture-text-editor"
            style={textBlockStyle({
              textFontFamily: node.textFontFamily,
              textFontSource: node.textFontSource,
              textFontWeight: node.textFontWeight,
              textFontStyle: node.textFontStyle,
              textFontSize: node.textFontSize,
              textLineHeight: node.textLineHeight,
              textLetterSpacing: node.textLetterSpacing,
              textColor: node.textColor,
            })}
          >
            {content}
          </div>
        </div>
      </div>
    )
  }

  const lineCount = plainTextFromDocument(docJSON).split('\n').length
  return (
    <div
      key={node.id}
      data-version-change={highlight}
      className={['scripture-leaf', 'scripture-code-leaf', ...autoSizeClasses(node)].join(' ')}
      style={{
        ...outerBoxStyle(node),
        background: node.themeBackground ?? resolveThemeBackground(node.theme),
        ...positionStyle,
      }}
    >
      <div className="scripture-leaf-content" style={contentOverflowStyle(node, 'clip')}>
        <CodeChrome
          fontFamily={node.fontFamily ?? 'geist-mono'}
          filename={node.filename ?? ''}
          chromeStyle={node.chromeStyle ?? 'none'}
          customChrome={node.customChrome}
          showLineNumbers={node.showLineNumbers ?? false}
          lineNumberColor={
            node.themeLineNumberForeground ?? resolveThemeLineNumberForeground(node.theme)
          }
          foregroundColor={resolveThemeForeground(node.theme)}
          lineCount={lineCount}
          lineFontSizes={codeLineFontSizes(docJSON)}
          startLineNumber={node.startLineNumber ?? 1}
          ligatures={node.ligatures ?? true}
          lineHeight={node.lineHeight ?? 1.65}
          letterSpacing={node.letterSpacing ?? 0}
          highlightLines={node.highlightLines ?? []}
          trimRanges={node.trimRanges ?? []}
          diffLines={node.diffLines ?? {}}
        >
          <div
            className="scripture-code-editor"
            style={{ color: resolveThemeForeground(node.theme) }}
          >
            {content}
          </div>
        </CodeChrome>
      </div>
    </div>
  )
}

/** Walks every text block for the font families selected from the given
 * source, shared by ExportDocument's Google Fonts collection and
 * BrowserExportPage's device-font-embedding collection. */
export function collectExportFontFamilies(
  node: LayoutNode,
  ydoc: Y.Doc,
  source: 'google' | 'system',
  families: Set<string>
) {
  collectFontFamilies(node, (id) => yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment(blockFragmentName(id))), source, families)
}

function collectFontFamilies(
  node: LayoutNode,
  readContent: ReadBlockContent,
  source: 'google' | 'system',
  families: Set<string>,
) {
  if (node.kind === 'frame') {
    for (const child of node.children ?? []) collectFontFamilies(child, readContent, source, families)
    return
  }
  if (node.kind !== 'text') return
  const document = readContent(node.id)
  for (const family of fontFamiliesInDocument(document, source, node.textFontFamily, node.textFontSource)) {
    families.add(family)
  }
}

export function ExportDocument({
  tree,
  ydoc,
  margin,
  syntaxSnapshots = {},
  pageNumber,
  fontCatalog,
}: {
  tree: LayoutNode
  ydoc: Y.Doc
  margin?: number
  syntaxSnapshots?: ExportSyntaxSnapshots
  pageNumber?: { number: number; settings: PageNumberSettings }
  fontCatalog?: GoogleFontFamily[]
}) {
  const googleFonts = new Set<string>()
  collectExportFontFamilies(tree, ydoc, 'google', googleFonts)
  if (pageNumber?.settings.typography.fontSource === 'google') {
    googleFonts.add(pageNumber.settings.typography.fontFamily)
  }
  return (
    <>
      <GoogleFontStylesheet families={[...googleFonts]} catalog={fontCatalog} />
      <CanvasRoot
        printMode
        pageSize={tree.pageSize}
        customPageWidthMm={tree.customPageWidthMm}
        customPageHeightMm={tree.customPageHeightMm}
        exportMarginPx={margin}
      >
        {renderNode(tree, (id) => yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment(blockFragmentName(id))), syntaxSnapshots, 'flex', pageNumber)}
      </CanvasRoot>
    </>
  )
}

export function PageSnapshotPreview({
  snapshot,
  highlights,
  imageUrls,
  onImageSettled,
  syntaxSnapshots,
  pageNumber,
}: {
  snapshot: PageSnapshot
  syntaxSnapshots: ExportSyntaxSnapshots
  pageNumber?: { number: number; settings: PageNumberSettings }
} & SnapshotPreviewOptions) {
  const readContent: ReadBlockContent = (id) => snapshot.content[id] ?? { type: 'doc', content: [] }
  const googleFonts = new Set<string>()
  collectFontFamilies(snapshot.tree, readContent, 'google', googleFonts)
  return (
    <>
      <GoogleFontStylesheet families={[...googleFonts]} />
      <div className="scripture-canvas-root print-mode">
        {renderNode(snapshot.tree, readContent, syntaxSnapshots, 'flex', pageNumber, { highlights, imageUrls, onImageSettled })}
      </div>
    </>
  )
}
