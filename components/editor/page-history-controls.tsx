'use client'

import { Redo2, Undo2 } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import type { UndoManager } from 'yjs'
import { Button } from '@/components/ui/button'

interface PageHistoryControlsProps {
  undoManager: UndoManager | null
  onUndo: () => void
  onRedo: () => void
}

export function PageHistoryControls({ undoManager, onUndo, onRedo }: PageHistoryControlsProps) {
  const subscribe = useCallback((notify: () => void) => {
    if (!undoManager) return () => undefined
    let subscribed = true
    let pending = false
    const scheduleUpdate = () => {
      if (pending) return
      pending = true
      // Tiptap can create Yjs fragments during render. Notify React afterward.
      queueMicrotask(() => {
        pending = false
        if (subscribed) notify()
      })
    }
    undoManager.doc.on('afterTransaction', scheduleUpdate)
    undoManager.on('stack-cleared', scheduleUpdate)
    undoManager.doc.on('destroy', scheduleUpdate)
    return () => {
      subscribed = false
      undoManager.doc.off('afterTransaction', scheduleUpdate)
      undoManager.off('stack-cleared', scheduleUpdate)
      undoManager.doc.off('destroy', scheduleUpdate)
    }
  }, [undoManager])

  const history = useSyncExternalStore(subscribe, () => {
    if (!undoManager || undoManager.doc.isDestroyed) return 'empty'
    if (undoManager.canUndo()) return undoManager.canRedo() ? 'both' : 'undo'
    return undoManager.canRedo() ? 'redo' : 'empty'
  }, () => 'empty')

  return (
    <div
      className="flex items-center gap-0.5"
      role="group"
      aria-label="Page history"
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-1.5 px-2 text-xs"
        disabled={history !== 'undo' && history !== 'both'}
        aria-label="Undo"
        aria-keyshortcuts="Meta+Z Control+Z"
        title="Undo (⌘Z or Ctrl+Z)"
        onClick={onUndo}
      >
        <Undo2 aria-hidden="true" />
        <span className="hidden sm:inline">Undo</span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-1.5 px-2 text-xs"
        disabled={history !== 'redo' && history !== 'both'}
        aria-label="Redo"
        aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
        title="Redo (⌘⇧Z or Ctrl+Shift+Z)"
        onClick={onRedo}
      >
        <Redo2 aria-hidden="true" />
        <span className="hidden sm:inline">Redo</span>
      </Button>
    </div>
  )
}
