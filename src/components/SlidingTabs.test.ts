// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SlidingTabs from './SlidingTabs.vue'

it.each([
  { vertical: false, key: 'ArrowLeft' },
  { vertical: true, key: 'ArrowUp' },
])('keeps applied state separate and skips disabled tabs with $key', async ({ vertical, key }) => {
  const host = document.createElement('div')
  document.body.append(host)
  const selected = ref('first')
  const app = createApp(() => h(SlidingTabs, {
    label: '分类',
    vertical,
    selected: selected.value,
    applied: 'first',
    items: [
      { label: '第一项', value: 'first' },
      { label: '加载中', value: 'loading', disabled: true },
      { label: '最后一项', value: 'last' },
    ],
    onSelect: (value: string) => { selected.value = value },
  }))
  app.mount(host)
  try {
    const [first, , last] = host.querySelectorAll('button')
    last.click()
    await nextTick()
    expect(last.getAttribute('aria-selected')).toBe('true')
    expect(first.getAttribute('aria-current')).toBe('true')
    last.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await nextTick()
    expect(selected.value).toBe('first')
    expect(document.activeElement).toBe(first)
    expect(first.tabIndex).toBe(0)
    expect(last.tabIndex).toBe(-1)
  } finally {
    app.unmount()
    host.remove()
  }
})

it('stretches, necks and settles on a wider tab', async () => {
  const selected = ref('a')
  const host = document.createElement('div')
  const app = createApp(() => h(SlidingTabs, {
    label: '视图', selected: selected.value,
    items: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
  }))
  app.mount(host)
  try {
    const track = host.firstElementChild!
    Object.defineProperty(track, 'scrollWidth', { value: 300 })
    track.querySelectorAll('button').forEach((button, i) => {
      Object.defineProperties(button, {
        offsetLeft: { value: i * 80 }, offsetWidth: { value: i ? 100 : 80 }, offsetHeight: { value: 30 },
      })
    })
    let tick!: FrameRequestCallback
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { tick = cb; return 1 })
    vi.spyOn(performance, 'now').mockReturnValue(0)
    selected.value = 'b'
    await nextTick()
    selected.value = 'a'
    await nextTick()
    for (let ms = 10; ms <= 540; ms += 10) tick(ms)
    selected.value = 'b'
    await nextTick()
    const glass = host.querySelector<HTMLElement>('.liquid-tab')!
    // Vue has patched the new width, but the first frame hasn't run yet.
    const scaleX = () => glass.style.transform === 'none' ? 1 : parseFloat(glass.style.transform.slice(6))
    expect(scaleX() * parseFloat(glass.style.width)).toBeCloseTo(80)
    // A busy view can delay the first frame. Don't skip the takeoff.
    tick(90)
    expect(glass.classList.contains('moving')).toBe(true)
    const leftEdge = () => parseFloat(glass.style.translate) - (scaleX() - 1) * 50
    expect(Math.abs(leftEdge())).toBeLessThan(6)
    for (let ms = 100; ms <= 200; ms += 10) tick(ms)
    expect(glass.style.width).toBe('100px')
    expect(scaleX()).toBeGreaterThan(1)
    expect(glass.style.clipPath).toContain('path')
    expect(glass.style.clipPath).not.toMatch(/[\r\n]/)
    for (let ms = 210; ms <= 360; ms += 10) tick(ms)
    expect(leftEdge()).toBeGreaterThan(80)
    for (let ms = 370; ms <= 630; ms += 10) tick(ms)
    expect(glass.style.width).toBe('100px')
    expect(glass.style.clipPath).toBe('none')
    expect(glass.style.transform).toBe('none')
    expect(glass.classList.contains('moving')).toBe(false)
  } finally {
    vi.restoreAllMocks()
    app.unmount()
  }
})
