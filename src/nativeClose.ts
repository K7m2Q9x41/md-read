import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

export async function bindNativeClose(
  hasUnsavedDraft: () => boolean,
  persistDraft: () => Promise<boolean>,
  reportError: (message: string) => void,
  flushProgress?: () => Promise<void>,
  editorRevision?: () => unknown,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  const appWindow = getCurrentWindow()
  let closing = false
  return appWindow.onCloseRequested(async event => {
    event.preventDefault()
    if (closing) return
    closing = true
    try {
      const revision = editorRevision?.()
      if (hasUnsavedDraft() && !(await persistDraft())) {
        closing = false
        reportError('草稿备份失败，已取消关闭；请先保存或另存副本')
        return
      }
      if (flushProgress) await flushProgress()
      if (revision !== editorRevision?.()) {
        closing = false
        reportError('关闭期间编辑内容发生变化，已取消关闭，请确认后重试')
        return
      }
      await invoke('exit_app')
    } catch (error) {
      closing = false
      reportError('已取消关闭，请重试。' + (error instanceof Error ? error.message : String(error)))
    }
  })
}
