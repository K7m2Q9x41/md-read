<script setup lang="ts">
import { formatClipboardToMarkdown } from '../pasteMarkdown'
import { completionKeymap, completionStatus, startCompletion, closeCompletion } from '@codemirror/autocomplete'
import { canInsertBlock, quickInsert, type InsertDialog } from '../editorQuickInsert'
import AppIcon from './AppIcon.vue'
import { rememberWritingPosition, writingPosition } from '../editorPosition'
import { computed, getCurrentInstance, h, render, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { Compartment, EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, dropCursor, lineNumbers, highlightActiveLine } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, isolateHistory, undo, redo, undoDepth, redoDepth } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { Subscript, Superscript } from '@lezer/markdown'
import { syntaxHighlighting, defaultHighlightStyle, syntaxTree } from '@codemirror/language'
import { isTopLevelParagraph } from '../editorInput'
import { paragraphFocus, writingStreak } from '../editorImmersion'
import { currentCodeFence, liveMarkdown } from '../liveMarkdown'
import { editorCodeHighlight } from '../editorCodeHighlight'
import { editorCodeFolding } from '../editorCodeFolding'
import type { ThemeManifest } from '../types'
import { editorDirectoryTrees } from '../parser'
import EditorDirectoryNavigator from './EditorDirectoryNavigator.vue'
import EditorSelectionBar from './EditorSelectionBar.vue'
import MermaidBlock from './MermaidBlock.vue'

const props = withDefaults(defineProps<{ modelValue: string; positionKey?: string; directoryTreeSource?: string; live: boolean; spellcheck: boolean; typewriter: boolean; focusMode: boolean; themeMode?: ThemeManifest['mode']; autofocusing?: boolean; resolveUrl: (url: string) => string }>(), { autofocusing: true })
const emit = defineEmits<{
  'insert-dialog': [kind: InsertDialog]
  'update:modelValue': [value: string]
  caret: [position: { offset: number; line: number; column: number }]
  keydown: [event: KeyboardEvent]
  paste: [event: ClipboardEvent]
  copy: [event: ClipboardEvent]
  cut: [event: ClipboardEvent]
  history: [state: { undo: boolean; redo: boolean }]
  message: [text: string]
  link: [url: string]
  'code-language': [language: string]
  'refresh-directory-tree': []
}>()
const host = ref<HTMLElement | null>(null)
const insertAt = ref<{ pos: number; left: number; top: number }>()
function hoverLine(event: PointerEvent) {
  stopTyping()
  if (view?.dom.classList.contains('quiet-writing') && !event.buttons) {
    const frame = view.dom.getBoundingClientRect()
    if (event.clientY < frame.top + 40 || event.clientY > frame.bottom - 40) revealControls()
  }
  if (!view || event.buttons || event.pointerType === 'touch' || view.compositionStarted || completionStatus(view.state)) {
    insertAt.value = undefined
    return
  }
  const target = event.target as Element
  if (target.closest('.insert-handle')) return
  const line = target.closest('.cm-line')
  if (!line || !view.contentDOM.contains(line)) {
    // Keep the handle reachable across the gap between the text and the margin.
    const button = host.value?.parentElement?.querySelector('.insert-handle')?.getBoundingClientRect()
    if (!button || event.clientY < button.top || event.clientY > button.bottom || event.clientX < button.left || event.clientX > button.right + 10) insertAt.value = undefined
    return
  }
  const pos = view.posAtDOM(line)
  if (view.state.doc.lineAt(pos).length || !canInsertBlock(view.state, pos)) {
    insertAt.value = undefined
    return
  }
  if (insertAt.value?.pos === pos) return
  const bounds = line.getBoundingClientRect()
  const frame = host.value!.getBoundingClientRect()
  insertAt.value = { pos, left: Math.max(0, bounds.left - frame.left - 32), top: bounds.top - frame.top + (bounds.height - 26) / 2 }
}
function openInsert() {
  if (!view || !insertAt.value || view.compositionStarted) return
  const anchor = insertAt.value.pos
  insertAt.value = undefined
  view.focus()
  view.dispatch({ selection: { anchor }, userEvent: 'select.pointer' })
  startCompletion(view)
}
const streak = writingStreak()
function revealControls() {
  streak.reset()
  view?.dom.classList.remove('quiet-writing')
}
const formatBar = ref<InstanceType<typeof EditorSelectionBar>>()
function stopTyping() {
  view?.dom.classList.remove('is-typing')
}
function leaveEditor(event: FocusEvent) {
  revealControls()
  if (!(event.relatedTarget instanceof Node && host.value?.parentElement?.contains(event.relatedTarget))) {
    stopTyping()
    formatBar.value?.hide()
  }
}
const fallback = ref(false)
const failed = ref(false)
const appearance = new Compartment()
const setMatches = StateEffect.define<DecorationSet>()
const findHighlights = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setMatches)) return effect.value
    return tr.docChanged ? Decoration.none : value
  },
  provide: field => EditorView.decorations.from(field),
})
let view: EditorView | null = null
let publishing = false
let lastCell: HTMLTextAreaElement | null = null
let selectionPointerDown = false
let selectionDragFrozen = false
let selectionScrollTop: number | null = null
let typewriterFrame: number | null = null
let outlineJump: { anchor: number; margin?: number } | null = null
let outlineResizeObserver: ResizeObserver | undefined
const cursorLine = ref(1)
const treeAnchorTop = ref<number | null>(null)
const directoryTreeSource = computed(() => props.directoryTreeSource ?? props.modelValue)
const directoryTrees = computed(() => editorDirectoryTrees(directoryTreeSource.value))
const activeDirectoryTree = computed(() => directoryTrees.value.find(tree => cursorLine.value >= tree.startLine && cursorLine.value <= tree.endLine))
const treeAnchorMeasure = {
  read(editor: EditorView) {
    if (!activeDirectoryTree.value || !host.value) return null
    const bounds = editor.scrollDOM.getBoundingClientRect()
    const line = editor.lineBlockAt(editor.state.selection.main.from)
    const top = editor.documentTop + line.top
    if (top + line.height <= bounds.top || top >= bounds.bottom) return null
    return Math.max(bounds.top, top) - host.value.getBoundingClientRect().top
  },
  write(top: number | null) { treeAnchorTop.value = top },
}
watch([cursorLine, activeDirectoryTree], () => view?.requestMeasure(treeAnchorMeasure))

