import assert from 'node:assert/strict'
import test from 'node:test'
import { imageEffectStyles, normalizeImageEffects } from '../lib/layout/image-effects.ts'

test('image adjustments default to a visually neutral state', () => {
  assert.deepEqual(normalizeImageEffects({}), {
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
  })
  assert.deepEqual(imageEffectStyles({}), { frame: {}, image: {} })
})

test('rotation and flip produce a combined transform on the frame, not the image filter', () => {
  assert.deepEqual(imageEffectStyles({ rotation: 90, flipHorizontal: true }), {
    frame: { transform: 'rotate(90deg) scaleX(-1)' },
    image: {},
  })
  assert.deepEqual(imageEffectStyles({ flipHorizontal: true, flipVertical: true }), {
    frame: { transform: 'scaleX(-1) scaleY(-1)' },
    image: {},
  })
})

test('rotation wraps around 360 instead of clamping', () => {
  assert.equal(normalizeImageEffects({ rotation: -10 }).rotation, 350)
  assert.equal(normalizeImageEffects({ rotation: 370 }).rotation, 10)
  assert.equal(normalizeImageEffects({ rotation: Number.NaN }).rotation, 0)
})

test('image adjustments produce non-destructive CSS shared by canvas and export', () => {
  assert.deepEqual(
    imageEffectStyles({
      opacity: 45,
      brightness: 120,
      contrast: 90,
      saturation: 140,
      hue: -20,
      grayscale: 15,
      blur: 2.5,
    }),
    {
      frame: { opacity: 0.45 },
      image: {
        filter: 'brightness(120%) contrast(90%) saturate(140%) hue-rotate(-20deg) grayscale(15%) blur(2.5px)',
      },
    }
  )
})

test('invalid image adjustments are clamped before reaching CSS', () => {
  assert.deepEqual(normalizeImageEffects({ opacity: -5, brightness: 900, hue: Number.NaN, blur: 40 }), {
    opacity: 0,
    brightness: 200,
    contrast: 100,
    saturation: 100,
    hue: 0,
    grayscale: 0,
    blur: 20,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    tintColor: null,
    tintMode: 'duotone',
  })
})

function decodedTintFilter(styles: ReturnType<typeof imageEffectStyles>): string {
  const filter = styles.image.filter as string
  const match = filter.match(/url\("(.+)"\)/)
  assert.ok(match, 'expected a url(...) filter')
  return decodeURIComponent(match[1])
}

test('an invalid or missing tint color produces no filter', () => {
  assert.deepEqual(imageEffectStyles({ tintColor: null }), { frame: {}, image: {} })
  assert.deepEqual(imageEffectStyles({ tintColor: 'not-a-color' }), { frame: {}, image: {} })
  assert.equal(normalizeImageEffects({ tintColor: 'not-a-color' }).tintColor, null)
})

test('silhouette tint forces a constant color regardless of source pixels, keeping alpha', () => {
  const svg = decodedTintFilter(imageEffectStyles({ tintColor: '#ff0000', tintMode: 'silhouette' }))
  assert.match(svg, /feColorMatrix type='matrix' values='0 0 0 0 1 {2}0 0 0 0 0 {2}0 0 0 0 0 {2}0 0 0 1 0'/)
})

test('duotone tint maps white to the full tint color and black to black', () => {
  const svg = decodedTintFilter(imageEffectStyles({ tintColor: '#00ff00', tintMode: 'duotone' }))
  // Row order is R,G,B,A -- green-only output means the R and B rows are all
  // zero and the G row carries the standard luminance weights.
  assert.match(svg, /feColorMatrix type='matrix' values='0 0 0 0 0 {2}0\.2126 0\.7152 0\.0722 0 0 {2}0 0 0 0 0 {2}0 0 0 1 0'/)
})

test('tintMode defaults to duotone for any unrecognized value', () => {
  // @ts-expect-error -- exercising invalid input from outside TS's reach (e.g. legacy persisted data)
  assert.equal(normalizeImageEffects({ tintColor: '#fff', tintMode: 'nonsense' }).tintMode, 'duotone')
})
