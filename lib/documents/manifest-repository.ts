import type { DocumentMeta } from './manifest-types.ts'

export const DOCUMENT_MANIFEST_KEY = 'scripture:documents'

export interface Manifest {
  version: 1
  documents: DocumentMeta[]
  pendingPageDeletions: string[]
}

type StoredDocument = Omit<DocumentMeta, 'pageIds'> & { pageIds?: string[] }
type StoredManifest = Omit<Manifest, 'documents'> & { documents: StoredDocument[] }

interface ManifestStorage {
  read: () => string | null
  write: (value: string) => void
  withWriteLock?: <T>(commit: () => T) => Promise<T>
}

export interface ManifestRepository {
  read(): Manifest
  update<T>(edit: (manifest: Manifest) => T): Promise<T>
}

/** Owns the document list and pending cleanup together in one storage entry. */
export function createManifestRepository(storage: ManifestStorage): ManifestRepository {
  function read(): Manifest {
    try {
      const raw = storage.read()
      const parsed: unknown = raw === null ? [] : JSON.parse(raw)
      const state: Partial<StoredManifest> | null = Array.isArray(parsed)
        ? { version: 1, documents: parsed, pendingPageDeletions: [] }
        : parsed as Partial<StoredManifest> | null
      if (
        state?.version !== 1 ||
        !Array.isArray(state.documents) ||
        !state.documents.every((doc) => doc && typeof doc.id === 'string' &&
          (doc.pageIds === undefined || (Array.isArray(doc.pageIds) && doc.pageIds.every((id: unknown) => typeof id === 'string')))
        ) ||
        !Array.isArray(state.pendingPageDeletions) ||
        !state.pendingPageDeletions.every((id) => typeof id === 'string')
      ) {
        throw new Error('Unrecognized manifest format')
      }

      return {
        ...state,
        version: state.version,
        documents: state.documents.map((doc) => ({ ...doc, pageIds: doc.pageIds?.length ? doc.pageIds : [doc.id] })),
        pendingPageDeletions: state.pendingPageDeletions,
      }
    } catch (cause) {
      throw new Error('Could not read your document list from browser storage.', { cause })
    }
  }

  return {
    read,
    async update(edit) {
      function commit() {
        const manifest = read()
        const result = edit(manifest)
        try {
          storage.write(JSON.stringify(manifest))
        } catch (cause) {
          throw new Error('Could not save document changes to browser storage.', { cause })
        }
        return result
      }

      return storage.withWriteLock ? storage.withWriteLock(commit) : commit()
    },
  }
}

export const browserManifestRepository = createManifestRepository({
  read: () => localStorage.getItem(DOCUMENT_MANIFEST_KEY),
  write: (value) => localStorage.setItem(DOCUMENT_MANIFEST_KEY, value),
  async withWriteLock(commit) {
    // The lock serializes both the read and the write across tabs.
    const locks = globalThis.navigator?.locks
    return locks ? locks.request(DOCUMENT_MANIFEST_KEY, async () => commit()) : commit()
  },
})
