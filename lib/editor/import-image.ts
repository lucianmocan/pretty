import type { Doc, UndoManager } from 'yjs'
import { baseFileName, deleteUploadedImage, uploadImageFile } from '../images/client.ts'
import { withImageStorageLock } from '../images/image-storage-lock.ts'
import { findNode, findParent } from '../layout/tree-utils.ts'
import { LAYOUT_MUTATION_ORIGIN } from '../yjs/doc-store.ts'
import { addImageBlock, toPlainTree, updateImageProps } from '../yjs/layout-store.ts'
import { retainPageImages } from '../yjs/retained-page-images.ts'

export interface ImageImportDestination {
  id: string
  kind: 'image' | 'frame'
}

export interface ImageImportItem {
  blob: Blob
  name: string
}

interface ImageImportStorage {
  storeImage: (blob: Blob) => Promise<string>
  deleteImage: (src: string) => Promise<void>
}

interface ImageImportOptions {
  canCommit?: () => boolean
  signal?: AbortSignal
  storage?: ImageImportStorage
}

const browserImageStorage: ImageImportStorage = {
  storeImage: uploadImageFile,
  deleteImage: deleteUploadedImage,
}

export async function importImage(
  doc: Doc,
  undoManager: UndoManager,
  file: File,
  destination: ImageImportDestination,
  options?: ImageImportOptions,
): Promise<void> {
  await importImages(doc, undoManager, [{ blob: file, name: baseFileName(file.name) }], destination, options)
}

export async function importImages(
  doc: Doc,
  undoManager: UndoManager,
  images: readonly ImageImportItem[],
  destination: ImageImportDestination,
  { canCommit, signal, storage = browserImageStorage }: ImageImportOptions = {},
): Promise<string[]> {
  if (images.length === 0) return []

  function checkPage() {
    signal?.throwIfAborted()
    if (doc.isDestroyed || canCommit?.() === false) throw new Error('The destination page is no longer available.')
  }

  function getDestination() {
    checkPage()
    const tree = toPlainTree(doc)
    const node = tree && findNode(tree, destination.id)
    if (!tree || !node || node.kind !== destination.kind) throw new Error('The image destination is no longer available.')
    if (node.kind === 'image' && node.src) throw new Error('This block already has an image.')
    const frame = node.kind === 'frame' ? node : findParent(tree, node.id)
    if (!frame || frame.kind !== 'frame') throw new Error('The destination frame is no longer available.')
    return { frameId: frame.id, existingImage: node.kind === 'image' ? node : null }
  }

  return withImageStorageLock(async () => {
    getDestination()
    const staged: Array<{ src: string; name: string }> = []
    try {
      for (const { blob, name } of images) {
        checkPage()
        staged.push({ src: await storage.storeImage(blob), name })
      }
      const { frameId, existingImage } = getDestination()

      // Keep retention metadata outside the undoable batch transaction.
      retainPageImages(doc, [...staged.map(({ src }) => src), ...(existingImage?.retainedSources ?? [])])
      undoManager.stopCapturing()
      try {
        return doc.transact(() => {
          const inserted: string[] = []
          if (existingImage) {
            const { src, name } = staged[0]
            if (!updateImageProps(doc, existingImage.id, {
              src,
              alt: name,
              ...(!existingImage.label?.trim() && { label: name }),
              cropX: 0,
              cropY: 0,
              cropWidth: 1,
              cropHeight: 1,
              intrinsicWidth: 0,
              intrinsicHeight: 0,
            })) throw new Error('The image destination is no longer available.')
            inserted.push(existingImage.id)
          }
          for (const { src, name } of staged.slice(existingImage ? 1 : 0)) {
            inserted.push(addImageBlock(doc, frameId, src, name))
          }
          return inserted
        }, LAYOUT_MUTATION_ORIGIN)
      } finally {
        undoManager.stopCapturing()
      }
    } catch (cause) {
      const releases = await Promise.allSettled(staged.map(async ({ src }) => storage.deleteImage(src)))
      const failures = releases.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
      if (failures.length > 0) {
        throw new AggregateError([cause, ...failures], 'Could not remove the unused images.')
      }
      throw cause
    }
  }, 'shared')
}
