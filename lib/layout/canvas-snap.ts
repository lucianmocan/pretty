const GRID_SIZE = 8
const SNAP_THRESHOLD = 6
// Intentionally duplicates resize-geometry.ts's MIN_NODE_SIZE rather than
// importing it -- this module is otherwise dependency-free, and its own test
// suite (tests/canvas-snap.test.ts) runs under a plain Node ESM loader that
// can't resolve this project's extensionless relative imports transitively
// (see lib/yjs/doc-store.ts for the same constraint), unlike the real
// Next.js/webpack build.
const MIN_RESIZE_SIZE = 32

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface SnapResult {
  x: number
  y: number
  // Parent-local coordinates of any guide lines to draw for the duration of
  // the drag -- one axis position per matched alignment.
  guides: { x: number[]; y: number[] }
}

interface SnapCandidate {
  position: number
  guide: number
  distance: number
}

function equalGapCandidates(
  draggedSize: number,
  siblings: Array<[start: number, size: number]>
): Array<{ position: number; guide: number }> {
  const sorted = [...siblings].sort((a, b) => a[0] - b[0])
  const candidates: Array<{ position: number; guide: number }> = []
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const [firstStart, firstSize] = sorted[index]
    const [secondStart, secondSize] = sorted[index + 1]
    const firstEnd = firstStart + firstSize
    const secondEnd = secondStart + secondSize
    const gap = secondStart - firstEnd
    if (gap < 0) continue

    // Continue an existing equal gap before or after a sibling pair.
    const after = secondEnd + gap
    const before = firstStart - gap - draggedSize
    candidates.push({ position: after, guide: secondEnd })
    candidates.push({ position: before, guide: firstStart })

    // Center the dragged box in an existing opening, producing equal gaps
    // on both sides. Duplicate candidates retain both boundary guides.
    if (secondStart - firstEnd >= draggedSize) {
      const between = (firstEnd + secondStart - draggedSize) / 2
      candidates.push({ position: between, guide: firstEnd })
      candidates.push({ position: between, guide: secondStart })
    }
  }
  return candidates
}

function nearestAlignment(
  draggedStart: number,
  draggedSize: number,
  siblingStartsAndSizes: Array<[start: number, size: number]>,
  threshold: number,
  fixedCandidates: Array<{ position: number; guide: number }> = []
): { position: number; guides: number[] } | null {
  const draggedOffsets = [0, draggedSize / 2, draggedSize]
  // Fixed candidates come first so a parent-center alignment wins an exact
  // distance tie with a sibling. That makes the artboard's primary axes feel
  // stable instead of changing based on sibling DOM order.
  const candidates: SnapCandidate[] = fixedCandidates.map(({ position, guide }) => ({
    position,
    guide,
    distance: Math.abs(position - draggedStart),
  }))

  for (const [siblingStart, siblingSize] of siblingStartsAndSizes) {
    const siblingEdges = [siblingStart, siblingStart + siblingSize / 2, siblingStart + siblingSize]
    for (const draggedOffset of draggedOffsets) {
      for (const guide of siblingEdges) {
        const position = guide - draggedOffset
        candidates.push({
          position,
          guide,
          distance: Math.abs(position - draggedStart),
        })
      }
    }
  }

  const nearest = candidates.reduce<SnapCandidate | null>(
    (best, candidate) => (!best || candidate.distance < best.distance ? candidate : best),
    null
  )
  if (!nearest || nearest.distance > threshold) return null

  // Equal-sized boxes often align on two or three edges at once. Preserve
  // every guide belonging to the winning position, but never show guides
  // from other nearby candidates that did not actually determine the snap.
  const guides = Array.from(
    new Set(
      candidates
        .filter((candidate) => Math.abs(candidate.position - nearest.position) < 0.001)
        .map((candidate) => candidate.guide)
    )
  )
  return { position: nearest.position, guides }
}

/**
 * Snaps a dragged box's position to the nearest grid line, then to sibling
 * edges/centers or the parent frame's center axes if within a small threshold
 * (an alignment match wins over plain grid snapping) -- the same "smart
 * guides" technique design tools use, scoped down to axis-aligned comparisons.
 *
 * When `containerSize` is given, it also seeds a center-alignment candidate
 * (the box's x/y snaps to the container's own horizontal/vertical center,
 * same as it would to a sibling's center) -- it does not clamp the result.
 * Canvas content is allowed to be dragged past the container's edges; the
 * frame's own `overflow: hidden` (see frameInnerStyle in frame-style.ts)
 * clips anything that ends up outside, so it's a visual clip, not a hard
 * boundary on where a block can be positioned.
 *
 * `snapThreshold` is expressed in the same parent-local coordinate system as
 * the boxes. The caller divides the desired screen-pixel threshold by canvas
 * zoom, keeping the interaction equally forgiving at every zoom level.
 */
