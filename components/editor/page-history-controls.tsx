'use client'

import { History, Redo2, Undo2 } from 'lucide-react'
import { useCallback, useImperativeHandle, useRef, useSyncExternalStore } from 'react'
import type { Ref } from 'react'
import type { UndoManager } from 'yjs'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface PageHistoryControlsProps {
  undoManager: UndoManager | null
  onUndo: () => void
  onRedo: () => void
  onVersions: () => void
  restoreVersionFocusRef: Ref<() => void>
}

export function PageHistoryControls({ undoManager, onUndo, onRedo, onVersions, restoreVersionFocusRef }: PageHistoryControlsProps) {
  const versionButtonRef = useRef<HTMLButtonElement>(null)
  const restoringFocus = useRef(false)
  // The dialog returns keyboard focus to its button without showing the tooltip.
  useImperativeHandle(restoreVersionFocusRef, () => () => {
    restoringFocus.current = true
    try {
      versionButtonRef.current?.focus({ preventScroll: true })
    } finally {
      restoringFocus.current = false
    }
  }, [])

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
      className="scripture-page-history-controls"
      role="group"
      aria-label="Page history"
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => event.stopPropagation()}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={history !== 'undo' && history !== 'both'}
        aria-label="Undo"
        aria-keyshortcuts="Meta+Z Control+Z"
        title="Undo (⌘Z or Ctrl+Z)"
        onClick={onUndo}
      >
        <Undo2 aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={history !== 'redo' && history !== 'both'}
        aria-label="Redo"
        aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
        title="Redo (⌘⇧Z or Ctrl+Shift+Z)"
        onClick={onRedo}
      >
        <Redo2 aria-hidden="true" />
      </Button>
      <div className="scripture-canvas-controls-divider" aria-hidden="true" />
      <Tooltip>
        <TooltipTrigger asChild onFocus={(event) => {
          if (restoringFocus.current) event.preventDefault()
        }}>
          <Button
            ref={versionButtonRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!undoManager}
            aria-label="Version history"
            aria-haspopup="dialog"
            onClick={onVersions}
          >
            <History aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Version history</TooltipContent>
      </Tooltip>
    </div>
  )
}
