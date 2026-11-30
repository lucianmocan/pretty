import type { Doc, UndoManager } from 'yjs'
import { withStagedImages, type ImageWriteStorage } from '@/lib/images/staged-images.ts'
import { findNode } from '@/lib/layout/tree-utils.ts'
import { toPlainTree, updateImageProps } from '@/lib/yjs/layout-store.ts'

interface ImageReplacement {
  nodeId: string
  expectedSrc: string
  blob: Blob
  resetCrop?: boolean
  canCommit?: () => boolean
  storage?: ImageWriteStorage
}

/** Returns false when the layer no longer has the source that was edited. */
export async function replaceImageSource(
  doc: Doc,
  undoManager: UndoManager,
  { nodeId, expectedSrc, blob, resetCrop, canCommit, storage }: ImageReplacement,
): Promise<boolean> {
  function hasExpectedImage() {
    if (doc.isDestroyed || canCommit?.() === false) return false
    const tree = toPlainTree(doc)
    const node = tree && findNode(tree, nodeId)
    return node?.kind === 'image' && node.src === expectedSrc
  }

  const stale = new Error('The image changed while saving.')
  try {
    return await withStagedImages(async (stage) => {
      if (!hasExpectedImage()) return false
      const src = await stage(blob)
      if (!hasExpectedImage()) throw stale

      undoManager.stopCapturing()
      try {
        const applied = updateImageProps(doc, nodeId, {
          src,
          ...(resetCrop && { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, intrinsicWidth: 0, intrinsicHeight: 0 }),
        })
        if (!applied) throw stale
      } finally {
        undoManager.stopCapturing()
      }
      return true
    }, storage)
  } catch (cause) {
    if (cause === stale) return false
    throw cause
  }
}
