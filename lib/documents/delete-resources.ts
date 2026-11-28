export interface PageDeletionDependencies {
  loadImageSources: (pageId: string) => Promise<ReadonlySet<string>>
  loadProtectedImageSources: () => Promise<ReadonlySet<string>>
  deleteImage: (src: string) => Promise<void>
  deleteLocalPage: (pageId: string) => Promise<void>
}

export async function deletePageResources(pageId: string, deps: PageDeletionDependencies): Promise<void> {
  const sources = await deps.loadImageSources(pageId)
  if (sources.size > 0) {
    const protectedSources = await deps.loadProtectedImageSources()
    for (const src of sources) {
      if (!protectedSources.has(src)) {
        await deps.deleteImage(src)
      }
    }
  }
  await deps.deleteLocalPage(pageId)
}
