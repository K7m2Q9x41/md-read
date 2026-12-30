// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { writingPosition } from '../editorPosition'
import { StateField } from '@codemirror/state'

vi.mock('../liveMarkdown', () => ({
  currentCodeFence: () => null,
  liveMarkdown: () => StateField.define({ create() { throw new Error('render failed') }, update(value: null) { return value } }),
}))

import MarkdownEditor from './MarkdownEditor.vue'

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren() })

it('opens quick insert on a standalone slash and preserves literal paths', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const dialog = vi.fn()
  const app = createApp({ render: () => h(MarkdownEditor, {
    modelValue: '', live: false, spellcheck: false, typewriter: false, focusMode: false,
    resolveUrl: (url: string) => url, onInsertDialog: dialog,
  }) })
  app.mount(host)
  try {
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    const key = (key: string) => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    const type = (insert: string) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert },
      selection: { anchor: insert.length }, userEvent: 'input.type' })
    view.focus()
    type('/')
    await vi.waitFor(() => expect(host.querySelector('.cm-tooltip-autocomplete')?.textContent).toContain('代码块'))
    key('Enter')
    expect(view.state.doc.toString()).toBe('# ')
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('/')
    type('')
    type('/')
    await vi.waitFor(() => expect(host.querySelector('.cm-tooltip-autocomplete')).toBeTruthy())
    key('ArrowDown')
    key('ArrowDown')
    key('Enter')
    expect(dialog).toHaveBeenCalledWith('image')
    expect(view.state.doc.toString()).toBe('')
    type('/home/')
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(host.querySelector('.cm-tooltip-autocomplete')).toBeNull()
    type('```js\n/')
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(host.querySelector('.cm-tooltip-autocomplete')).toBeNull()
  } finally { app.unmount() }
})

it('restores caret and scroll for the same document only', () => {
  const host = document.body.appendChild(document.createElement('div'))
  function mount(positionKey: string) {
    const app = createApp({ render: () => h(MarkdownEditor, {
      modelValue: '段落\n'.repeat(100), positionKey, live: false, spellcheck: false, typewriter: false,
      focusMode: false, resolveUrl: (url: string) => url,
    }) })
    app.mount(host)
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    Object.defineProperty(view.scrollDOM, 'clientHeight', { value: 300 })
    return { app, view }
  }
  const first = mount('one.md')
  first.view.dispatch({ selection: { anchor: 88 } })
  first.view.scrollDOM.scrollTop = 460
  first.app.unmount()
  expect(writingPosition('one.md', 300)?.viewport?.top).toBe(460)
  expect(writingPosition('one.md', 15)).toEqual({ offset: 15, viewport: undefined })
  const second = mount('two.md')
  expect(second.view.state.selection.main.head).toBe(0)
  second.app.unmount()
  const scroll = vi.spyOn(EditorView, 'scrollIntoView')
  const restored = mount('one.md')
  expect(restored.view.state.selection.main.head).toBe(88)
  expect(scroll).toHaveBeenCalledWith(expect.any(Number), { y: 'start', yMargin: expect.any(Number) })
  restored.app.unmount()
  localStorage.removeItem('moyue:writing-positions')
})

it('keeps the selected text through successive toolbar actions and dismisses on Escape', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(MarkdownEditor, {
    modelValue: '文本', live: false, spellcheck: false, typewriter: false, focusMode: false,
    resolveUrl: (url: string) => url,
  }) })
  const stop = (event: Event) => event.stopImmediatePropagation()
  document.addEventListener('selectionchange', stop, true)
  app.mount(host)
  try {
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    const bar = host.querySelector<HTMLElement>('.format-bar')!
    vi.spyOn(bar.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 300))
    const coords = vi.spyOn(view, 'coordsAtPos').mockReturnValue(new DOMRect(30, 10, 1, 20))
    view.focus()
    view.dispatch({ selection: { anchor: 0, head: 2 }, userEvent: 'select' })
    expect(host.querySelector('.cm-selectionLayer')).toBeNull()
    expect(window.getSelection()?.toString()).toBe('文本')
    expect(bar.hidden).toBe(true)
    for (const label of ['粗体', '斜体']) {
      await vi.waitFor(() => expect(bar.hidden).toBe(false))
      expect(bar.style.top).toBe('38px')
      bar.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.dispatchEvent(new MouseEvent('click', { detail: 1 }))
      expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('文本')
    }
    expect(view.state.doc.toString()).toBe('***文本***')
    await vi.waitFor(() => expect(bar.hidden).toBe(false))
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, value: 520 })
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(bar.classList.contains('docked')).toBe(true))
    coords.mockReturnValue(new DOMRect(30, -50, 1, 20))
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(bar.hidden).toBe(true))
    coords.mockReturnValue(new DOMRect(30, 10, 1, 20))
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, value: 183 })
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(bar.hidden).toBe(false))
    expect(bar.classList.contains('docked')).toBe(false)
    const buttons = bar.querySelectorAll('button')
    buttons[0].focus()
    buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(document.activeElement).toBe(buttons[buttons.length - 1])
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(document.activeElement).toBe(buttons[0])
    view.focus()
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(bar.hidden).toBe(true)
    view.dispatch({ changes: { from: 0, insert: '新' }, userEvent: 'input.type' })
    expect(view.dom.classList.contains('is-typing')).toBe(true)
    view.contentDOM.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(view.dom.classList.contains('is-typing')).toBe(false)
  } finally {
    app.unmount()
    document.removeEventListener('selectionchange', stop, true)
  }
})

