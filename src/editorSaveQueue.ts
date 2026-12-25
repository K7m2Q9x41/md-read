import { shallowRef } from 'vue'

// Both editor panes serialize writes. Only explicit requests replace the
// queued snapshot, so typing after Ctrl+S is never silently committed.
export function createEditorSaveQueue() {
  const running = shallowRef<Promise<boolean> | null>(null)
  type Save = (source: string) => Promise<boolean>
  let pending: { source: string; save: Save } | undefined

  async function drain() {
    try {
      let written: string | undefined
      while (pending) {
        const { source, save } = pending
        pending = undefined
        if (written === source) continue
        if (!await save(source)) return false
        written = source
      }
      return true
    } finally {
      pending = undefined
      running.value = null
    }
  }

  function request(source: string, save: Save) {
    pending = { source, save }
    return running.value ??= drain()
  }
  return { request, running }
}

export class EditorSyncError extends Error {
  constructor(error: unknown) {
    super('本地文件已写入，应用同步失败：' + (error instanceof Error ? error.message : String(error)))
  }
}
