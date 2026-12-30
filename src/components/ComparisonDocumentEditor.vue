<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type MarkdownEditor from './MarkdownEditor.vue'
import DocumentEditorSurface from './DocumentEditorSurface.vue'
import EditorFindPanel from './EditorFindPanel.vue'

import { useMarkdownPreview } from '../useMarkdownPreview'
import type { HeadingItem, ReaderDocument, ThemeManifest } from '../types'

const props = defineProps<{
  path: string
  readerDocument?: ReaderDocument
  spellcheck: boolean
  typewriter: boolean
  focusMode: boolean
  themeMode?: ThemeManifest['mode']
  autofocusing: boolean
  status?: string
  saving?: boolean
  warning?: boolean
  dirty?: boolean
  readOnly?: boolean
  initialMode: 'write' | 'split' | 'rich' | 'preview'
  outlineOpen: boolean
  resolveUrl: (url: string) => string
}>()
const source = defineModel<string>({ required: true })
type EditorInput = InstanceType<typeof MarkdownEditor>
type EditingMode = 'write' | 'split' | 'rich' | 'preview'
const emit = defineEmits<{
  save: []
  keydown: [event: KeyboardEvent, editor: EditorInput, mode: EditingMode, toggleMode: () => void]
  paste: [event: ClipboardEvent, editor: EditorInput]
  'line-clipboard': [event: ClipboardEvent, cut: boolean, editor: EditorInput]
  'editor-context': [event: MouseEvent, editor: EditorInput]
  message: [text: string]
  link: [url: string]
  'code-language': [language: string]
  'insert-dialog': [kind: 'table' | 'image', input: EditorInput]
  'open-image': [image: HTMLImageElement]
  'toggle-outline': [open: boolean]
}>()
const surface = ref<InstanceType<typeof DocumentEditorSurface>>()
const editor = computed(() => surface.value?.input)
const mode = ref<EditingMode>(props.initialMode === 'preview' ? 'rich' : props.initialMode)
const previewSource = ref(source.value)
const cursor = ref({ offset: 0, line: 1, column: 1 })
const history = ref({ undo: false, redo: false })
const findOpen = ref(false)
const findInput = ref<InstanceType<typeof EditorFindPanel>>()
const query = ref('')
const replacement = ref('')
const options = ref({ caseSensitive: false, regex: false, wholeWord: false })
const previewResult = useMarkdownPreview(() => ({
  path: props.path, source: previewSource.value, cached: props.readerDocument,
  renderHtml: mode.value === 'split' || mode.value === 'preview',
  resolveUrl: props.resolveUrl,
}))
const preview = computed(() => previewResult.value.document)

watch(source, (value, _, onCleanup) => {
  const timer = window.setTimeout(() => { previewSource.value = value }, 160)
  onCleanup(() => window.clearTimeout(timer))
})
function changeMode(next: typeof mode.value) {
  if (next === 'preview') findOpen.value = false
  previewSource.value = source.value
  mode.value = next
  if (next !== 'preview') void nextTick(() => editor.value?.focus())
}

function toggleMode() { changeMode(mode.value === 'rich' ? 'write' : 'rich') }

function showFind(expanded = false) {
  if (mode.value === 'preview') changeMode('rich')
  if (!findOpen.value && editor.value) {
    const selected = editor.value.selectionForFind()
    if (selected && !selected.includes('\n')) query.value = selected
  }
  findOpen.value = true
  void nextTick(() => { findInput.value?.open(expanded) })
}

function closeFind() {
  findOpen.value = false
  editor.value?.focus()
}

function jump(heading: HeadingItem) {
  previewSource.value = source.value
  const latest = preview.value
  const target = latest?.headings.find(item => item.id === heading.id) ?? latest?.headings.find(item => item.text === heading.text && item.depth === heading.depth)
  if (!target) return
  if (mode.value !== 'preview') editor.value?.jumpToHeading(target.sourceLineStart)
  void surface.value?.scrollToPreviewRegion(target.regionId)
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  const key = event.key.toLowerCase()
  const mod = event.ctrlKey || event.metaKey
  if (!(mod && !event.shiftKey && ['s', 'f', 'h'].includes(key)) && !(mod && event.shiftKey && event.code === 'Digit1')
    && !(findOpen.value && ['escape', 'f3'].includes(key))) return
  event.stopPropagation()
  if (mod && key === 's') { event.preventDefault(); emit('save'); return }
  if (mod && event.shiftKey && event.code === 'Digit1') {
    event.preventDefault()
    emit('toggle-outline', !props.outlineOpen)
    return
  }
  if (findOpen.value && key === 'escape') {
    event.preventDefault()
    closeFind()
  }
  if (findOpen.value && key === 'f3') { event.preventDefault(); findInput.value?.navigate(event.shiftKey ? -1 : 1) }
  if (mod && !event.shiftKey && (key === 'f' || key === 'h')) {
    event.preventDefault()
    showFind(key === 'h')
  }
}

function toggleOutline() { emit('toggle-outline', !props.outlineOpen) }

defineExpose({
  get input() { return editor.value },
  mode, history, outlineOpen: computed(() => props.outlineOpen),
  hasOutline: computed(() => !!preview.value?.headings.length),
  changeMode, showFind, toggleOutline,
})
</script>

<template>
  <DocumentEditorSurface ref="surface" @keydown.capture="onKeydown" v-model="source" :mode="mode" :document="preview" :preview-source="previewSource"
    :position-key="path" @insert-dialog="editor && emit('insert-dialog', $event, editor)"
    :cursor="cursor" :outline-open="outlineOpen" :status="status" :saving="saving" :warning="warning" :dirty="dirty" :read-only="readOnly"
    :spellcheck="spellcheck" :typewriter="typewriter" :focus-mode="focusMode" :theme-mode="themeMode"
    :stabilize-focus="!autofocusing" :resolve-url="resolveUrl"
    @show-source="changeMode('split')" @jump="jump"
    @keydown="editor && emit('keydown', $event, editor, mode, toggleMode)" @contextmenu="editor && emit('editor-context', $event, editor)"
    @paste="editor && emit('paste', $event, editor)" @line-clipboard="(event, cut) => editor && emit('line-clipboard', event, cut, editor)"
    @caret="cursor = $event" @history="history = $event" @refresh-directory-tree="previewSource = source"
    @message="emit('message', $event)" @link="emit('link', $event)" @open-image="emit('open-image', $event)"
    @code-language="emit('code-language', $event)">
    <template #before-workspace>
      <slot name="before-workspace" />
      <EditorFindPanel v-if="findOpen" ref="findInput" v-model:query="query" v-model:replacement="replacement" v-model:options="options"
        :source="source" :editor="editor" @close="closeFind" />
    </template>
  </DocumentEditorSurface>
</template>
