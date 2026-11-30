import type { Doc, UndoManager } from 'yjs'
import { baseFileName } from '@/lib/images/client.ts'
import { withStagedImages, type ImageWriteStorage } from '@/lib/images/staged-images.ts'
import { findNode, findParent } from '@/lib/layout/tree-utils.ts'
import { LAYOUT_MUTATION_ORIGIN } from '@/lib/yjs/doc-store.ts'
import { addImageBlock, toPlainTree, updateImageProps } from '@/lib/yjs/layout-store.ts'
import { retainPageImages } from '@/lib/yjs/retained-page-images.ts'

export interface ImageImportDestination {
  id: string
  kind: 'image' | 'frame'
}

export interface ImageImportItem {
  blob: Blob
  name: string
}

interface ImageImportOptions {
  canCommit?: () => boolean
  signal?: AbortSignal
  storage?: ImageWriteStorage
}

export async function importImage(
  doc: Doc,
  undoManager: UndoManager,
  file: File,
  destination: ImageImportDestination,
  options?: ImageImportOptions,
): Promise<string[]> {
  return importImages(doc, undoManager, [{ blob: file, name: baseFileName(file.name) }], destination, options)
}

export async function importImages(
  doc: Doc,
  undoManager: UndoManager,
  images: readonly ImageImportItem[],
  destination: ImageImportDestination,
  { canCommit, signal, storage }: ImageImportOptions = {},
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

  return withStagedImages(async (stage) => {
    getDestination()
    const staged: Array<{ src: string; name: string }> = []
    for (const { blob, name } of images) {
      checkPage()
      staged.push({ src: await stage(blob), name })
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
  }, storage)
}