export function snapPosition(
  dragged: Box,
  siblings: Box[],
  containerSize?: { width: number; height: number },
  snapThreshold = SNAP_THRESHOLD
): SnapResult {
  let x = Math.round(dragged.x / GRID_SIZE) * GRID_SIZE
  let y = Math.round(dragged.y / GRID_SIZE) * GRID_SIZE
  let guideX: number[] = []
  let guideY: number[] = []

  const xAlignment = nearestAlignment(
    dragged.x,
    dragged.width,
    siblings.map((sibling): [number, number] => [sibling.x, sibling.width]),
    snapThreshold,
    [
      ...(containerSize
        ? [{ position: (containerSize.width - dragged.width) / 2, guide: containerSize.width / 2 }]
        : []),
      ...equalGapCandidates(
        dragged.width,
        siblings.map((sibling): [number, number] => [sibling.x, sibling.width])
      ),
    ]
  )
  const yAlignment = nearestAlignment(
    dragged.y,
    dragged.height,
    siblings.map((sibling): [number, number] => [sibling.y, sibling.height]),
    snapThreshold,
    [
      ...(containerSize
        ? [{ position: (containerSize.height - dragged.height) / 2, guide: containerSize.height / 2 }]
        : []),
      ...equalGapCandidates(
        dragged.height,
        siblings.map((sibling): [number, number] => [sibling.y, sibling.height])
      ),
    ]
  )
  if (xAlignment) {
    x = xAlignment.position
    guideX = xAlignment.guides
  }
  if (yAlignment) {
    y = yAlignment.position
    guideY = yAlignment.guides
  }

  return { x, y, guides: { x: guideX, y: guideY } }
}

export interface ResizeSnapEdges {
  left?: boolean
  right?: boolean
  top?: boolean
  bottom?: boolean
}

export interface ResizeSnapResult {
  x: number
  y: number
  width: number
  height: number
  guides: { x: number[]; y: number[] }
}

function nearestEdge(target: number, siblingEdges: number[], threshold: number): number | null {
  let best: { edge: number; distance: number } | null = null
  for (const edge of siblingEdges) {
    const distance = Math.abs(edge - target)
    if (distance <= threshold && (!best || distance < best.distance)) best = { edge, distance }
  }
  return best?.edge ?? null
}

/**
 * Snaps only the edge(s) actually being dragged (per `edges`) to the nearest
 * sibling edge within `threshold` -- the resize equivalent of snapPosition's
 * "smart guides", scoped down to plain edge-to-edge matching (no centers or
 * equal-gap candidates, unlike move-drag) since "line this box's edge up
 * with that box's edge" is the concrete thing being resized here. A fixed
 * (non-dragged) edge is never moved by this -- snapping the right edge, for
 * instance, only ever changes `width`, never `x`.
 */
export function snapResize(
  box: Box,
  edges: ResizeSnapEdges,
  siblings: Box[],
  threshold = SNAP_THRESHOLD
): ResizeSnapResult {
  let { x, y, width, height } = box
  const guideX: number[] = []
  const guideY: number[] = []

  if (edges.left || edges.right) {
    const verticalEdges = siblings.flatMap((sibling) => [sibling.x, sibling.x + sibling.width])
    if (edges.right) {
      const matched = nearestEdge(x + width, verticalEdges, threshold)
      if (matched != null && matched - x >= MIN_RESIZE_SIZE) {
        width = matched - x
        guideX.push(matched)
      }
    }
    if (edges.left) {
      const matched = nearestEdge(x, verticalEdges, threshold)
      if (matched != null && x + width - matched >= MIN_RESIZE_SIZE) {
        width = x + width - matched
        x = matched
        guideX.push(matched)
      }
    }
  }

  if (edges.top || edges.bottom) {
    const horizontalEdges = siblings.flatMap((sibling) => [sibling.y, sibling.y + sibling.height])
    if (edges.bottom) {
      const matched = nearestEdge(y + height, horizontalEdges, threshold)
      if (matched != null && matched - y >= MIN_RESIZE_SIZE) {
        height = matched - y
        guideY.push(matched)
      }
    }
    if (edges.top) {
      const matched = nearestEdge(y, horizontalEdges, threshold)
      if (matched != null && y + height - matched >= MIN_RESIZE_SIZE) {
        height = y + height - matched
        y = matched
        guideY.push(matched)
      }
    }
  }

  return { x, y, width, height, guides: { x: guideX, y: guideY } }
}
