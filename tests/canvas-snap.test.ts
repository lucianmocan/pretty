import assert from 'node:assert/strict'
import test from 'node:test'
import { snapPosition, snapResize } from '../lib/layout/canvas-snap.ts'

test('chooses the nearest sibling alignment instead of the last nearby match', () => {
  const result = snapPosition(
    { x: 104, y: 40, width: 20, height: 20 },
    [
      { x: 100, y: 100, width: 20, height: 20 },
      { x: 109, y: 200, width: 20, height: 20 },
    ]
  )

  assert.equal(result.x, 100)
  assert.deepEqual(result.guides.x, [100, 110, 120])
})

test('uses the supplied local threshold so snapping stays screen-pixel consistent across zoom', () => {
  const dragged = { x: 105, y: 40, width: 20, height: 20 }
  const siblings = [{ x: 100, y: 100, width: 20, height: 20 }]

  assert.equal(snapPosition(dragged, siblings, undefined, 6).x, 100)
  assert.equal(snapPosition(dragged, siblings, undefined, 3).x, 104)
})

test('keeps sibling snapping active beyond the container boundary', () => {
  const result = snapPosition(
    { x: -3, y: 20, width: 20, height: 20 },
    [{ x: -2, y: 100, width: 20, height: 20 }],
    { width: 200, height: 200 }
  )

  assert.equal(result.x, -2)
  assert.deepEqual(result.guides.x, [-2, 8, 18])
})

test('snaps the dragged center to both parent frame center axes', () => {
  const result = snapPosition(
    { x: 146, y: 91, width: 100, height: 60 },
    [],
    { width: 400, height: 240 }
  )

  assert.deepEqual(result, {
    x: 150,
    y: 90,
    guides: { x: [200], y: [120] },
  })
})

test('prefers a closer sibling over the parent center axis', () => {
  const result = snapPosition(
    { x: 143, y: 20, width: 100, height: 40 },
    [{ x: 142, y: 100, width: 100, height: 40 }],
    { width: 400, height: 240 }
  )

  assert.equal(result.x, 142)
  assert.deepEqual(result.guides.x, [142, 192, 242])
})

test('snaps to continue an equal sibling gap', () => {
  const result = snapPosition(
    { x: 96, y: 200, width: 20, height: 20 },
    [
      { x: 20, y: 20, width: 20, height: 20 },
      { x: 60, y: 80, width: 20, height: 20 },
    ]
  )

  assert.equal(result.x, 100)
  assert.deepEqual(result.guides.x, [80])
})

test('snaps to equal gaps on both sides inside an opening', () => {
  const result = snapPosition(
    { x: 74, y: 200, width: 20, height: 20 },
    [
      { x: 20, y: 20, width: 20, height: 20 },
      { x: 120, y: 80, width: 20, height: 20 },
    ]
  )

  assert.equal(result.x, 70)
  assert.deepEqual(result.guides.x, [40, 120])
})

test('resize: dragging the east edge snaps width to a sibling edge, leaving x untouched', () => {
  // Right edge (target) starts at 10 + 96 = 106 -- a sibling whose left
  // edge is at 110 is within the default threshold of 6.
  const result = snapResize(
    { x: 10, y: 10, width: 96, height: 40 },
    { right: true },
    [{ x: 110, y: 0, width: 50, height: 20 }]
  )

  assert.equal(result.x, 10)
  assert.equal(result.width, 100)
  assert.deepEqual(result.guides, { x: [110], y: [] })
})

test('resize: dragging the west edge snaps the left edge, keeping the opposite edge fixed', () => {
  // Right edge starts at 110 + 96 = 206 and must stay put -- only the left
  // edge (target 110) moves, to the sibling's left edge at 108 (within the
  // default threshold of 6). New width is the now-fixed right edge (206)
  // minus the snapped x (108).
  const result = snapResize(
    { x: 110, y: 10, width: 96, height: 40 },
    { left: true },
    [{ x: 108, y: 0, width: 50, height: 20 }]
  )

  assert.equal(result.x, 108)
  assert.equal(result.width, 98)
  assert.deepEqual(result.guides, { x: [108], y: [] })
})

test('resize: a corner drag can snap both axes independently', () => {
  const result = snapResize(
    { x: 0, y: 0, width: 96, height: 46 },
    { right: true, bottom: true },
    [{ x: 40, y: 40, width: 60, height: 10 }]
  )

  assert.equal(result.width, 100)
  assert.equal(result.height, 50)
  assert.deepEqual(result.guides, { x: [100], y: [50] })
})

test('resize: a non-dragged edge is never consulted, even when it would otherwise match', () => {
  // The sibling's edges sit exactly on this box's TOP (y=20) -- an obvious
  // match if `top` were being dragged. Only `bottom` is active here, so
  // that match must be ignored entirely: no y change, no guide.
  const result = snapResize(
    { x: 0, y: 20, width: 50, height: 30 },
    { bottom: true },
    [{ x: 0, y: 20, width: 50, height: 1 }]
  )

  assert.equal(result.y, 20)
  assert.equal(result.height, 30)
  assert.deepEqual(result.guides, { x: [], y: [] })
})

test('resize: a match outside the threshold is ignored', () => {
  const result = snapResize(
    { x: 0, y: 0, width: 90, height: 40 },
    { right: true },
    [{ x: 200, y: 0, width: 10, height: 10 }],
    6
  )

  assert.equal(result.width, 90)
  assert.deepEqual(result.guides.x, [])
})

test('resize: a snap that would shrink the box below the minimum size is rejected', () => {
  const result = snapResize(
    // Right edge (target) is at 10 + 25 = 35.
    { x: 10, y: 0, width: 25, height: 40 },
    { right: true },
    // The sibling's left edge (x=33) is within the default threshold of 35,
    // but snapping there would make width 33 - 10 = 23, under MIN_NODE_SIZE
    // (32) -- this candidate must be skipped, leaving width unchanged. Its
    // right edge (133) is far outside the threshold either way.
    [{ x: 33, y: 0, width: 100, height: 5 }]
  )

  assert.equal(result.width, 25)
  assert.deepEqual(result.guides.x, [])
})
