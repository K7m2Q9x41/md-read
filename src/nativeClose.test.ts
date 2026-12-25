import { beforeEach, expect, it, vi } from 'vitest'
import { bindNativeClose } from './nativeClose'

const native = vi.hoisted(() => ({
  tauri: true,
  handler: null as null | ((event: { preventDefault: () => void }) => Promise<void>),
  invoke: vi.fn(async () => {}),
  unlisten: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.tauri, invoke: native.invoke }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: vi.fn(async (handler) => { native.handler = handler; return native.unlisten }),
  }),
}))

beforeEach(() => {
  native.tauri = true
  native.handler = null
  vi.clearAllMocks()
})

it('persists a dirty draft before exiting the native app', async () => {
  const preventDefault = vi.fn()
  const persist = vi.fn(async () => true)
  await bindNativeClose(() => true, persist, vi.fn())
  await native.handler?.({ preventDefault })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(persist).toHaveBeenCalledOnce()
  expect(native.invoke).toHaveBeenCalledWith('exit_app')
})

it('keeps the window open when the draft cannot be persisted', async () => {
  const report = vi.fn()
  await bindNativeClose(() => true, async () => false, report)
  await native.handler?.({ preventDefault: vi.fn() })
  expect(native.invoke).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith(expect.stringContaining('已取消关闭'))
})

it('exits a clean native window without writing a draft', async () => {
  const preventDefault = vi.fn()
  const persist = vi.fn(async () => true)
  await bindNativeClose(() => false, persist, vi.fn())
  await native.handler?.({ preventDefault })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(persist).not.toHaveBeenCalled()
  expect(native.invoke).toHaveBeenCalledWith('exit_app')
})

it('waits for pending reading progress even with a clean editor', async () => {
  let release!: () => void
  const flush = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
  const backup = vi.fn(async () => true)
  await bindNativeClose(() => false, backup, vi.fn(), flush)
  const closing = native.handler?.({ preventDefault: vi.fn() })
  expect(backup).not.toHaveBeenCalled()
  expect(native.invoke).not.toHaveBeenCalled()
  release()
  await closing
  expect(native.invoke).toHaveBeenCalledWith('exit_app')
})

it('allows another close attempt if the exit command fails', async () => {
  const report = vi.fn()
  native.invoke.mockRejectedValueOnce(new Error('offline'))
  await bindNativeClose(() => false, async () => true, report)
  await native.handler?.({ preventDefault: vi.fn() })
  expect(report).toHaveBeenCalledWith(expect.stringContaining('offline'))
  await native.handler?.({ preventDefault: vi.fn() })
  expect(native.invoke).toHaveBeenCalledTimes(2)
})

it('does not exit if the editor changes while reading progress is being flushed', async () => {
  let revision = 'old'
  const report = vi.fn()
  await bindNativeClose(() => false, async () => true, report, async () => { revision = 'new' }, () => revision)
  await native.handler?.({ preventDefault: vi.fn() })
  expect(native.invoke).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledOnce()
  await native.handler?.({ preventDefault: vi.fn() })
  expect(native.invoke).toHaveBeenCalledExactlyOnceWith('exit_app')
})
