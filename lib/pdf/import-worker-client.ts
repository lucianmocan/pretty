export type PdfImportOperation =
  | { type: 'open'; fileId: number; file: File }
  | { type: 'thumbnail' | 'svg'; fileId: number; pageIndex: number }

export type PdfImportResponse =
  | { value: number | Blob }
  | { error: string }

const PDF_OPERATION_TIMEOUT = 15_000

export class PdfImportWorker {
  private readonly worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' })
  private queue = Promise.resolve()
  private stopReason: Error | null = null
  private rejectActive: ((error: Error) => void) | null = null
  readonly signal: AbortSignal

  constructor(signal: AbortSignal) {
    this.signal = signal
    signal.addEventListener('abort', () => this.stop(new DOMException('PDF import cancelled.', 'AbortError')), { once: true })
    this.worker.onerror = () => this.stop(new Error('The PDF renderer stopped unexpectedly.'))
    this.worker.onmessageerror = () => this.stop(new Error('The PDF renderer returned an unreadable response.'))
  }

  async open(fileId: number, file: File): Promise<number> {
    const result = await this.run({ type: 'open', fileId, file }, this.signal)
    if (typeof result !== 'number') throw new Error('The PDF renderer returned an invalid page count.')
    return result
  }

  async render(type: 'thumbnail' | 'svg', fileId: number, pageIndex: number, signal = this.signal): Promise<Blob> {
    const result = await this.run({ type, fileId, pageIndex }, signal)
    if (!(result instanceof Blob)) throw new Error('The PDF renderer returned an invalid image.')
    return result
  }

  private run(operation: PdfImportOperation, signal: AbortSignal): Promise<number | Blob> {
    const result = this.queue.then(async () => {
      signal.throwIfAborted()
      if (this.stopReason) throw this.stopReason
      const timeout = setTimeout(() => this.stop(new Error('The PDF took too long to process.')), PDF_OPERATION_TIMEOUT)
      try {
        return await new Promise<number | Blob>((resolve, reject) => {
          this.rejectActive = reject
          this.worker.onmessage = ({ data }: MessageEvent<PdfImportResponse>) => {
            if ('error' in data) reject(new Error(data.error))
            else resolve(data.value)
          }
          this.worker.postMessage(operation)
        })
      } finally {
        clearTimeout(timeout)
        this.rejectActive = null
      }
    })
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private stop(reason: Error): void {
    this.stopReason = reason
    this.worker.terminate()
    this.rejectActive?.(reason)
  }
}
