import { DEFAULT_LANGUAGE, DEFAULT_THEME, DEFAULT_FONT_KEY, THEME_PREVIEWS } from '../presets.ts'

export type FlexDirection = 'row' | 'column'
export type FlexAlign = 'flex-start' | 'center' | 'flex-end' | 'stretch'
export type FlexJustify = 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around'

// Whether a frame's direct children flow via the flex properties below
// (default, unchanged behavior) or are freely positioned via their own
// explicit x/y -- see lib/layout/frame-style.ts and components/canvas/frame-node.tsx.
export type ChildLayout = 'flex' | 'canvas'

// A small floating arrow+caption anchored near a point or a sibling's edge.
// Lives on the frame that owns the canvas area it's drawn over, not as its
// own LayoutNode -- it has no children/content of its own beyond a caption.
export interface CalloutAnnotation {
  id: string
  // Node this callout points at, if any -- the arrow is drawn from (dx, dy)
  // toward that node's nearest edge. Null means a free-floating callout with
  // no arrow target.
  targetId: string | null
  dx: number
  dy: number
  text: string
}

// Only meaningful on a page's root frame -- the exported PDF page this
// document's content sits on. 'content' (default) matches every prior
// export: an exact-content-size page with no margin. The others put that
// same content onto a fixed-size page instead of resizing it to fill one
// (see app/api/export/route.ts).
export type PageSize = 'content' | 'a4' | 'letter' | 'custom'
export type CanvasSizeMode =
  | 'auto'
  | 'slides-16-9'
  | 'slides-4-3'
  | 'square'
  | 'portrait-4-5'
  | 'story-9-16'
  | 'custom'

export interface FrameProps {
  direction: FlexDirection
  gap: number
  padding: number
  align: FlexAlign
  justify: FlexJustify
  background: string | null
  // Kept for backwards compatibility with documents created when syntax
  // themes also controlled the canvas background. New documents never use
  // that coupling; ensureRootFrame clears the old auto-derived value.
  backgroundAuto: boolean
  radius: number
  childLayout: ChildLayout
  callouts: CalloutAnnotation[]
  pageSize: PageSize
  customPageWidthMm: number
  customPageHeightMm: number
  canvasSizeMode: CanvasSizeMode
}

export type LayoutNodeKind = 'frame' | 'code' | 'text' | 'image'

// Window chrome around a code block: traffic-light dots, a VS Code-style
// tab, a plain terminal bar, a user-designed custom one, or none at all.
// Replaces the old boolean showChrome outright (local-only data, no
// migration system to preserve).
export type ChromeStyle = 'mac' | 'vscode-tab' | 'terminal' | 'custom' | 'none'

// A small fixed icon set a custom chrome bar can show -- resolved to an
// actual lucide-react component in components/editor/code-chrome.tsx (the
// only consumer), never stored as a component reference itself since this
// whole object round-trips through JSON (the Yjs doc, localStorage).
export type ChromeIconKey = 'none' | 'file-code' | 'terminal' | 'folder' | 'code' | 'braces'

// A user-designed window chrome bar. Stored WHOLE on the code block that
// uses it (CodeBlockProps.customChrome below) -- not just a ref to a saved
// library entry by id -- so the print/export route's fresh, localStorage-
// less browser context can still render it exactly like the live editor
// does. lib/presets/custom-chrome-styles.ts's localStorage CRUD is only a
// reusable "library" a user picks from and copies out of (same pattern as
// lib/presets/style-presets.ts), not the live source of truth for a block
// that's already using one.
export interface CustomChromeStyle {
  id: string
  name: string
  barBackground: string
  barBorderColor: string
  textColor: string
  // null = no traffic-light-style dots row at all.
  dotColors: [string, string, string] | null
  icon: ChromeIconKey
  filenamePosition: 'inline' | 'tab'
  radius: number
}

/**
 * Plain, JSON-serializable tree shape -- what you get back from
 * rootMap.toJSON() (see lib/yjs/layout-store.ts). Not the Yjs types
 * themselves, which is what mutation helpers operate on directly.
 */
