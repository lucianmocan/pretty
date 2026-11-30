import { collectByKind } from '@/lib/layout/tree-utils.ts'
import type { LayoutNode } from '@/lib/layout/types'
import { parseLocalImageSrc } from './local-store.ts'

export function collectLocalImageSources(
  nodes: ReadonlyArray<LayoutNode>,
  includeRetained = true,
): Set<string> {
  const sources = new Set<string>()
  for (const node of nodes) {
    for (const image of collectByKind(node, 'image')) {
      const candidates = includeRetained ? [image.src, ...(image.retainedSources ?? [])] : [image.src]
      for (const src of candidates) {
        if (src && parseLocalImageSrc(src)) sources.add(src)
      }
    }
  }
  return sources
}