const outlineTopMargin = 16
const outlineMeasure = {
  read(editor: EditorView) {
    const jump = outlineJump
    if (!jump) return null
    const scroller = editor.scrollDOM
    const caret = jump.margin === undefined ? editor.coordsAtPos(jump.anchor, 1) : null
    const top = caret?.top ?? editor.documentTop + editor.lineBlockAt(jump.anchor).top
    const position = scroller.scrollTop + top - scroller.getBoundingClientRect().top - (jump.margin ?? outlineTopMargin)
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    return { jump, top: Math.min(maxScroll, Math.max(0, position)) }
  },
  write(position: { jump: { anchor: number }; top: number } | null, editor: EditorView) {
    const scroller = editor.scrollDOM
    if (position && position.jump === outlineJump && Math.abs(scroller.scrollTop - position.top) >= 1) {
      scroller.scrollTo({ top: position.top, behavior: 'instant' })
    }
  },
}

function cancelOutlineJump() {
  outlineJump = null
  outlineResizeObserver?.disconnect()
}

function jumpToHeading(offset: number) {
  if (!view) return
  resetSelectionDrag()
  const anchor = Math.min(offset, view.state.doc.length)
  view.focus()
  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: outlineTopMargin }),
    userEvent: 'select.outline',
  })
  trackViewportAnchor(view, anchor)
}

function trackViewportAnchor(editor: EditorView, anchor: number, margin?: number) {
  outlineJump = { anchor, margin }
  editor.requestMeasure(outlineMeasure)
  // Images above the target can resize the rendered document after the initial reveal.
  if (typeof ResizeObserver !== 'undefined') {
    outlineResizeObserver ??= new ResizeObserver(() => view?.requestMeasure(outlineMeasure))
    outlineResizeObserver.observe(editor.contentDOM)
  }
}

function jumpToDirectoryLine(number: number) {
  if (!view || directoryTreeSource.value !== props.modelValue || number > view.state.doc.lines) return
  cancelOutlineJump()
  const line = view.state.doc.line(number)
  const offset = line.from + line.text.trimEnd().length
  view.focus()
  view.dispatch({ selection: { anchor: offset }, scrollIntoView: true })
}

