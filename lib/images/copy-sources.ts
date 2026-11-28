import type { LayoutNode } from '../layout/types'
import { deleteUploadedImage, duplicateUploadedImage } from './client.ts'
import { collectLocalImageSources } from './image-sources.ts'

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
  commit: (copies: ReadonlyMap<string, string>) => T | Promise<T>,
  images = browserImageCopies,
): Promise<T> {
  const copies = new Map<string, string>()
  try {
    for (const src of collectLocalImageSources(nodes, false)) {
      copies.set(src, await images.duplicateImage(src))
    }
    return await commit(copies)
  } catch (error) {
    await Promise.allSettled(Array.from(copies.values(), (src) => images.deleteImage(src)))
    throw error
  }
}
