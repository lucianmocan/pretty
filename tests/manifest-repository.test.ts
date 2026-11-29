import assert from 'node:assert/strict'
import test from 'node:test'
import { createManifestRepository } from '../lib/documents/manifest-repository.ts'

test('reads legacy page IDs without writing and saves the normalized records on the next edit', async () => {
  const original = [
    { id: 'first', name: 'First', createdAt: 1, updatedAt: 2, pinned: true },
    { id: 'second', name: 'Second', createdAt: 1, updatedAt: 2, pageIds: [] },
    { id: 'third', name: 'Third', createdAt: 1, updatedAt: 2, pageIds: ['third-page'], pageNames: { 'third-page': 'Cover' } },
  ]
  const legacy = JSON.stringify(original)
  let stored = legacy
  const repository = createManifestRepository({
    read: () => stored,
    write: (value) => { stored = value },
  })

  const manifest = repository.read()
  assert.deepEqual(manifest.documents.map(({ pageIds }) => pageIds), [['first'], ['second'], ['third-page']])
  assert.equal(stored, legacy)

  await repository.update(({ documents }) => { documents[0].name = 'Renamed' })
  assert.deepEqual(JSON.parse(stored), {
    version: 1,
    documents: [
      { ...original[0], name: 'Renamed', pageIds: ['first'] },
      { ...original[1], pageIds: ['second'] },
      original[2],
    ],
    pendingPageDeletions: [],
  })
})

test('starts each queued edit by reading the latest data inside the write lock', async () => {
  let stored: string | null = null
  let locked = false
  const requests: Array<() => void> = []
  const storage = {
    read() {
      assert.equal(locked, true)
      return stored
    },
    write(value: string) {
      assert.equal(locked, true)
      stored = value
    },
    withWriteLock<T>(commit: () => T) {
      return new Promise<T>((resolve, reject) => {
        requests.push(() => {
          locked = true
          try {
            resolve(commit())
          } catch (cause) {
            reject(cause)
          } finally {
            locked = false
          }
        })
      })
    },
  }
  const first = createManifestRepository(storage).update(({ documents }) => {
    documents.push({ id: 'doc', name: 'Document', createdAt: 1, updatedAt: 2, pageIds: ['doc'] })
  })
  const second = createManifestRepository(storage).update(({ documents, pendingPageDeletions }) => {
    documents[0].name = 'Renamed'
    pendingPageDeletions.push('removed-page')
    return documents[0].name
  })

  assert.equal(stored, null)
  assert.equal(requests.length, 2)
  requests[0]()
  requests[1]()
  await first
  assert.equal(await second, 'Renamed')
  assert.deepEqual(JSON.parse(stored!), {
    version: 1,
    documents: [{ id: 'doc', name: 'Renamed', createdAt: 1, updatedAt: 2, pageIds: ['doc'] }],
    pendingPageDeletions: ['removed-page'],
  })
})

test('reports a failed write and reads the original document and cleanup queue afterward', async () => {
  const original = {
    version: 1,
    documents: [{ id: 'doc', name: 'Document', createdAt: 1, updatedAt: 2, pageIds: ['doc', 'last-page'] }],
    pendingPageDeletions: ['earlier-page'],
  }
  const quotaError = new DOMException('Storage full', 'QuotaExceededError')
  const repository = createManifestRepository({
    read: () => JSON.stringify(original),
    write() { throw quotaError },
  })

  await assert.rejects(repository.update(({ documents, pendingPageDeletions }) => {
    documents[0].pageIds.pop()
    pendingPageDeletions.push('last-page')
  }), {
    message: 'Could not save document changes to browser storage.',
    cause: quotaError,
  })
  assert.deepEqual(repository.read(), original)
})