function jumpToDocumentEdge(edge: 'start' | 'end') {
  if (!view) return
  cancelOutlineJump()
  const anchor = edge === 'start' ? 0 : view.state.doc.length
  resetSelectionDrag()
  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, edge === 'start'
      ? { y: 'start', yMargin: view.documentPadding.top + view.defaultLineHeight }
      : { y: 'end' }),
    userEvent: 'select.document-edge',
  })
  view.focus()
}

function onSelectionMouseDown(event: MouseEvent) {
  formatBar.value?.hide()
  const target = event.target
  if (event.button !== 0 || !(target instanceof Element) || !target.closest('.cm-content')) return
  cancelTypewriterCenter()
  if (target.closest('input, textarea, button, a, .live-preview-widget, .live-table-widget, .live-diagram-widget')) return
  selectionPointerDown = true
  selectionDragFrozen = false
  selectionScrollTop = null
  trackSelectionScroll(event.clientY)
  const scroller = view?.scrollDOM
  scroller?.scrollTo({ top: scroller.scrollTop, behavior: 'instant' })
}
function trackSelectionScroll(clientY: number) {
  const scroller = view?.scrollDOM
  if (!scroller) return
  const { top, bottom } = scroller.getBoundingClientRect()
  // Keep native drag-to-scroll available at the editor's top and bottom edges.
  if (clientY <= top + 8 || clientY >= bottom - 8) selectionScrollTop = null
  else selectionScrollTop ??= scroller.scrollTop
}
function onSelectionMouseMove(event: MouseEvent) {
  if (!(event.buttons & 1)) {
    if (selectionPointerDown) finishSelectionDrag(event)
    resetSelectionDrag()
  } else if (selectionDragFrozen) {
    event.preventDefault()
    event.stopImmediatePropagation()
  } else if (selectionPointerDown) {
    trackSelectionScroll(event.clientY)
    restoreSelectionScroll()
  }
}
function resetSelectionDrag() {
  selectionPointerDown = false
  selectionDragFrozen = false
  selectionScrollTop = null
}
function onSelectionMouseUp(event: MouseEvent) {
  if (event.isTrusted && event.button === 0) {
    if (selectionPointerDown && !selectionDragFrozen && view) formatBar.value?.show(view)
    resetSelectionDrag()
  }
}
function finishSelectionDrag(event: MouseEvent | FocusEvent) {
  cancelTypewriterCenter()
  if (!selectionPointerDown || selectionDragFrozen) return
  selectionDragFrozen = true
  selectionScrollTop = null
  const currentView = view
  const state = currentView?.state
  document.dispatchEvent(new MouseEvent('mouseup', {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 0,
    clientX: event instanceof MouseEvent ? event.clientX : 0,
    clientY: event instanceof MouseEvent ? event.clientY : 0,
  }))
  // Releasing a pending click inside an existing selection can collapse it.
  if (currentView && state && currentView.state.doc === state.doc && !state.selection.eq(currentView.state.selection)) {
    currentView.dispatch({ selection: state.selection, userEvent: 'select.pointer' })
  }
}

function onFocus(event: FocusEvent) {
  lastCell = event.target instanceof HTMLTextAreaElement && event.target.closest('.live-table-widget') ? event.target : null
}
function wrapInlineCell(before: string, after: string, placeholder: string) {
  const input = lastCell
  if (!input?.isConnected || !props.live) return false
  const start = input.selectionStart, end = input.selectionEnd, value = input.value
  const selected = value.slice(start, end) || placeholder
  const unwrapped = start >= before.length && value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after
  input.value = unwrapped ? value.slice(0, start - before.length) + selected + value.slice(end + after.length) : value.slice(0, start) + before + selected + after + value.slice(end)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.focus()
  const caret = start + (unwrapped ? -before.length : before.length)
  input.setSelectionRange(caret, caret + selected.length)
  return true
}
const appContext = getCurrentInstance()!.appContext
const liveExtensions = liveMarkdown({ resolveUrl: url => props.resolveUrl(url), openLink: url => emit('link', url), message: text => emit('message', text), selectCodeLanguage: language => emit('code-language', language), renderDiagram(root, code) {
  const node = h(MermaidBlock, { code, large: true })
  node.appContext = appContext
  render(node, root)
  return () => render(null, root)
} })
const extensions = () => [
  props.live && !fallback.value ? liveExtensions : [lineNumbers(), syntaxHighlighting(defaultHighlightStyle)],
  props.focusMode && !fallback.value ? paragraphFocus : [],
  EditorView.contentAttributes.of({ 'aria-label': props.live && !fallback.value ? 'Markdown 所见即所得编辑器' : 'Markdown 源码编辑器', spellcheck: String(props.spellcheck) }),
]