export interface LayoutNode {
  id: string
  kind: LayoutNodeKind
  // Optional user-facing name shown in the Layers panel. Older documents
  // omit it and use a content-aware fallback label.
  label?: string
  // any kind -- explicit size override via resize handles; null/undefined
  // means "size to content" (the default, flex-driven behavior).
  width?: number | null
  height?: number | null
  // any kind -- explicit position, only meaningful when the PARENT frame has
  // childLayout: 'canvas'. Null/undefined means "not yet positioned" (the
  // node is assigned an initial x/y the moment its parent switches modes).
  x?: number | null
  y?: number | null
  // frame-only
  direction?: FlexDirection
  gap?: number
  // Also doubles as the text-only inner padding field below -- no reason to
  // duplicate a plain numeric padding under a second name.
  padding?: number
  align?: FlexAlign
  justify?: FlexJustify
  // Also doubles as the text-only background field below (only visible
  // there via the text block's own "Background" Inspector section) -- no
  // reason to duplicate a plain optional color under a second name.
  background?: string | null
  backgroundAuto?: boolean
  // Also doubles as the image-only corner-radius field (only visible there
  // when clipShape is 'none') and the text-only corner-radius field below --
  // no reason to duplicate a plain numeric corner radius under a second name.
  radius?: number
  childLayout?: ChildLayout
  callouts?: CalloutAnnotation[]
  pageSize?: PageSize
  customPageWidthMm?: number
  customPageHeightMm?: number
  canvasSizeMode?: CanvasSizeMode
  children?: LayoutNode[]
  // code-only
  language?: string
  theme?: string
  themeBackground?: string
  themeLineNumberForeground?: string
  fontFamily?: string
  filename?: string
  chromeStyle?: ChromeStyle
  customChrome?: CustomChromeStyle
  showLineNumbers?: boolean
  startLineNumber?: number
  ligatures?: boolean
  lineHeight?: number
  letterSpacing?: number
  // Each tuple is an inclusive 1-based [start, end] line range.
  highlightLines?: Array<[number, number]>
  trimRanges?: Array<[number, number]>
  // 1-based line number -> diff marker for that line.
  diffLines?: Record<number, 'add' | 'remove'>
  // text-only -- deliberately separate from the code properties above.
  // Google and system font family names are stored verbatim so newly-added
  // or device-specific families do not require a document migration.
  textFontFamily?: string
  textFontSource?: TextFontSource
  textFontWeight?: number
  textFontStyle?: TextFontStyle
  textFontSize?: number
  textLineHeight?: number
  textLetterSpacing?: number
  textColor?: string
  // text-only -- background/radius reuse the shared frame-only fields above.
  borderColor?: string | null
  borderWidth?: number
  // image-only
  src?: string
  alt?: string
  clipShape?: ImageClipShape
  // Normalized [0,1] window into the image's own natural bounds -- 0,0,1,1
  // is "uncropped" (the whole image). See components/canvas/image-block.tsx
  // for how this is rendered.
  cropX?: number
  cropY?: number
  cropWidth?: number
  cropHeight?: number
  // Natural source dimensions captured by the crop picker. The shared
  // canvas/export SVG renderer uses their aspect ratio to preserve pixels
  // when a cropped frame is resized to a different shape.
  intrinsicWidth?: number
  intrinsicHeight?: number
  // Keeps resize gestures and Inspector dimension edits on the source/crop
  // aspect ratio. Older documents omit this and intentionally default to
  // locked so image and rendered-PDF frames continue to match their media.
  aspectRatioLocked?: boolean
  // Prior uploads still reachable through Yjs undo. They remain owned by
  // this page until the page/document resource cleanup can delete them.
  retainedSources?: string[]
  opacity?: number
  brightness?: number
  contrast?: number
  saturation?: number
  hue?: number
  grayscale?: number
  blur?: number
  rotation?: number
  flipHorizontal?: boolean
  flipVertical?: boolean
  tintColor?: string | null
  tintMode?: ImageTintMode
}

export type TextFontSource = 'local' | 'google' | 'system'
export type TextFontStyle = 'normal' | 'italic'

export interface TextBlockProps {
  textFontFamily: string
  textFontSource: TextFontSource
  textFontWeight: number
  textFontStyle: TextFontStyle
  textFontSize: number
  textLineHeight: number
  textLetterSpacing: number
  textColor: string
  // Shared with FrameProps/ImageBlockProps -- see LayoutNode's doc comments.
  background: string | null
  radius: number
  borderColor: string | null
  borderWidth: number
  padding: number
}

export interface CodeBlockProps {
  language: string
  theme: string
  themeBackground: string
  themeLineNumberForeground: string
  fontFamily: string
  filename: string
  chromeStyle: ChromeStyle
  customChrome?: CustomChromeStyle
  showLineNumbers: boolean
  startLineNumber: number
  ligatures: boolean
  lineHeight: number
  letterSpacing: number
  highlightLines: Array<[number, number]>
  trimRanges: Array<[number, number]>
  diffLines: Record<number, 'add' | 'remove'>
}

/* Real authored dimensions for newly created surfaces. Unlike the visual
   auto-size floors in globals.css, the code-block values are persisted on a
   new node so selection geometry and the Inspector never report 0 × 0. */
export const DEFAULT_CANVAS_WIDTH = 1200
export const DEFAULT_CANVAS_HEIGHT = 800
export const DEFAULT_CODE_BLOCK_WIDTH = 640
export const DEFAULT_CODE_BLOCK_HEIGHT = 360

