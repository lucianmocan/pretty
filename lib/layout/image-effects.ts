import type { CSSProperties } from 'react'
import type { ImageTintMode } from './types'

export interface ImageEffectProps {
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

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

function hexToRgb01(hex: string): [number, number, number] {
  const normalized = hex.slice(1)
  const value = normalized.length === 3
    ? normalized.split('').map((c) => c + c).join('')
    : normalized
  const parsed = Number.parseInt(value, 16)
  return [((parsed >> 16) & 255) / 255, ((parsed >> 8) & 255) / 255, (parsed & 255) / 255]
}

// Both modes are a single feColorMatrix -- no feFlood/feComposite needed:
// 'silhouette' keeps the source alpha but forces RGB to a constant color
// (row = [0,0,0,0,channel]); 'duotone' maps standard luminance weights onto
// [0,tintColor] by scaling each row by the target channel (a source pixel's
// luminance L lands at L * tintChannel -- white maps to the full tint color,
// black stays black, matching a familiar duotone photo effect). Encoded as a
// self-contained `data:` SVG filter so it drops straight into a normal CSS
// `filter` list alongside brightness/contrast/etc, with no separate <svg>
// element needed in the DOM.
function tintFilterUrl(tintColor: string, tintMode: ImageTintMode): string | null {
  if (!HEX_COLOR_RE.test(tintColor)) return null
  const [r, g, b] = hexToRgb01(tintColor)
  const matrix = tintMode === 'silhouette'
    ? `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`
    : [
      [0.2126 * r, 0.7152 * r, 0.0722 * r, 0, 0],
      [0.2126 * g, 0.7152 * g, 0.0722 * g, 0, 0],
      [0.2126 * b, 0.7152 * b, 0.0722 * b, 0, 0],
      [0, 0, 0, 1, 0],
    ].map((row) => row.join(' ')).join('  ')
  // color-interpolation-filters="sRGB" is required -- SVG filters default to
  // linearRGB, which would make this matrix math not match the sRGB hex
  // color the user actually picked.
  const svg = `<svg xmlns='http://www.w3.org/2000/svg'>`
    + `<filter id='t' color-interpolation-filters='sRGB'>`
    + `<feColorMatrix type='matrix' values='${matrix}'/>`
    + `</filter></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}#t")`
}

export interface ImageEffectPreview {
  nodeId: string
  effects: ImageEffectProps
}

function finiteClamped(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

// Rotation wraps rather than clamps -- -10deg is a valid angle (350deg), not
// an out-of-range one -- so it stays usable from a slider that can be
// dragged past either end, or a typed negative value.
function normalizeRotation(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return ((value % 360) + 360) % 360
}

export function normalizeImageEffects(props: ImageEffectProps) {
  return {
    opacity: finiteClamped(props.opacity, 100, 0, 100),
    brightness: finiteClamped(props.brightness, 100, 0, 200),
    contrast: finiteClamped(props.contrast, 100, 0, 200),
    saturation: finiteClamped(props.saturation, 100, 0, 200),
    hue: finiteClamped(props.hue, 0, -180, 180),
    grayscale: finiteClamped(props.grayscale, 0, 0, 100),
    blur: finiteClamped(props.blur, 0, 0, 20),
    rotation: normalizeRotation(props.rotation),
    flipHorizontal: props.flipHorizontal === true,
    flipVertical: props.flipVertical === true,
    tintColor: typeof props.tintColor === 'string' && HEX_COLOR_RE.test(props.tintColor) ? props.tintColor : null,
    tintMode: (props.tintMode === 'silhouette' ? 'silhouette' : 'duotone') as ImageTintMode,
  }
}

export function imageEffectStyles(props: ImageEffectProps): {
  frame: CSSProperties
  image: CSSProperties
} {
  const effects = normalizeImageEffects(props)
  const filters = [
    effects.brightness !== 100 && `brightness(${effects.brightness}%)`,
    effects.contrast !== 100 && `contrast(${effects.contrast}%)`,
    effects.saturation !== 100 && `saturate(${effects.saturation}%)`,
    effects.hue !== 0 && `hue-rotate(${effects.hue}deg)`,
    effects.grayscale !== 0 && `grayscale(${effects.grayscale}%)`,
    effects.blur !== 0 && `blur(${effects.blur}px)`,
    effects.tintColor && tintFilterUrl(effects.tintColor, effects.tintMode),
  ].filter(Boolean)
  const transforms = [
    effects.rotation !== 0 && `rotate(${effects.rotation}deg)`,
    effects.flipHorizontal && 'scaleX(-1)',
    effects.flipVertical && 'scaleY(-1)',
  ].filter(Boolean)
  return {
    frame: {
      ...(effects.opacity !== 100 && { opacity: effects.opacity / 100 }),
      ...(transforms.length > 0 && { transform: transforms.join(' ') }),
    },
    image: filters.length > 0 ? { filter: filters.join(' ') } : {},
  }
}