function replaceSource(value: string, start?: number, end = start, isolated = false) {
  if (!view) return
  const previous = view.state.doc.toString()
  let from = 0, oldEnd = previous.length, newEnd = value.length
  while (from < oldEnd && from < newEnd && previous[from] === value[from]) from++
  while (oldEnd > from && newEnd > from && previous[oldEnd - 1] === value[newEnd - 1]) { oldEnd--; newEnd-- }
  view.dispatch({
    ...(previous !== value ? { changes: { from, to: oldEnd, insert: value.slice(from, newEnd) }, userEvent: 'input.command' } : {}),
    ...(start !== undefined ? { selection: { anchor: Math.min(start, value.length), head: Math.min(end ?? start, value.length) }, scrollIntoView: true } : {}),
    annotations: isolated ? isolateHistory.of('full') : undefined,
  })
}

function centerCaret() {
  if (!view || !props.typewriter || selectionPointerDown || view.compositionStarted || !view.state.selection.main.empty) return
  view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) })
}

function cancelTypewriterCenter() {
  if (typewriterFrame === null) return
  cancelAnimationFrame(typewriterFrame)
  typewriterFrame = null
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
function savePosition() {
  clearTimeout(saveTimer)
  if (!view || !props.positionKey || !view.scrollDOM.clientHeight) return
  const { doc, selection } = view.state
  const top = view.scrollDOM.scrollTop
  const block = view.lineBlockAtHeight(top + view.scrollDOM.clientHeight / 3)
  rememberWritingPosition({ path: props.positionKey, offset: selection.main.head,
    length: doc.length, top, anchor: block.from, margin: block.top + view.documentPadding.top - top })
}
function queuePosition() {
  if (!props.positionKey) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(savePosition, 450)
}
onMounted(() => {
  host.value!.addEventListener('focusin', onFocus)
  host.value!.addEventListener('mousedown', onSelectionMouseDown, true)
  document.addEventListener('wheel', finishSelectionDrag, { capture: true, passive: true })
  document.addEventListener('mousemove', onSelectionMouseMove, true)
  document.addEventListener('mouseup', onSelectionMouseUp, true)
  window.addEventListener('blur', finishSelectionDrag)
  const createEditor = () => new EditorView({ parent: host.value!, state: EditorState.create({ doc: props.modelValue, extensions: [
    // Tauri's packaged CSP requires dynamic editor styles to reuse its style nonce.
    EditorView.cspNonce.of(document.querySelector<HTMLStyleElement>('style[nonce]')?.nonce ?? ''),
    EditorState.lineSeparator.of('\n'), ...(fallback.value ? [] : [markdown({ base: markdownLanguage, extensions: [Subscript, Superscript] }), editorCodeHighlight]), history(), dropCursor(), highlightActiveLine(), EditorView.lineWrapping,
    quickInsert(kind => emit('insert-dialog', kind)),
    Prec.highest(keymap.of(completionKeymap.filter(binding => binding.key && binding.key !== 'Ctrl-Space'))),
    keymap.of([...historyKeymap, ...defaultKeymap]), appearance.of(extensions()), editorCodeFolding, findHighlights,
    // Ignore pending caret reveals while the mouse is selecting. Edge scrolling uses the scroller directly.
    EditorView.scrollHandler.of(() => selectionPointerDown && !selectionDragFrozen),
    EditorView.scrollMargins.of(editor => props.typewriter || selectionPointerDown ? null :
      { bottom: Math.min(editor.defaultLineHeight * 3, editor.scrollDOM.clientHeight / 4) }),
    Prec.high(EditorView.domEventHandlers({
      keydown(event, editor) {
        if (event.isComposing || event.keyCode === 229) return false
        if (event.key === 'Escape') revealControls()
        if (event.key === 'Escape' && formatBar.value?.escape()) {
          event.stopPropagation()
          return true
        }
        if (event.altKey && event.key === 'F10' && !editor.state.selection.main.empty) {
          formatBar.value?.show(editor, true, 0)
          return true
        }
        emit('keydown', event)
        return event.defaultPrevented
      },
      compositionstart(_, editor) {
        closeCompletion(editor)
        insertAt.value = undefined
        formatBar.value?.hide()
        cancelTypewriterCenter()
        editor.dom.classList.remove('has-caret-glide')
      },
    })),
    EditorView.domEventHandlers({
      paste(event) { emit('paste', event); return event.defaultPrevented },
      copy(event) { emit('copy', event); return event.defaultPrevented },
      cut(event) { emit('cut', event); return event.defaultPrevented },
    }),
    EditorView.updateListener.of(update => {
      if (update.docChanged || (update.selectionSet && !update.transactions.some(transaction => transaction.isUserEvent('select.outline')))) cancelOutlineJump()
      if (update.docChanged) { publishing = true; try { emit('update:modelValue', update.state.doc.toString()) } finally { publishing = false } }
      if (update.docChanged || update.selectionSet) {
        queuePosition()
        insertAt.value = undefined
        formatBar.value?.hide()
        const keyboardSelection = update.transactions.some(t => t.annotation(Transaction.userEvent) === 'select' || t.isUserEvent('select.keyboard'))
        if (!selectionPointerDown && !update.view.compositionStarted && !update.docChanged && keyboardSelection) {
          formatBar.value?.show(update.view)
        }
        if (update.docChanged && update.transactions.some(t => t.isUserEvent('input.type'))) {
          update.view.dom.classList.add('is-typing')
          if (streak.type(performance.now())) update.view.dom.classList.add('quiet-writing')
        } else if (!update.state.selection.main.empty) {
          revealControls()
        }
        cancelTypewriterCenter()
        const offset = update.state.selection.main.head
        const line = update.state.doc.lineAt(offset)
        const previous = update.startState.selection.main
        const current = update.state.selection.main
        update.view.dom.classList.toggle('has-text-selection', !current.empty)
        const localMove = previous.empty && current.empty && Math.abs(current.head - previous.head) <= 4
          && line.number === update.startState.doc.lineAt(previous.head).number
        const typingOrKeyboard = keyboardSelection || update.transactions.some(transaction =>
          transaction.isUserEvent('input.type') || transaction.isUserEvent('delete'))
        update.view.dom.classList.toggle('has-caret-glide', props.live && !fallback.value && localMove && typingOrKeyboard && !update.view.composing
          && !update.transactions.some(transaction => transaction.isUserEvent('input.type.compose')))
        cursorLine.value = line.number
        emit('caret', { offset, line: line.number, column: offset - line.from + 1 })
        emit('history', { undo: undoDepth(update.state) > 0, redo: redoDepth(update.state) > 0 })
        if (props.typewriter && current.empty && !update.view.compositionStarted && !selectionPointerDown && !update.transactions.some(transaction => transaction.isUserEvent('select.pointer') || transaction.isUserEvent('select.outline') || transaction.isUserEvent('select.document-edge') || transaction.isUserEvent('select.fold') || transaction.isUserEvent('select.table') || transaction.isUserEvent('input.table'))) {
          typewriterFrame = requestAnimationFrame(() => {
            typewriterFrame = null
            centerCaret()
          })
        }
      }
      if (update.viewportChanged && !update.docChanged && !update.selectionSet) update.view.dom.classList.remove('has-caret-glide')
      if (update.geometryChanged || update.viewportChanged) formatBar.value?.reposition()
      if (activeDirectoryTree.value && (update.geometryChanged || update.viewportChanged)) update.view.requestMeasure(treeAnchorMeasure)
    }),
  ] }) })
  try {
    view = createEditor()
  } catch (error) {
    console.error('Markdown editor initialization failed', error)
    fallback.value = true
    host.value!.replaceChildren()
    try {
      view = createEditor()
      emit('message', '实时编辑器加载失败，已切换到源码编辑；草稿内容未改变')
    } catch (fallbackError) {
      console.error('Markdown source editor initialization failed', fallbackError)
      host.value!.replaceChildren()
      failed.value = true
      emit('message', '编辑器加载失败，原文可复制；请退出编辑后重试')
    }
  }
  if (props.autofocusing) view?.focus()
  window.addEventListener('pagehide', savePosition)
  if (view && props.positionKey) {
    const saved = writingPosition(props.positionKey, view.state.doc.length)
    if (saved) {
      const viewport = saved.viewport
      const restore = viewport && viewport.top > 0 ? viewport : undefined
      view.dispatch({ selection: { anchor: saved.offset }, userEvent: 'select.outline',
        scrollIntoView: !viewport,
        effects: restore ? EditorView.scrollIntoView(restore.anchor, { y: 'start', yMargin: restore.margin }) : [] })
      if (restore) trackViewportAnchor(view, restore.anchor, restore.margin)
    }
  }
  view?.requestMeasure(treeAnchorMeasure)
  view?.scrollDOM.addEventListener('scroll', onEditorScroll, { passive: true })
})
function restoreSelectionScroll() {
  const scroller = view?.scrollDOM
  if (!scroller || selectionScrollTop === null) return
  const top = Math.min(selectionScrollTop, Math.max(0, scroller.scrollHeight - scroller.clientHeight))
  if (Math.abs(scroller.scrollTop - top) > 1) scroller.scrollTo({ top, behavior: 'instant' })
}
function onEditorScroll() {
  queuePosition()
  insertAt.value = undefined
  formatBar.value?.reposition()
  restoreSelectionScroll()
  if (activeDirectoryTree.value) view?.requestMeasure(treeAnchorMeasure)
}
watch(() => props.modelValue, value => { if (!publishing && view?.state.doc.toString() !== value) replaceSource(value) })
watch(() => [props.live, props.spellcheck, props.focusMode], () => {
  revealControls()
  cancelOutlineJump()
  view?.dispatch({ effects: appearance.reconfigure(extensions()) })
})
watch(() => props.typewriter, () => {
  cancelTypewriterCenter()
  centerCaret()
})
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', savePosition)
  savePosition()
  cancelOutlineJump()
  cancelTypewriterCenter()
  host.value?.removeEventListener('focusin', onFocus)
  host.value?.removeEventListener('mousedown', onSelectionMouseDown, true)
  document.removeEventListener('wheel', finishSelectionDrag, true)
  document.removeEventListener('mousemove', onSelectionMouseMove, true)
  document.removeEventListener('mouseup', onSelectionMouseUp, true)
  window.removeEventListener('blur', finishSelectionDrag)
  view?.scrollDOM.removeEventListener('scroll', onEditorScroll)
  view?.destroy()
  view = null
})

