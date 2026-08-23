// Live position delta for every non-primary member of a group drag (see
// beginMoveDrag in frame-node.tsx). The dragged node itself manages its own
// `livePosition` React state directly; every OTHER selected sibling being
// dragged along needs some way to reflect the same delta in its own render
// without the dragging node's component being able to touch its state
// directly. A module-level store (same pattern as bubble-toolbar.tsx's
// activeColorPickerId) lets any FrameNode subscribe and read its own offset.
//
// This used to be done by mutating each sibling's DOM style directly during
// the gesture -- simpler, but fragile: a canvas text block keeps a live
// (read-only) Tiptap editor mounted while merely selected, and that editor
// can trigger a re-render of its own FrameNode for reasons unrelated to the
// drag (e.g. decoration/awareness updates), which would blow the manually
// set inline style away and snap that block back mid-drag. Routing the
// offset through real React state means any such re-render just re-reads
// the same live value instead of clobbering it.
export interface GroupDragOffset {
  dx: number
  dy: number
}

let offsets: Map<string, GroupDragOffset> | null = null
const subscribers = new Set<() => void>()

export function subscribeGroupDrag(listener: () => void): () => void {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

export function getGroupDragOffset(nodeId: string): GroupDragOffset | null {
  return offsets?.get(nodeId) ?? null
}

export function setGroupDragOffsets(next: Map<string, GroupDragOffset> | null) {
  offsets = next
  subscribers.forEach((listener) => listener())
}
