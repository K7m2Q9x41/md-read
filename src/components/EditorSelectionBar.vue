<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { currentCodeFence } from '../liveMarkdown'
import { toggleInlineMarkup } from '../editorInput'
import AppIcon from './AppIcon.vue'

const emit = defineEmits<{ apply: [value: string, start: number, end: number] }>()
const tools = [
  ['bold', '粗体', '**'], ['italic', '斜体', '*'], ['strike', '删除线', '~~'],
  ['code', '行内代码', '`'], ['link', '链接', '['],
] as const
const bar = ref<HTMLElement>()
const active = ref(new Set<string>())
const formats: Record<string, string> = { StrongEmphasis: '**', Emphasis: '*', Strikethrough: '~~', InlineCode: '`' }

function placeBar(view: EditorView, el: HTMLElement, from: number, to: number) {
  const first = view.coordsAtPos(from, 1)
  const last = view.coordsAtPos(to, -1)
  const frame = el.parentElement!.getBoundingClientRect()
  const anchor = first ?? last
  if ((!anchor && (to <= view.viewport.from || from >= view.viewport.to)) ||
      (last && last.bottom < frame.top) || (first && first.top > frame.bottom)) return false
  el.classList.remove('docked')
  function dock() {
    el.classList.add('docked')
    el.style.left = '6px'
    // Dock at the edge farthest from the start of the selection.
    el.style.top = anchor && anchor.top < frame.top + frame.height / 2
      ? Math.max(0, frame.height - 38) + 'px' : '6px'
    return true
  }
  if (!anchor) return dock()
  const width = el.offsetWidth, height = el.offsetHeight
  if (width + 8 > frame.width) return dock()
  const center = last && Math.abs(last.top - anchor.top) < 3 ? (anchor.left + last.right) / 2 : anchor.left
  const left = Math.max(frame.left + 4, Math.min(frame.right - width - 4, center - width / 2))
  const beside = anchor.top + (anchor.bottom - anchor.top - height) / 2
  const rows = [first && first.top - height - 8, last && last.bottom + 8, beside]
  // The line boxes span the page. Measure their contents to find empty space beside short lines.
  const range = document.createRange()
  const lines = Array.from(view.contentDOM.children, node => ({ node, rect: node.getBoundingClientRect() }))
  let best: { x: number; y: number; distance: number } | undefined
  for (const y of rows) {
    if (y === null || y < frame.top + 4 || y + height > frame.bottom - 4) continue
    const overlaps = (r: DOMRect) => r.bottom > y - 4 && r.top < y + height + 4
    const ink = lines.filter(({ rect }) => overlaps(rect)).flatMap(({ node, rect }) => {
      if (!node.classList.contains('cm-line')) return [rect]
      range.selectNodeContents(node)
      return Array.from(range.getClientRects()).filter(r => r.width && overlaps(r))
    })
    const candidates = [left, ...ink.flatMap(r => [r.right + 10, r.left - width - 10])]
    candidates.sort((a, b) => Math.abs(a - left) - Math.abs(b - left))
    const x = candidates.find(x => x >= frame.left + 4 && x + width <= frame.right - 4 &&
      ink.every(r => x + width + 6 <= r.left || x >= r.right + 6))
    if (x === undefined) continue
    const distance = Math.hypot(x - left, y - beside)
    if (!best || distance < best.distance) best = { x, y, distance }
    if (x === left) break
  }
  if (!best) return dock()
  el.style.left = Math.round(best.x - frame.left) + 'px'
  el.style.top = Math.round(best.y - frame.top) + 'px'
  return true
}
let editor: EditorView | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let layoutFrame: number | undefined

function reposition() {
  if (!editor || layoutFrame !== undefined) return
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = undefined
    const el = bar.value
    if (!editor || !el) return
    const { from, to } = editor.state.selection.main
    el.hidden = false
    el.hidden = !placeBar(editor, el, from, to)
  })
}

function hide() {
  if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame)
  layoutFrame = undefined
  clearTimeout(timer)
  timer = undefined
  editor = null
  if (bar.value) bar.value.hidden = true
}

