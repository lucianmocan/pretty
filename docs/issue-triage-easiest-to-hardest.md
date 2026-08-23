# Issue triage: easiest to hardest

Scope: GitHub issues #11-#18, excluding #3 and #4 (future feature ideas, out of scope).
UI work should use shadcn/ui and follow existing UI decisions in the codebase.

Status legend: `TODO` / `DONE` / `SKIPPED`

## 1. #17 — Preserve recent colors in the palette

Status: **DONE**

Originally reported here as "already implemented, verified" from a code read alone — that
call was wrong, and the user caught it live in the UI (recents never actually appeared).
Root cause, found by tracing Radix's `useControllableState`: `ColorPicker`'s popover doesn't
use Radix's `PopoverTrigger` — it drives `open` from an external `activeColorPickerId` store
via a plain `<Button onClick>`. Radix only invokes `onOpenChange` from interactions *it* owns
internally (its own Trigger, Escape, outside-click dismiss); flipping the controlled `open`
prop from outside never calls it. So the `setRecents(readRecentColors())` that only lived
inside `onOpenChange` never ran on open, and `recents` stayed `[]` forever. (`FontPicker`
works correctly because it does use `PopoverTrigger`.)

Fixed in `components/editor/bubble-toolbar.tsx`:
- `recents` now initializes lazily from `readRecentColors()` on mount instead of `[]`.
- The trigger `Button`'s own `onClick` (the thing that actually opens the popover) now does
  the hex/alpha/recents refresh directly, instead of relying on the never-firing
  `onOpenChange(true)`.
- `rememberColor` now returns the updated list, and a new `remember()` helper calls
  `setRecents(rememberColor(color))` at all three call sites (preset click, native color
  input blur, hex text input blur) so the "Recent" row updates immediately without needing
  to close and reopen the popover.

Verified with `tsc --noEmit`, `eslint`, and `npm test` (81/81) — no regressions. Also
re-checked the running `scripture-app-1` Docker container's logs after each save; it
recompiled cleanly with no new runtime errors.

## 2. #12 — Add "send to back" / "bring to front" dropdown menus

Status: **DONE**

Implemented:
- `moveNodeToEdge(doc, id, edge)` added to `lib/yjs/layout-store.ts`, moving a node to index 0
  (back) or the end (front) of its parent's children array, following the same
  transact/`LAYOUT_MUTATION_ORIGIN` pattern as the existing `moveNode`/`moveNodeBeforeSibling`
  helpers. No schema change — stacking order stays implicit in Y.Array child order.
- `handleMoveToEdge` wired up in `app/doc/[docId]/page.tsx` and threaded through
  `sharedFrameNodeProps`.
