import { Collaboration } from '@tiptap/extension-collaboration'
import { ySyncPluginKey, yUndoPluginKey, type getRelativeSelection } from '@tiptap/y-tiptap'
import type { UndoManager } from 'yjs'

type UndoEntry = UndoManager['undoStack'][number]
type RelativeSelection = ReturnType<typeof getRelativeSelection> | null

export const PageCollaboration = Collaboration.extend({
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? []
    const undoManager = this.options.yUndoOptions?.undoManager
    const undoPlugin = plugins.find((plugin) => plugin.spec.key === yUndoPluginKey)
    if (!undoManager || !undoPlugin) return plugins

    // Tiptap's default undo view destroys even a supplied UndoManager on
    // unmount. The page owns this manager, and its Y.Doc disposes of it.
    undoPlugin.spec.view = (view) => {
      const syncState = ySyncPluginKey.getState(view.state)
      const selections = new WeakMap<UndoEntry, RelativeSelection>()
      const saveSelection = ({ stackItem }: { stackItem: UndoEntry }) => {
        if (syncState.binding) {
          selections.set(stackItem, yUndoPluginKey.getState(view.state).prevSel)
        }
      }
      const restoreSelection = ({ stackItem }: { stackItem: UndoEntry }) => {
        const selection = selections.get(stackItem)
        if (syncState.binding && selection) syncState.binding.beforeTransactionSelection = selection
      }
      undoManager.on('stack-item-added', saveSelection)
      undoManager.on('stack-item-popped', restoreSelection)
      return {
        destroy() {
          undoManager.off('stack-item-added', saveSelection)
          undoManager.off('stack-item-popped', restoreSelection)
        },
      }
    }
    return plugins
  },
})