defineExpose({
  selectionForFind() {
    if (!view) return ''
    const { from, to } = view.state.selection.main
    const value = view.state.sliceDoc(from, to)
    if (!props.live || fallback.value || !value || value.includes('\n')) return value
    const node = syntaxTree(view.state).resolve(from, 1)
    if (!/^ATXHeading/.test(node.name) && !/^ATXHeading/.test(node.parent?.name ?? '')) return value
    return value.replace(/^ {0,3}#{1,6}[ \t]+/, '').replace(/[ \t]+#+[ \t]*$/, '')
  },
  writingOffset() {
    if (!view) return 0
    const head = view.state.selection.main.head
    const bounds = view.scrollDOM.getBoundingClientRect()
    const caret = view.coordsAtPos(head)
    if (!bounds.height || (caret && caret.bottom >= bounds.top && caret.top <= bounds.bottom)) return head
    return view.lineBlockAtHeight(view.scrollDOM.scrollTop + bounds.height / 3).from
  },
  highlightMatches(matches: { start: number; end: number }[], index: number) {
    if (!view) return
    const length = view.state.doc.length
    const ranges = matches.flatMap(({ start, end }, i) => start < end && end <= length
      ? [Decoration.mark({ class: i === index ? 'find-hit current' : 'find-hit' }).range(start, end)] : [])
    view.dispatch({ effects: setMatches.of(Decoration.set(ranges)) })
  },
  goToLine(number: number) {
    if (!view || !Number.isInteger(number) || number < 1 || number > view.state.doc.lines) return false
    const anchor = view.state.doc.line(number).from
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) })
    view.focus()
    return true
  },
  get lineCount() { return view?.state.doc.lines ?? 1 },
  formatClipboardToMarkdown,
  get selectionStart() { return view?.state.selection.main.from ?? 0 },
  get selectionEnd() { return view?.state.selection.main.to ?? 0 },
  get scrollTop() { return view?.scrollDOM.scrollTop ?? 0 },
  set scrollTop(value: number) { if (view) view.scrollDOM.scrollTop = value },
  get clientHeight() { return view?.scrollDOM.clientHeight ?? 0 },
  focus: () => view?.focus(),
  jumpToHeading,
  setSelectionRange(start: number, end: number, align: 'nearest' | 'start' | 'center' = 'nearest') {
    if (!view) return
    cancelOutlineJump()
    const anchor = Math.min(start, view.state.doc.length)
    view.dispatch({
      selection: { anchor, head: Math.min(end, view.state.doc.length) },
      ...(align === 'nearest'
        ? { scrollIntoView: true }
        : { userEvent: 'select.outline', effects: EditorView.scrollIntoView(anchor, { y: align, yMargin: 16 }) }),
    })
  },
  replaceSource,
  mediaDropOffset(x: number, y: number) {
    if (!view) return null
    const position = view.posAtCoords({ x, y }) ?? view.state.selection.main.to
    let block = syntaxTree(view.state).resolveInner(position, 1)
    while (block.parent?.parent) block = block.parent
    return view.state.doc.lineAt(block.parent ? block.to : position).to
  },
  animateDroppedImages(from: number, to: number) {
    const editor = view
    if (!editor) return
    const doc = editor.state.doc
    requestAnimationFrame(() => {
      if (view !== editor || editor.state.doc !== doc) return
      for (const image of editor.dom.querySelectorAll<HTMLElement>('[data-image-offset]')) {
        const offset = Number(image.dataset.imageOffset)
        if (offset >= from && offset < to) image.classList.add('is-dropped-photo')
      }
    })
  },
  placeContextCaret(event: MouseEvent) {
    if (!view || !(event.target instanceof Element) || !view.contentDOM.contains(event.target)) return
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
    const { from, to } = view.state.selection.main
    if (position !== null && (position < from || position > to)) view.dispatch({ selection: { anchor: position } })
  },
  imageAt(event: MouseEvent) {
    if (!view || !host.value?.contains(event.target as Node)) return null
    const target = event.target as HTMLElement
    const widget = target.closest('img')?.closest<HTMLElement>('[data-image-offset]')
    const position = widget ? Number(widget.dataset.imageOffset) : view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (position === null) return null
    const selection = view.state.selection.main
    const tree = syntaxTree(view.state)
    for (const offset of [position, ...(!selection.empty && position >= selection.from && position <= selection.to ? [selection.from] : [])]) {
      let node = tree.resolveInner(offset, 1)
      while (node.parent && !['Image', 'HTMLTag', 'HTMLBlock'].includes(node.name)) node = node.parent
      const source = view.state.sliceDoc(node.from, node.to)
      if (node.name === 'Image') {
        const url = node.getChild('URL')
        if (url) return { from: node.from, to: node.to, source, url: view.state.sliceDoc(url.from, url.to).replace(/^<|>$/g, ''), alt: source.slice(2, source.lastIndexOf('](')), html: false }
      }
      if (/^<img\s[^<>]*>\s*$/i.test(source)) {
        const image = new DOMParser().parseFromString(source, 'text/html').querySelector('img')
        const url = image?.getAttribute('src')
        if (url) return { from: node.from, to: node.to, source, url, alt: image?.alt ?? '', html: true }
      }
    }
    return null
  },
  undo: () => view && undo(view),
  redo: () => view && redo(view),
  scrollTo: (options: ScrollToOptions) => view?.scrollDOM.scrollTo(options),
  centerCaret,
  wrapInlineCell,
  isInCodeFence: () => Boolean(view && currentCodeFence(view.state)),
  isTopLevelParagraph: () => view && !fallback.value ? isTopLevelParagraph(syntaxTree(view.state), view.state.selection.main.from, view.state.selection.main.to) : false,
})
</script>

