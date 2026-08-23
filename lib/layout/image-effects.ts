import type { CSSProperties } from 'react'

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
