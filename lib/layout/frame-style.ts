import type { CSSProperties } from 'react'
import type { LayoutNode } from './types'

/** Default authored text uses currentColor. When a user gives a frame an
 * explicit background, provide a readable inherited foreground for that
 * default without touching any explicitly formatted text color. Null canvas
 * backgrounds continue to use the app's light/dark foreground token. */
function foregroundForBackground(background: string | null | undefined): string | undefined {
  if (!background) return undefined
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(background)
  if (!match) return undefined
  const channels = match.slice(1).map((channel) => Number.parseInt(channel, 16) / 255)
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  )
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue
  return luminance > 0.179 ? '#111111' : '#ffffff'
}

/** The live canvas and static export use the same sizing and positioning boxes.
 * The outer box sets explicit dimensions and hosts controls such as resize
 * handles. The inner wrapper owns scrolling and clipping so those controls
 * remain visible and clickable outside the content bounds.
 */
export function outerBoxStyle(node: LayoutNode): CSSProperties {
  const style: CSSProperties = {}
  if (node.width != null) {
    style.width = `${node.width}px`
    style.flexShrink = 0
  }
  if (node.height != null) {
    style.height = `${node.height}px`
  }
  return style
}

export type OverflowBehavior = 'scroll' | 'clip'

/** Keeps resized content inside the outer geometry box. Width-only resizing
 * needs overflow just as much as height-only resizing does: a long `pre`
 * line otherwise paints through the right edge with no scrollbar or fade.
 * Interactive nodes remain scrollable; static export copies clip at the
 * authored bounds so browser scrollbar chrome is not captured in PNG/PDF. */
export function contentOverflowStyle(
  node: LayoutNode,
  overflowBehavior: OverflowBehavior = 'scroll'
): CSSProperties {
  if (node.width == null && node.height == null) return {}
  return {
    ...(node.width != null && { width: '100%', minWidth: 0 }),
    ...(node.height != null && { height: '100%', minHeight: 0 }),
    overflow: overflowBehavior === 'scroll' ? 'auto' : 'hidden',
  }
}

/** Background/radius/border for a text block's own outer box -- unlike
 * frames, a text leaf has no separate outer/inner split (no children to
 * clip), so this is applied directly on its single wrapper element by both
 * the live canvas (frame-node.tsx) and the static export renderer. */
export function textBlockDecorationStyle(node: LayoutNode): CSSProperties {
  return {
    background: node.background ?? undefined,
    color: foregroundForBackground(node.background),
    borderRadius: node.radius ?? 0,
    ...(node.borderWidth && { border: `${node.borderWidth}px solid ${node.borderColor ?? 'var(--border)'}` }),
  }
}

export function frameOuterStyle(node: LayoutNode): CSSProperties {
  return {
    background: node.background ?? undefined,
    color: foregroundForBackground(node.background),
    borderRadius: node.radius ?? 0,
    ...outerBoxStyle(node),
  }
}

export function frameInnerStyle(
  node: LayoutNode,
  overflowBehavior: OverflowBehavior = 'scroll'
): CSSProperties {
  const isCanvas = node.childLayout === 'canvas'
  const base: CSSProperties = {
    display: 'flex',
    flexDirection: node.direction ?? 'column',
    gap: node.gap ?? 0,
    padding: node.padding ?? 0,
    alignItems: node.align ?? 'flex-start',
    justifyContent: node.justify ?? 'flex-start',
    // Canvas children are absolute relative to this content viewport. Keeping
    // the wrapper in normal flow preserves a frame's intrinsic width when
    // only its height is explicit; an absolute `inset: 0` wrapper made such
    // frames collapse horizontally because it contributed no intrinsic size.
    position: isCanvas ? 'relative' : undefined,
    // Canvas children can be freely dragged past the frame's own bounds --
    // clip them at the frame edge instead of scrolling, regardless of
    // whether the frame has an explicit size.
    ...(isCanvas && { overflow: 'hidden' }),
  }
  if (node.width == null && node.height == null) return base
  return {
    ...base,
    ...(node.width != null && { width: '100%', minWidth: 0 }),
    ...(node.height != null && { height: '100%', minHeight: 0 }),
    overflow: isCanvas || overflowBehavior === 'clip' ? 'hidden' : 'auto',
  }
}