<template>
  <div class="markdown-editor" :data-code-theme="themeMode ?? 'system'" :class="{ 'is-live': live && !fallback, 'is-line-focus': focusMode && !fallback }">
    <div v-if="!failed && !focusMode" class="editor-edge-navigation" role="group" aria-label="编辑位置跳转">
      <button type="button" title="回到顶部" aria-label="回到顶部" @click="jumpToDocumentEdge('start')"><AppIcon name="arrow-up" :size="15" /></button>
      <button type="button" title="到文末" aria-label="到文末" @click="jumpToDocumentEdge('end')"><AppIcon name="arrow-down" :size="15" /></button>
    </div>
    <p v-if="fallback" role="alert" class="editor-fallback-notice">{{ failed ? '编辑器加载失败，原文未改变。请复制原文或退出编辑后重试。' : '实时渲染加载失败，已切换到源码编辑；草稿内容未改变。' }}</p>
    <textarea v-if="failed" :value="modelValue" class="editor-fallback-source" readonly aria-label="编辑器加载失败时的原文" />
    <div class="editor-code-frame" @focusout="leaveEditor" @pointermove="hoverLine" @pointerleave="insertAt = undefined" @pointerdown="stopTyping(); revealControls()">
      <button v-if="insertAt" class="insert-handle" type="button" title="快捷插入（空行输入 /）" aria-label="快捷插入"
        :style="{ left: insertAt.left + 'px', top: insertAt.top + 'px' }" @mousedown.prevent @click="openInsert">
        <AppIcon name="plus" :size="15" />
      </button>
      <EditorSelectionBar ref="formatBar" @apply="(value, start, end) => replaceSource(value, start, end, true)" />
      <div ref="host" class="editor-code-host" :hidden="failed" @wheel.capture.passive="cancelOutlineJump"
        @pointerdown.capture="cancelOutlineJump" @keydown.capture="cancelOutlineJump" />
      <EditorDirectoryNavigator v-if="activeDirectoryTree && treeAnchorTop !== null"
        :key="activeDirectoryTree.startLine" :tree="activeDirectoryTree" :line="cursorLine"
        class="editor-directory-anchor" :style="{ '--tree-anchor-top': `${treeAnchorTop}px` }"
        @open="emit('refresh-directory-tree')" @jump="jumpToDirectoryLine" />
    </div>
  </div>
