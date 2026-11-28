import type { LayoutNode } from '../layout/types'
import { collectByKind } from '../layout/tree-utils.ts'
import { deleteUploadedImage, duplicateUploadedImage } from './client.ts'
import { parseLocalImageSrc } from './local-store.ts'

export interface ImageCopyDependencies {
  duplicateImage: (src: string) => Promise<string>
  deleteImage: (src: string) => Promise<void>
}

const browserImageCopies: ImageCopyDependencies = {
  duplicateImage: duplicateUploadedImage,
  deleteImage: deleteUploadedImage,
}

/** Copy each distinct local image once. The caller publishes its new
 * references after the copies are ready. */
export async function withCopiedImageSources<T>(
  nodes: LayoutNode[],
  commit: (copies: ReadonlyMap<string, string>) => T,
  images = browserImageCopies,
): Promise<T> {
  const copies = new Map<string, string>()
  try {
    for (const node of nodes) {
      for (const { src } of collectByKind(node, 'image')) {
        if (!src || !parseLocalImageSrc(src) || copies.has(src)) continue
        copies.set(src, await images.duplicateImage(src))
      }
    }
    return commit(copies)
  } catch (error) {
    await Promise.allSettled(Array.from(copies.values(), (src) => images.deleteImage(src)))
    throw error
  }
}
