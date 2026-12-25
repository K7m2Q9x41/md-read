import { expect, it, vi } from 'vitest'
import { createEditorSaveQueue } from './editorSaveQueue'

it('stops queued writes on failure and accepts an explicit retry', async () => {
  const queue = createEditorSaveQueue()
  const save = vi.fn(async (_text: string) => true).mockResolvedValueOnce(false)
  const first = queue.request('first', save)
  expect(queue.request('second', save)).toBe(first)
  expect(await first).toBe(false)
  expect(save).toHaveBeenCalledTimes(1)
  expect(queue.running.value).toBeNull()
  expect(await queue.request('second', save)).toBe(true)
  expect(save).toHaveBeenLastCalledWith('second')
})

it('coalesces repeated shortcuts and an undo back to the in-flight revision', async () => {
  const queue = createEditorSaveQueue()
  const save = vi.fn(async (_text: string) => true)
  const done = queue.request('A', save)
  queue.request('B', save)
  queue.request('A', save)
  expect(await done).toBe(true)
  expect(save).toHaveBeenCalledExactlyOnceWith('A')
})
