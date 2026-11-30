import { deleteUploadedImage, uploadImageFile } from './client.ts'
import { withImageStorageLock } from './image-storage-lock.ts'

export interface ImageWriteStorage {
  storeImage: (blob: Blob) => Promise<string>
  deleteImage: (src: string) => Promise<void>
}

const browserImageStorage: ImageWriteStorage = {
  storeImage: uploadImageFile,
  deleteImage: deleteUploadedImage,
}

/** Owns new image files until the operation accepts them. */
export function withStagedImages<T>(
  operation: (stage: (blob: Blob) => Promise<string>) => Promise<T>,
  storage = browserImageStorage,
): Promise<T> {
  return withImageStorageLock(async () => {
    const staged: string[] = []
    try {
      return await operation(async (blob) => {
        const src = await storage.storeImage(blob)
        staged.push(src)
        return src
      })
    } catch (cause) {
      const releases = await Promise.allSettled(staged.map(async (src) => storage.deleteImage(src)))
      const failures = releases.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
      if (failures.length > 0) {
        throw new AggregateError([cause, ...failures], 'Could not remove the unused images.')
      }
      throw cause
    }
  }, 'shared')
}
