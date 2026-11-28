'use client'

import { useCallback } from 'react'
import type { PagePreviewSnapshot } from '@/lib/documents/preview'

export function CachedPreviewImage({ snapshot, className }: {
  snapshot: PagePreviewSnapshot
  className: string
}) {
  const attach = useCallback((element: HTMLImageElement | null) => {
    if (!element) return
    const url = URL.createObjectURL(snapshot.image)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [snapshot.image])

  return (
    // eslint-disable-next-line @next/next/no-img-element -- cached local PNG
    <img ref={attach} className={className} alt="" draggable={false}
      width={snapshot.pageWidth} height={snapshot.pageHeight} />
  )
}