export const DEFAULT_CODE_BLOCK_PROPS: CodeBlockProps = {
  language: DEFAULT_LANGUAGE,
  theme: DEFAULT_THEME,
  themeBackground: THEME_PREVIEWS[DEFAULT_THEME].bg,
  themeLineNumberForeground: THEME_PREVIEWS[DEFAULT_THEME].lineNumber,
  fontFamily: DEFAULT_FONT_KEY,
  filename: '',
  chromeStyle: 'none',
  showLineNumbers: false,
  startLineNumber: 1,
  ligatures: true,
  lineHeight: 1.65,
  letterSpacing: 0,
  highlightLines: [],
  trimRanges: [],
  diffLines: {},
}

export const DEFAULT_TEXT_BLOCK_PROPS: TextBlockProps = {
  textFontFamily: 'Geist Sans',
  textFontSource: 'local',
  textFontWeight: 400,
  textFontStyle: 'normal',
  textFontSize: 16,
  textLineHeight: 1.5,
  textLetterSpacing: 0,
  textColor: 'currentColor',
  background: null,
  radius: 0,
  borderColor: null,
  borderWidth: 0,
  padding: 0,
}

// Non-rectangular preset masks (see lib/layout/image-shapes.ts for the
// actual clip-path values) -- 'none' means a plain rectangle, optionally
// rounded via `radius` below.
export type ImageClipShape = 'none' | 'circle' | 'ellipse' | 'triangle' | 'diamond' | 'hexagon' | 'star'

export interface ImageBlockProps {
  src: string
  alt: string
  radius: number
  clipShape: ImageClipShape
  cropX: number
  cropY: number
  cropWidth: number
  cropHeight: number
  intrinsicWidth: number
  intrinsicHeight: number
  aspectRatioLocked: boolean
  retainedSources: string[]
  opacity: number
  brightness: number
  contrast: number
  saturation: number
  hue: number
  grayscale: number
  blur: number
  // Degrees, normalized to [0, 360). A pure visual transform -- it does not
  // affect the frame's own stored width/height, crop window, or resize
  // handles, which all keep operating on the un-rotated box (see
  // components/canvas/image-visual.tsx's frame-level transform).
  rotation: number
  flipHorizontal: boolean
  flipVertical: boolean
  // Recolors the image via an SVG feColorMatrix filter (see
  // lib/layout/image-effects.ts) -- null means untinted. `tintMode` only
  // matters once a color is set.
  tintColor: string | null
  tintMode: ImageTintMode
}

// 'silhouette' discards the image's own colors entirely and flood-fills its
// alpha shape with tintColor -- suits icon-style transparent PNGs. 'duotone'
// maps luminance onto a black-to-tintColor gradient, preserving shading --
// suits photos too, at the cost of only ever producing a one-color tint
// rather than a literal per-pixel recolor.
export type ImageTintMode = 'silhouette' | 'duotone'

export const DEFAULT_IMAGE_BLOCK_PROPS: ImageBlockProps = {
  src: '',
  alt: '',
  radius: 0,
  clipShape: 'none',
  cropX: 0,
  cropY: 0,
  cropWidth: 1,
  cropHeight: 1,
  intrinsicWidth: 0,
  intrinsicHeight: 0,
  aspectRatioLocked: true,
  retainedSources: [],
  opacity: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  grayscale: 0,
  blur: 0,
  rotation: 0,
  flipHorizontal: false,
  flipVertical: false,
  tintColor: null,
  tintMode: 'duotone',
}

export const DEFAULT_FRAME_PROPS: FrameProps = {
  direction: 'column',
  gap: 16,
  // A nested frame with zero padding puts its own hover controls at almost
  // the same absolute position as its child's, making the frame's controls
  // unclickable (the child's, painted later, wins). A small default gives
  // both their own space; users can still set 0 explicitly via the Inspector.
  padding: 8,
  align: 'flex-start',
  justify: 'flex-start',
  background: null,
  backgroundAuto: false,
  radius: 0,
  childLayout: 'flex',
  callouts: [],
  pageSize: 'content',
  customPageWidthMm: 210,
  customPageHeightMm: 297,
  canvasSizeMode: 'auto',
}

export const DEFAULT_ROOT_FRAME_PROPS: FrameProps = {
  direction: 'column',
  gap: 16,
  padding: 28,
  align: 'flex-start',
  justify: 'flex-start',
  background: null,
  backgroundAuto: false,
  radius: 12,
  // New documents default to Free-form (canvas-mode) -- freely positioning
  // blocks is this app's main differentiator, so a brand new document
  // should land there instead of Flex, which was really just the technical
  // default before Free-form existed.
  childLayout: 'canvas',
  callouts: [],
  pageSize: 'content',
  customPageWidthMm: 210,
  customPageHeightMm: 297,
  canvasSizeMode: 'auto',
}
