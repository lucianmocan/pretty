import type { LayoutNode } from '@/lib/layout/types'
import { readUploadedImage } from './client.ts'
import { collectLocalImageSources } from './image-sources.ts'
import { withStagedImages, type ImageWriteStorage } from './staged-images.ts'

export interface ImageCopyDependencies {
  readImage: (src: string) => Promise<Blob>
  storage: ImageWriteStorage
}

/** Copy each distinct local image once. The caller publishes its new
 * references after the copies are ready. */
export async function withCopiedImageSources<T>(
  nodes: LayoutNode[],
  commit: (copies: ReadonlyMap<string, string>) => T | Promise<T>,
  { readImage = readUploadedImage, storage, beforeCopy }: Partial<ImageCopyDependencies> & {
    beforeCopy?: () => void
  } = {},
): Promise<T> {
  const copies = new Map<string, string>()
  const sources = collectLocalImageSources(nodes, false)
  if (sources.size === 0) return commit(copies)

  return withStagedImages(async (stage) => {
    beforeCopy?.()
    for (const src of sources) {
      copies.set(src, await stage(await readImage(src)))
    }
    return commit(copies)
  }, storage)
}