it.each(['editor wheel', 'outside wheel', 'window blur'])('ends an interrupted pointer selection on %s', trigger => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(MarkdownEditor, {
    modelValue: '短距离拖选', live: false, spellcheck: false, typewriter: false, focusMode: false,
    resolveUrl: (url: string) => url,
  }) })
  app.mount(host)
  // Happy DOM fires selectionchange synchronously inside CodeMirror's DOM updates.
  const stopNativeSelection = (event: Event) => event.stopImmediatePropagation()
  document.addEventListener('selectionchange', stopNativeSelection, true)
  try {
    const content = host.querySelector('.cm-content')!
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    const scroller = view.scrollDOM
    Object.defineProperties(scroller, { clientHeight: { value: 600 }, scrollHeight: { value: 1800 } })
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 900, 600)
    scroller.scrollTop = 600
    view.dispatch({ selection: { anchor: 1, head: 4 }, userEvent: 'select.pointer' })
    expect(view.dom.classList.contains('has-text-selection')).toBe(true)
    content.addEventListener('mousedown', event => event.stopImmediatePropagation(), { capture: true, once: true })
    const release = vi.fn(() => view.dispatch({ selection: { anchor: 2 }, userEvent: 'select.pointer' }))
    document.addEventListener('mouseup', release, { once: true })
    content.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: 50, clientY: 250 }))
    content.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 53, clientY: 250 }))
    scroller.scrollTop = 100
    scroller.dispatchEvent(new Event('scroll'))
    expect(scroller.scrollTop).toBe(600)

    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 60 })
    if (trigger === 'window blur') window.dispatchEvent(new FocusEvent('blur'))
    else (trigger === 'editor wheel' ? content : document.body).dispatchEvent(wheel)
    scroller.scrollTop = 650
    scroller.dispatchEvent(new Event('scroll'))
    expect(scroller.scrollTop).toBe(650)
    expect(release).toHaveBeenCalledOnce()
    expect(wheel.defaultPrevented).toBe(false)
    expect(view.state.selection.main.from).toBe(1)
    expect(view.state.selection.main.to).toBe(4)

    const move = new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1 })
    content.dispatchEvent(move)
    expect(move.defaultPrevented).toBe(true)
    content.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0 }))
    const nextMove = new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1 })
    content.dispatchEvent(nextMove)
    expect(nextMove.defaultPrevented).toBe(false)
  } finally {
    document.removeEventListener('selectionchange', stopNativeSelection, true)
    app.unmount()
  }
})

describe('editor initialization', () => {
  it('falls back to editable source without changing the draft when live rendering fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const changes: string[] = []
    const onCaret = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(MarkdownEditor, {
      modelValue: '# 原文\n\n内容', live: true, spellcheck: false, typewriter: false, focusMode: false,
      resolveUrl: (url: string) => url, 'onUpdate:modelValue': (value: string) => changes.push(value), onCaret,
    }) })
    app.mount(host)
    await nextTick()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('已切换到源码编辑')
    const view = EditorView.findFromDOM(host.querySelector('.cm-editor') as HTMLElement)!
    expect(view.state.doc.toString()).toBe('# 原文\n\n内容')
    expect(changes).toEqual([])
    const end = view.state.doc.length
    view.dispatch({ changes: { from: end, insert: '新增' }, selection: { anchor: end + 2 } })
    expect(changes).toEqual(['# 原文\n\n内容新增'])
    expect(onCaret).toHaveBeenLastCalledWith({ offset: end + 2, line: 3, column: 5 })
    app.unmount()
  })
})

it.each(['pointer selection', 'keyboard range', 'wheel', 'unclassified selection during a mouse drag'])('cancels pending typewriter centering on %s', async trigger => {
  const host = document.createElement('div')
  document.body.append(host)
  const typewriter = ref(true)
  const app = createApp({ render: () => h(MarkdownEditor, {
    modelValue: 'First\nSecond', live: false, spellcheck: false, typewriter: typewriter.value, focusMode: false,
    resolveUrl: (url: string) => url,
  }) })
  app.mount(host)
  const stopNativeSelection = (event: Event) => event.stopImmediatePropagation()
  document.addEventListener('selectionchange', stopNativeSelection, true)
  const scroll = vi.spyOn(EditorView, 'scrollIntoView')
  try {
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    view.dispatch({ selection: { anchor: 1 } })
    if (trigger === 'wheel') view.scrollDOM.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 50 }))
    else if (trigger === 'keyboard range') {
      view.dispatch({ selection: { anchor: 1, head: 6 }, userEvent: 'select.keyboard' })
      expect(view.dom.classList.contains('has-text-selection')).toBe(true)
      typewriter.value = false
      await nextTick()
      typewriter.value = true
      await nextTick()
    } else if (trigger === 'unclassified selection during a mouse drag') {
      view.contentDOM.addEventListener('mousedown', event => event.stopImmediatePropagation(), { capture: true, once: true })
      view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1 }))
      view.dispatch({ selection: { anchor: 6 }, userEvent: 'select' })
    } else view.dispatch({ selection: { anchor: 6 }, userEvent: 'select.pointer' })
    await new Promise(requestAnimationFrame)
    expect(scroll).not.toHaveBeenCalled()
    view.contentDOM.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 0 }))
    view.dispatch({ selection: { anchor: 8 } })
    expect(view.dom.classList.contains('has-text-selection')).toBe(false)
    await new Promise(requestAnimationFrame)
    expect(scroll).toHaveBeenCalledWith(8, { y: 'center' })
  } finally {
    document.removeEventListener('selectionchange', stopNativeSelection, true)
    app.unmount()
  }
})
