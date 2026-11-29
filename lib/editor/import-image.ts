import type { Doc, UndoManager } from 'yjs'
import { baseFileName, deleteUploadedImage, uploadImageFile } from '../images/client.ts'
import { withImageStorageLock } from '../images/image-storage-lock.ts'
import { findNode } from '../layout/tree-utils.ts'
import { addImageBlock, toPlainTree, updateImageProps } from '../yjs/layout-store.ts'

export interface ImageImportDestination {
  id: string
  kind: 'image' | 'frame'
}

interface ImageImportStorage {
  storeImage: (blob: Blob) => Promise<string>
  deleteImage: (src: string) => Promise<void>
}

const browserImageStorage: ImageImportStorage = {
  storeImage: uploadImageFile,
  deleteImage: deleteUploadedImage,
}

export function importImage(
  doc: Doc,
  undoManager: UndoManager,
  file: File,
  destination: ImageImportDestination,
  { canCommit, storage = browserImageStorage }: { canCommit?: () => boolean; storage?: ImageImportStorage } = {},
): Promise<void> {
  function getDestination() {
    if (doc.isDestroyed || canCommit?.() === false) throw new Error('The destination page is no longer available.')
    const tree = toPlainTree(doc)
    const node = tree && findNode(tree, destination.id)
    if (!node || node.kind !== destination.kind) throw new Error('The image destination is no longer available.')
    if (node.kind === 'image' && node.src) throw new Error('This block already has an image.')
    return node
  }

  return withImageStorageLock(async () => {
    getDestination()
    const src = await storage.storeImage(file)
    try {
      const node = getDestination()
      const name = baseFileName(file.name)
      undoManager.stopCapturing()
      try {
        if (node.kind === 'frame') {
          addImageBlock(doc, node.id, src, name)
        } else if (!updateImageProps(doc, node.id, {
          src,
          alt: name,
          ...(!node.label?.trim() && { label: name }),
          cropX: 0,
          cropY: 0,
          cropWidth: 1,
          cropHeight: 1,
          intrinsicWidth: 0,
          intrinsicHeight: 0,
        })) {
          throw new Error('The image destination is no longer available.')
        }
      } finally {
        undoManager.stopCapturing()
      }
    } catch (cause) {
      try {
        await storage.deleteImage(src)
      } catch (cleanupError) {
        throw new AggregateError([cause, cleanupError], 'Could not remove the unused image.')
      }
      throw cause
    }
  }, 'shared')
}