function show(view: EditorView, keyboard = false, delay = 120) {
  hide()
  const { from, to, empty } = view.state.selection.main
  if (empty || view.state.readOnly || view.state.selection.ranges.length !== 1) return
  timer = setTimeout(() => {
    timer = undefined
    const el = bar.value
    if (!el || !view.hasFocus || view.composing || currentCodeFence(view.state)) return
    if (!view.state.sliceDoc(from, to).trim()) return
    el.hidden = false
    el.hidden = !placeBar(view, el, from, to)
    const marks = new Set<string>()
    let node = syntaxTree(view.state).resolveInner(from, 1)
    while (node.parent) {
      if (node.to >= to && formats[node.name]) marks.add(formats[node.name])
      node = node.parent
    }
    active.value = marks
    editor = view
    if (keyboard && !el.hidden) el.querySelector('button')?.focus({ preventScroll: true })
  }, delay)
}

function apply(mark: string, keyboard: boolean) {
  const view = editor
  if (!view) return
  const { from, to } = view.state.selection.main
  const value = view.state.doc.toString()
  view.focus()
  if (mark === '[') {
    const url = 'https://'
    emit('apply', value.slice(0, from) + '[' + value.slice(from, to) + '](' + url + ')' + value.slice(to), to + 3, to + 3 + url.length)
    hide()
  } else {
    const next = toggleInlineMarkup(value, from, to, mark, mark, '')
    emit('apply', next.value, next.start, next.end)
    show(view, keyboard, 0)
  }
}

function navigate(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !bar.value) return
  const buttons = Array.from(bar.value.querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1 }
  if (!Object.hasOwn(next, event.key)) return
  event.preventDefault()
  event.stopPropagation()
  buttons[(next[event.key as keyof typeof next] + buttons.length) % buttons.length].focus({ preventScroll: true })
}

function escape() {
  if (!editor && !timer) return false
  editor?.focus()
  hide()
  return true
}
onBeforeUnmount(hide)
defineExpose({ show, hide, escape, reposition })
</script>

<template>
  <div ref="bar" hidden class="format-bar" role="group" aria-label="选中文本格式"
    @mousedown.prevent @keydown="navigate" @keydown.esc.stop.prevent="escape">
    <button v-for="[icon, label, mark] in tools" :key="icon" type="button"
      :aria-label="label" :title="label" :aria-pressed="icon === 'link' ? undefined : active.has(mark)" @click="apply(mark, $event.detail === 0)">
      <AppIcon :name="icon" :size="16" />
    </button>
  </div>
</template>

<style scoped>
.format-bar:not([hidden]) {
  position: absolute; z-index: 6; display: flex; gap: 2px; padding: 3px 5px;
  background: var(--surface-raised); border: 1px solid var(--border); border-radius: 10px;
  box-shadow: 0 2px 4px rgb(0 0 0 / 5%), 0 6px 18px rgb(0 0 0 / 10%); color: var(--ink);
}
button {
  display: grid; place-items: center; width: 32px; height: 32px; padding: 0;
  border: none; background: transparent; color: inherit; border-radius: 7px; cursor: pointer;
}
button:nth-child(4) { position: relative; margin-inline-start: 9px; }
button:nth-child(4)::before {
  content: ''; position: absolute; inset-inline-start: -6px; height: 16px; width: 1px; background: var(--border);
}
.format-bar.docked:not([hidden]) {
  max-width: calc(100% - 12px); box-sizing: border-box; height: 32px; padding: 1px 3px;
  border-radius: 8px; box-shadow: 0 1px 4px rgb(0 0 0 / 8%); animation: none;
}
.docked button { height: 28px; min-width: 0; }
button:hover, button:focus-visible, button[aria-pressed=true] { color: var(--accent); background: var(--accent-soft); }
button[aria-pressed=true] { box-shadow: inset 0 -2px var(--accent); }
button:focus-visible { outline: 2px solid var(--accent); }
@media (pointer: coarse) { button { width: 44px; height: 44px; } }
@media (prefers-reduced-motion: no-preference) {
  button { transition: color 100ms ease, background-color 100ms ease; }
  .format-bar:not([hidden]) { animation: reveal 110ms ease-out; }
  @keyframes reveal { from { opacity: 0; transform: translateY(2px); } }
}
</style>