- "Bring to front" / "Send to back" items (with `BringToFront`/`SendToBack` lucide icons)
  added to both the node's "more actions" dropdown menu and its right-click context menu in
  `components/canvas/frame-node.tsx`, matching the existing radix-ui primitives + custom
  `scripture-node-menu` classes already used there (not the shadcn `DropdownMenu` wrapper,
  to stay consistent with this component's existing pattern). Only shown for canvas-mode
  (absolutely positioned) nodes, where z-order/overlap is actually possible — flex-mode
  nodes keep their existing up/down reorder actions instead.

## 3. #15 — Arrow key navigation in select menus

Status: **DONE**

Confirmed the standard Radix `Select`/`cmdk` `Command` components already have native
arrow-key support, as suspected. The actual gap was two custom, hand-rolled pickers that
render plain lists of `<button>`s with no keyboard handling at all:

- `components/editor/font-picker.tsx` (the font family combobox, used from both the bubble
  toolbar and the Inspector panel): added a flattened, arrow-key-navigable list
  (`navigableFonts`) covering recents, built-in, device/system, and Google fonts in the same
  order they render. The search `Input` now handles `ArrowDown`/`ArrowUp` to move a
  `highlightedIndex` (with auto-scroll-into-view and live font preview) and `Enter` to select
  the highlighted font. Added `role="combobox"`/`role="listbox"`/`role="option"` and a
  `[data-highlighted]` CSS state matching the existing hover/selected styling.
- `components/editor/font-weight-picker.tsx`: the weight grid is a fixed 3-column grid of
  plain buttons. Added `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight` grid-style focus
  movement between the option buttons (native `Enter`/`Space` activation was already free).

Verified with `tsc --noEmit` and `eslint` on both files — no errors.

## 4. #13 — Move multiple selected items at the same time

Status: **DONE**

Implemented in `beginMoveDrag` in `components/canvas/frame-node.tsx`. When the dragged node
is part of a multi-selection (`isSelected && selectedIds.length > 1`), the other selected
siblings under the same canvas-mode parent are located via the existing `[data-node-id]`
DOM-query technique (the same one already used to build the snap-guide `siblings` array) and
their starting x/y captured from their rendered position. During the drag, the same
pointer delta applied to the dragged node is applied directly to those siblings' `left`/`top`
inline style for live visual feedback (their own `FrameNode` instances hold private React
state unreachable from here, so this mirrors — rather than replaces — the existing
DOM-measurement pattern). On release, `onRepositionNode` is called once per moved node;
Yjs's `UndoManager` coalesces same-origin transactions landing in the same short burst, so
the whole group move is still one undo step, matching the existing single-node behavior.
Cancelling the drag (Escape/blur/pointercancel) snaps all group members back to their start
position. Verified with `tsc --noEmit` and `eslint` — no errors.

## 5. #18 — Bubble menu: fix color palette shadow; add font, size, line-height, letter-spacing

Status: **DONE**

Font weight turned out to already be wired into the bubble menu (right-click Bold opens a
`FontWeightPicker`, shared with the Inspector via `InlineFormattingControls`) — no work
needed there. The rest:

- **Shadow bug, root cause found**: every popover launched from the bubble toolbar is
  portaled to `document.body`, so it stacks purely by `z-index` against
  `.scripture-bubble-menu` (`z-index: 70`). `.scripture-font-weight-picker` already had its
  own `z-index: 80` override to sit above it — but `.scripture-color-picker`,
  `.scripture-link-picker`, and `.scripture-font-picker` did not, so they fell back to the
  base `PopoverContent`'s `z-50` and rendered **behind** the toolbar, with the toolbar's own
  shadow visibly cutting across them. Fixed by adding the same `z-index: 80` to all three
  (plus the new `.scripture-text-metric-popover`, below) in `app/globals.css`.
- **New controls**: extracted the Inspector's font-size/line-height/letter-spacing picker
  (`TextMetricPicker`) and its typography-summarizing logic (mixed-selection detection,
  option lists, etc.) out of `components/canvas/inspector-panel.tsx` into two new shared
  files — `lib/tiptap/text-typography.ts` (pure logic/types) and
  `components/editor/text-metric-picker.tsx` (the picker component) — since `bubble-toolbar.tsx`
  is already imported *by* `inspector-panel.tsx`, so importing back from it would have been
  circular. `inspector-panel.tsx` now imports from the same two shared files instead of
  defining them locally (no behavior change there). `bubble-toolbar.tsx`'s `kind === 'text'`
  branch now renders a `FontPicker` plus three `TextMetricPicker`s (size/line-height/letter-
  spacing), wired to the same `editor.chain().setFontFamily/setFontSize/setLineHeight/
  setLetterSpacing()` Tiptap commands the Inspector already uses. `block-editor.tsx` passes
  the block's `textFontSize`/`textLineHeight`/`textLetterSpacing` through as `BubbleToolbar`
  defaults.

Verified with `tsc --noEmit`, `eslint` (whole project), and the existing test suite
(`npm test`, 81/81 passing) — no regressions.

---

## Not started (stop point)

## 6. #14 — Standard keyboard shortcuts (cmd+c, cmd+v, etc.)

Status: **NOT STARTED**

No centralized keydown or clipboard infrastructure exists — only scattered, per-component
`Escape`-only listeners (e.g. `frame-node.tsx` ~lines 776-797, 886-902;
`resize-handles.tsx` ~lines 130-173; `callout.tsx` ~lines 118-126). `lib/layout/duplicate-node.ts`
already has `planNodeDuplicate()`, which recursively re-keys IDs and clones Tiptap content —
this is the primitive a copy/paste implementation should reuse. Needs a new global keydown
hook plus an in-memory "clipboard" for node snapshots.

## 7. #11 — Auto-create a text box when pasting text

Status: **NOT STARTED**

No canvas-level paste handler exists. The only `handlePaste` today is scoped to Tiptap
`kind === 'code'` blocks (`components/editor/block-editor.tsx` ~lines 358-372). Needs a new
document/window-level `paste` listener at the canvas level, content-type detection
(text vs. image), and a new "insert node" helper in `lib/yjs/layout-store.ts`.

## 8. #16 — Better undo/redo system, possibly with change versioning history (UI + client impl)

Status: **NOT STARTED**

Undo/redo itself is already implemented: `lib/yjs/doc-store.ts` `getUndoManager()` creates a
`Y.UndoManager` scoped to the whole `Y.Doc`, covering both Tiptap content edits and layout
mutations via a shared transaction origin (`LAYOUT_MUTATION_ORIGIN`). Drag operations are
already coalesced into one undoable operation per drag (`lib/yjs/layout-store.ts` ~line 639).
What's missing is a browsable, named version-history feature: periodic snapshots (via
`encodeStateAsUpdate`, see `encodeDocState()` in `doc-store.ts` ~lines 103-111), snapshot
storage, and an entirely new UI to list/restore versions. Most involved of the eight issues.
