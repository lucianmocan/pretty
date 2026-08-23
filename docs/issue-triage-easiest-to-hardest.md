# Issue triage: easiest to hardest

Scope: GitHub issues #11-#22, excluding #3 and #4 (future feature ideas, out of scope).
UI work should use shadcn/ui and follow existing UI decisions in the codebase.
Issues #12, #13, #15, #17, #18 are closed. #19, #20, #21, #22 were filed after the initial
pass and appended below as they came in.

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

Status: **DONE** (later revised — see #22 below)

Implemented in `beginMoveDrag` in `components/canvas/frame-node.tsx`. When the dragged node
is part of a multi-selection (`isSelected && selectedIds.length > 1`), the other selected
siblings under the same canvas-mode parent are located via the existing `[data-node-id]`
DOM-query technique (the same one already used to build the snap-guide `siblings` array) and
their starting x/y captured from their rendered position. On release, `onRepositionNode` is
called once per moved node; Yjs's `UndoManager` coalesces same-origin transactions landing in
the same short burst, so the whole group move is still one undo step, matching the existing
single-node behavior.

**Bug found afterward (reported as #22 — "can't drag group of textblocks around... works for
images")**: the original version applied the live per-frame drag delta to the OTHER group
members by mutating their DOM `style.left`/`style.top` directly, bypassing React (their own
`FrameNode` instances hold private state unreachable from the dragging node's own event
handler). This worked for images but not text: a canvas text block keeps a live (read-only)
Tiptap/ProseMirror editor mounted while merely selected (`activeForFormatting`), and that
editor can trigger a re-render of its own `FrameNode` for reasons unrelated to the drag —
which recomputes `canvasPositionStyle` from React state and silently overwrites the
manually-mutated inline style, snapping that block back mid-drag. Images have no such live
editor, so nothing re-rendered them mid-drag and the direct DOM mutation happened to hold.

Fixed by routing the live offset through real React state instead: a new module-level store,
`components/canvas/group-drag-store.ts` (same external-store pattern as `bubble-toolbar.tsx`'s
`activeColorPickerId`), holds a `Map<nodeId, {dx, dy}>` for the current group drag. Every
`FrameNode` subscribes via `useSyncExternalStore` and folds its own offset (if any) into its
own `canvasPositionStyle` calculation on every render — so no matter what triggers a re-render
of a group member mid-drag, it reads the same live value instead of a stale mutated style.
`beginMoveDrag` now calls `setGroupDragOffsets(...)` on each pointer move and clears it
(`setGroupDragOffsets(null)`) on release/cancel, after committing final positions via
`onRepositionNode`. Verified with `tsc --noEmit`, `eslint`, and `npm test` (83/83) — no
regressions; confirmed clean recompiles in the running Docker container's logs.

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

## 6. #11 — Auto-create a text box when pasting text

Status: **DONE**

Added a `window.addEventListener('paste', ...)` handler alongside the existing global keydown
dispatcher's effect in `app/doc/[docId]/page.tsx`. When nothing is focused in an editable
field (input/textarea/select/contenteditable) and no dialog is open — i.e. the previous
`handlePaste` in `block-editor.tsx` (scoped to `kind === 'code'` blocks) isn't already
handling it — it reads `text/plain` from the clipboard, creates a new text block via the
existing `addBlock(doc, ROOT_ID, 'text')`, and selects it.

Seeding the new block's content required a bit more than that: a brand-new block's Yjs
`Y.XmlFragment` starts empty (there's no mounted Tiptap editor yet to hand text to). Added
`setStaticBlockPlainText(fragment, text)` to `lib/tiptap/static-block-document.ts`, reusing
the same `currentDocument`/`commitDocument` (`initProseMirrorDoc`/`updateYFragment`)
machinery already used there for find/replace on inactive blocks — it builds one paragraph
node per line and writes the whole doc into the fragment in one Yjs transaction. Verified
directly against a real `Y.Doc` (both a fresh empty fragment and multi-paragraph text) before
wiring it in. `tsc --noEmit`, `eslint`, and `npm test` (81/81 at the time) all pass; verified
no new errors in the running `scripture-app-1` Docker container's logs.

## 7. #19 — Rotate / flip image controls

Status: **DONE**

Scoped to continuous rotation (a slider + numeric input, not just 90°-steps) plus horizontal/
vertical flip, per explicit user request. Added `rotation` (degrees, wraps via `((v % 360) +
360) % 360` rather than clamping — a dragged/typed negative or >360 value is still a valid
angle), `flipHorizontal`, and `flipVertical` to `ImageBlockProps`/`LayoutNode` (`lib/layout/types.ts`)
and threaded them through the existing effects pipeline exactly like the existing brightness/
contrast/etc. fields: `lib/layout/image-effects.ts` (`ImageEffectProps`, `normalizeImageEffects`,
and a new `transform: rotate(...) scaleX(-1) scaleY(-1)` string on the *frame* style, not the
image filter, so the clip-shape/crop render as one rotated unit) → `components/canvas/image-visual.tsx`
→ `components/canvas/image-block.tsx` → `components/canvas/frame-node.tsx` (including the
existing live-preview-while-dragging path via `ImageEffectPreview`) → `lib/yjs/layout-store.ts`
(`setImageFields`, `buildYNode`'s image branch) for persistence. Also updated
`components/export/export-document.tsx`'s image branch, which passes the same fields
individually to a separate `LocalImageVisual` wrapper — TypeScript didn't catch this one since
every field there is optional, so it's easy to silently miss; confirmed by grepping every
place that reads the sibling effect fields (grayscale/blur/etc.).

Inspector UI: a new "Rotate & flip" section (`components/canvas/inspector-panel.tsx`) reusing
the existing `ImageAdjustmentControl` slider component for rotation (0-359°) and the same
`Toggle`-button pattern already used for the aspect-ratio lock, with `FlipHorizontal2`/
`FlipVertical2`/`RotateCw` lucide icons, plus a conditional "Reset rotation" button.

Scope decision on resize/crop math (flagged as the expensive part during triage): rotation is
applied as a pure CSS `transform` on the image's own rendered box, which does **not** change
that box's `width`/`height` for layout or `getBoundingClientRect()` purposes on any *ancestor*
element. Since `frame-node.tsx`'s resize handles, selection outline, and drag geometry all
measure the ancestor positioning box (not this leaf's own transformed box), none of that
geometry needed to change — resizing and dragging a rotated image continue to work exactly as
before. The trade-off: a heavily rotated image can visually extend past its own selection
outline/frame bounds (the same trade-off simpler design/slide tools make, rather than the
full rotated-bounding-box math Figma-style tools implement). Free-angle rotation without that
trade-off would require making `lib/layout/resize-geometry.ts` and
`components/canvas/resize-handles.tsx` rotation-aware; out of scope here per the user's ask.

Added test coverage in `tests/image-effects.test.ts` for the new transform output and the
rotation-wraps-not-clamps behavior (updated the two existing snapshot-style assertions that
broke from the new fields). `tsc --noEmit`, `eslint`, and `npm test` (83/83) all pass; verified
clean recompiles with no new runtime errors in the running Docker container's logs.

## 8. #22 — Group drag broken for text blocks (bug found in #13)

Status: **DONE** — see the #13 entry above for the full writeup.

## 9. #20 — Set the color of a PNG icon to any color

Status: **DONE**

Landed on "both modes, selectable per image" after checking with the user, since the two
approaches genuinely serve different image types with no clearly-better default:

- **Silhouette**: discards the source image's own colors entirely and forces every pixel to a
  constant color while keeping the original alpha — suits icon-style, transparent-background
  PNGs (matches typical "icon tinting" tools).
- **Duotone**: maps standard-weighted luminance onto a black-to-tint-color gradient (white
  source pixels map to the full tint color, black stays black) — preserves shading/detail, so
  it also works reasonably on photos, at the cost of being a monochrome tint rather than a
  literal per-pixel recolor.

Both modes turned out to be expressible as a **single `feColorMatrix`** each — no
`feFlood`/`feComposite` compositing needed, since silhouette is just "zero out the input RGB
contribution, add a constant" and duotone is just "scale luminance-weighted input by the
target channel" — both are linear transforms a 4x5 color matrix expresses directly. Encoded as
a self-contained `data:image/svg+xml,...#filterId` URL (with `color-interpolation-filters:
sRGB` — SVG filters default to linearRGB, which would otherwise make the matrix math not match
the sRGB hex color actually picked) so it drops straight into the *existing* `filter` CSS
list in `lib/layout/image-effects.ts` alongside brightness/contrast/etc, requiring **zero**
changes to `image-visual.tsx`'s cropped-vs-uncropped rendering branches (both already apply
`effectStyles.image.filter`). This also sidesteps the CSS `mask-image`-inside-`foreignObject`
export-fidelity risk flagged during triage, since it's a normal CSS `filter`, the same
mechanism the existing brightness/contrast/etc. adjustments already rely on and are already
proven to survive the export path.

Added `tintColor: string | null` and `tintMode: 'silhouette' | 'duotone'` (default `'duotone'`)
to `ImageBlockProps`/`LayoutNode` (`lib/layout/types.ts`), threaded through the same pipeline
as the other image effects — `image-effects.ts` → `image-visual.tsx` → `image-block.tsx` →
`frame-node.tsx` → `export-document.tsx` → `layout-store.ts` persistence. Inspector UI reuses
the existing `ColorPicker` component (`components/editor/bubble-toolbar.tsx`, already used
elsewhere in the Inspector for text/highlight color) for the tint color, plus a `ToggleGroup`
for the mode, shown only once a tint color is set.

Verified the matrix math directly (decoded the generated `data:` SVG and confirmed silhouette
forces a constant color regardless of input, duotone maps white→full-tint-color and
black→black) before adding 4 new tests in `tests/image-effects.test.ts` covering both modes,
invalid/missing colors, and the tintMode fallback. `tsc --noEmit`, `eslint`, and `npm test`
(87/87) all pass; confirmed clean recompiles in the running Docker container's logs.

PDF pages didn't need separate handling — they're already rasterized to a regular image on
insert, so they go through the exact same `tintColor`/`tintMode` path as any other image.

UI polish pass after user feedback: dropped the "Color" field label (redundant next to the
picker's own icon), put the color picker and the Duotone/Silhouette toggle in one row (color
picker first/left, mode toggle pushed right via `justify-between`), shortened the hint to one
sentence, and removed a separate "Reset tint" button — the `ColorPicker`'s own built-in clear
action already covers this, matching how the existing text/highlight color pickers elsewhere
in the Inspector have no external reset button either.

## 10. #14 — Standard keyboard shortcuts (cmd+c, cmd+v, etc.)

Status: **DONE** (scoped to Cmd/Ctrl+C/X/V for canvas nodes — see below)

Implemented Cmd/Ctrl+C (copy), +X (cut), +V (paste) for selected canvas nodes, added to the
same guarded keydown dispatcher in `app/doc/[docId]/page.tsx` that already handles +D
(duplicate), +Z (undo), +A (select all), etc. — gated the same way (`!isTyping`), so these
never fire while actually editing text; a Cmd+C/V while typing falls through to the browser's
native text copy/paste untouched. Cmd+V composes cleanly with issue #11's existing
window-level `paste` listener: the keydown handler only calls `preventDefault()` when the
in-app node clipboard actually has content, so with nothing copied, Cmd+V still falls through
to the native `paste` event and #11's "create a text box from pasted text" behavior.

New clipboard, in `lib/yjs/layout-store.ts`: `copyNodesToClipboard`, `pasteClipboard`,
`hasClipboardContent`. Deliberately an in-app (module-level) clipboard, not the system
clipboard — there's no HTML/plain-text representation that would round-trip a node's layout
+ rich text faithfully anyway, and this only needs to support copy/paste within the same
session, like most canvas/design apps' internal object clipboards. Reuses
`planNodeDuplicate()` (`lib/layout/duplicate-node.ts`) exactly as hoped during triage, for the
same recursive-re-key job it already does for Cmd+D — called fresh on every paste (not just
once at copy time) so pasting the same clipboard repeatedly produces independent nodes with
no id collisions.

**A real bug surfaced and got fixed along the way**: the first version cloned each copied
block's live `Y.XmlText`/`Y.XmlElement` content directly (mirroring how `duplicateNode`
clones content in-place) and stored those clones for later re-insertion. That's unsound for a
clipboard specifically: `Y.XmlText.clone()`'s own doc comment says its content "is only
readable _after_ it has been included somewhere in the Ydoc" — a clone that's held in memory
across a gesture (and possibly pasted more than once) is itself never integrated, so
re-cloning *it* on each paste silently produced empty content. Confirmed this failure mode
with a standalone script against a real `Y.Doc` before fixing it. Fixed by capturing content
as plain ProseMirror JSON at copy time instead (a new `staticBlockJSON` call per content
block, reusing the function already added for #11) and materializing a fresh Yjs fragment
from that JSON on every paste (new `setStaticBlockContent` in
`lib/tiptap/static-block-document.ts`, the write-side counterpart to `staticBlockJSON`) — JSON
has no such integration lifecycle, so it can be replayed as many times as needed. Re-verified
the fix the same way: multiple pastes produce correct, independent content, and pasting still
works even after the original node is deleted.

Paste target: the parent of whatever's currently selected (or the selected frame itself, or
`ROOT_ID` if nothing's selected) — not necessarily the original copied node's own parent,
since the selection (or even the page) may have changed between copy and paste.

Scoped to copy/paste/cut only, not "every normal shortcut" verbatim — cmd+D/Z/A/+/-/0 etc.
already existed before this issue. Verified with `tsc --noEmit`, `eslint`, and `npm test`
(87/87) — note `lib/yjs/layout-store.ts` itself can't be exercised by this project's plain
`node --experimental-strip-types` test runner (a pre-existing limitation: it imports
`./doc-store` without a file extension, which that runner's ESM resolution can't follow,
unlike the real Next.js/webpack build) — same reason `tests/duplicate-node.test.ts` only
covers `planNodeDuplicate` in isolation rather than layout-store.ts's Yjs-facing wrappers
around it. Confirmed clean recompiles with no new runtime errors in the running Docker
container's logs.

## 11. #21 — Shapes (rectangle, circle, arrows, etc.) + a dedicated inspector menu

Status: **NOT STARTED** (not yet investigated)

## 12. #16 — Better undo/redo system, possibly with change versioning history (UI + client impl)

Status: **NOT STARTED**

Undo/redo itself is already implemented: `lib/yjs/doc-store.ts` `getUndoManager()` creates a
`Y.UndoManager` scoped to the whole `Y.Doc`, covering both Tiptap content edits and layout
mutations via a shared transaction origin (`LAYOUT_MUTATION_ORIGIN`). Drag operations are
already coalesced into one undoable operation per drag (`lib/yjs/layout-store.ts` ~line 639).
What's missing is a browsable, named version-history feature: periodic snapshots (via
`encodeStateAsUpdate`, see `encodeDocState()` in `doc-store.ts` ~lines 103-111), snapshot
storage, and an entirely new UI to list/restore versions. Most involved of the eight issues.