</template>

<style scoped>
.markdown-editor { position: relative; display: flex; flex-direction: column; container-type: inline-size; }
.editor-edge-navigation {
  position: absolute; right: 12px; bottom: 16px; z-index: 3; display: flex; flex-direction: column;
  padding: 2px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-raised);
  box-shadow: 0 2px 8px rgb(0 0 0 / 6%);
}
.editor-edge-navigation button {
  display: grid; place-items: center; width: 28px; height: 28px; padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--ink);
  font: 12px var(--ui-font);
  cursor: pointer;
}
.editor-edge-navigation button:hover { background: var(--accent-soft); }
.editor-edge-navigation button:focus-visible { outline: 2px solid var(--accent); }
.editor-code-frame { position: relative; flex: 1; min-height: 0; display: flex; }
.insert-handle {
  position: absolute; z-index: 4; display: grid; place-items: center; width: 26px; height: 26px;
  padding: 0; border: 1px solid var(--border); border-radius: 7px; cursor: pointer;
  background: var(--surface-raised); color: var(--ink);
}
.insert-handle:is(:hover, :focus-visible) { background: var(--accent-soft); color: var(--accent); }
.editor-edge-navigation:has(+ .editor-code-frame :is(.has-text-selection, .cm-tooltip-autocomplete)) { visibility: hidden; }
@container (max-width: 900px) {
  .editor-edge-navigation { right: 9px; padding: 1px; }
  .editor-edge-navigation button { width: 24px; height: 26px; }
  .editor-code-host :deep(.cm-scroller) { padding-inline-end: 36px; }
  .is-live .editor-code-host :deep(.cm-scroller) { padding-inline-end: max(0px, calc(36px - 5cqi)); }
}
.editor-code-host { flex: 1; min-width: 0; min-height: 0; }
.editor-code-host :deep(.cm-code-fold-control),
.editor-code-host :deep(.cm-code-fold-placeholder) {
  background: var(--accent-soft);
  color: var(--ink);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 0 4px;
  margin-inline-start: 8px;
  font: 12px var(--ui-font);
  cursor: pointer;
}
.editor-code-host :deep(.cm-code-fold-control:focus-visible),
.editor-code-host :deep(.cm-code-fold-placeholder:focus-visible) { outline: 2px solid var(--accent); }
.editor-directory-anchor { position: absolute; z-index: 3; inset-inline-end: 16px; inset-block-start: clamp(0px, var(--tree-anchor-top), calc(100% - 30px)); }
.editor-fallback-notice { flex: none; margin: 0; padding: 10px 16px; color: var(--ink); background: var(--accent-soft); font: 13px/1.5 var(--ui-font); }
.editor-fallback-source { flex: 1; min-height: 0; width: 100%; padding: 16px; resize: none; color: var(--ink); background: var(--surface); font: 14px/1.6 var(--mono); }
</style>
