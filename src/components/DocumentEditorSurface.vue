<script setup lang="ts">
import { computed, defineAsyncComponent, h, nextTick, ref, watch } from 'vue'
import { regionAtOffset } from '../editorPosition'
import { readingMinutes, sourceCharacters } from '../documentStats'
import AppIcon from './AppIcon.vue'
import type MarkdownEditorComponent from './MarkdownEditor.vue'
import ContentSkeleton from './ContentSkeleton.vue'
import Outline from './Outline.vue'
import MarkdownContent from './MarkdownContent.vue'
import ResizeHandle from './ResizeHandle.vue'
import TreeDiagram from './TreeDiagram.vue'
import { useEditorPreviewWindow } from '../useEditorPreviewWindow'
import type { HeadingItem, ReaderDocument, ThemeManifest } from '../types'

const MarkdownEditor = defineAsyncComponent({
  loader: () => import('./MarkdownEditor.vue'),
  loadingComponent: () => h(ContentSkeleton, { class: 'editor-loading-skeleton', label: '正在加载 Markdown 编辑器', layout: 'text', rows: 8 }),
})

const props = defineProps<{
  positionKey?: string
  mode: 'write' | 'split' | 'rich' | 'preview'
  document: ReaderDocument | null
  previewSource: string
  previewFailed?: boolean
  cursor: { offset: number; line: number; column: number }
  outlineOpen: boolean
  outlineId?: string
  status?: string
  saving?: boolean
  warning?: boolean
  dirty?: boolean
  spellcheck: boolean
  typewriter: boolean
  focusMode: boolean
  stabilizeFocus?: boolean
  themeMode?: ThemeManifest['mode']
  courseOutline?: boolean
  readOnly?: boolean
  resolveUrl: (url: string) => string
}>()
const source = defineModel<string>({ required: true })
const emit = defineEmits<{
  'insert-dialog': [kind: 'table' | 'image']
  'show-source': []
  jump: [heading: HeadingItem]
  keydown: [event: KeyboardEvent]
  paste: [event: ClipboardEvent]
  'line-clipboard': [event: ClipboardEvent, cut: boolean]
  caret: [position: { offset: number; line: number; column: number }]
  history: [state: { undo: boolean; redo: boolean }]
  message: [text: string]
  link: [url: string]
  'code-language': [language: string]
  'refresh-directory-tree': []
  'open-image': [image: HTMLImageElement, documentId: string]
}>()

const input = ref<InstanceType<typeof MarkdownEditorComponent>>()
const selection = ref({ start: 0, end: 0 })
function trackCaret(position: { offset: number; line: number; column: number }) {
  selection.value = { start: input.value?.selectionStart ?? position.offset, end: input.value?.selectionEnd ?? position.offset }
  emit('caret', position)
}
const total = computed(() => sourceCharacters(props.previewSource))
const selected = computed(() => sourceCharacters(source.value.slice(selection.value.start, selection.value.end)))
const lineInput = ref<HTMLInputElement>()
const jumping = ref(false)
const destination = ref(1)
async function startJump() {
  destination.value = props.cursor.line
  jumping.value = true
  await nextTick()
  lineInput.value?.select()
}
function finishJump(cancel = false) {
  if (!cancel && !input.value?.goToLine(destination.value)) {
    lineInput.value?.reportValidity()
    return
  }
  jumping.value = false
  input.value?.focus()
}
const preview = ref<HTMLElement>()
const previewRegions = computed(() => props.document?.regions ?? [])
const { virtual, range, syncScroll, scrollToRegion } = useEditorPreviewWindow(preview, previewRegions)
function previewOffset() {
  const element = preview.value
  if (!element) return
  const top = element.getBoundingClientRect().top
  const block = Array.from(element.querySelectorAll<HTMLElement>('[data-editor-region-id]'))
    .find(item => item.getBoundingClientRect().bottom > top + 4)
  return block && previewRegions.value.find(item => item.id === block.dataset.editorRegionId)?.sourceStart
}
function writingOffset() {
  return (props.mode === 'preview' ? previewOffset() : undefined) ?? writingOffsetFromInput()
}
let previewTarget: number | undefined
let initialPreviewTop: number | undefined
watch(() => props.mode, (mode, previous) => {
  if (mode === 'preview' || (mode === 'split' && previous !== 'preview')) {
    previewTarget = writingOffsetFromInput()
    initialPreviewTop = undefined
  } else {
    previewTarget = undefined
  }
  if (previous === 'preview' && preview.value && initialPreviewTop !== undefined &&
      Math.abs(preview.value.scrollTop - initialPreviewTop) > 4) {
    const offset = previewOffset()
    if (offset !== undefined) void nextTick(() => input.value?.setSelectionRange(offset, offset, 'start'))
  }
})
function writingOffsetFromInput() {
  return input.value?.writingOffset?.() ?? props.cursor.offset
}
watch([preview, previewRegions, () => props.mode], async () => {
  if (!preview.value || previewTarget === undefined || props.document?.source !== source.value) return
  const target = regionAtOffset(previewRegions.value, previewTarget)
  if (!target) return
  previewTarget = undefined
  await scrollToRegion(target.id)
  initialPreviewTop = preview.value?.scrollTop
}, { flush: 'post' })
const splitRatio = defineModel<number>('splitRatio', { default: 58 })
const resizing = ref(false)

function followPreviewFragment(event: MouseEvent) {
  if (!virtual.value || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
    || !(event.target instanceof Element)) return
  const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]:not([target="_blank"])')
  const fragment = link?.getAttribute('href')?.slice(1)
  if (!fragment) return
  const region = previewRegions.value.find(item => item.html.includes(` id="${fragment}"`))
  if (!region) return
  event.preventDefault()
  void scrollToRegion(region.id, fragment)
}

function editorResizeTrack(handle: HTMLElement) {
  const bounds = handle.parentElement?.getBoundingClientRect()
  return { width: bounds?.width ?? 0, origin: bounds?.left }
}

defineExpose({ get input() { return input.value }, scrollToPreviewRegion: scrollToRegion, writingOffset })
</script>

<template>
  <div class="editor-surface document-editor-surface" :class="{ 'editor-typewriter-mode': typewriter, 'is-course-outline': courseOutline, 'is-writing-focused': focusMode }">
    <slot name="before-workspace" />
    <div class="editor-draft-layout">
      <Outline v-if="document?.headings.length" v-show="outlineOpen && !focusMode" :key="document.id" :id="outlineId" class="editor-draft-outline" :class="{ 'is-hidden': !outlineOpen }" editor label="编辑中的文档大纲" :headings="document.headings" :document-id="document.id" :cursor="cursor.offset" :open="outlineOpen"
        @jump="emit('jump', $event)" />
      <div class="editor-workspace" :class="[`editor-mode-${mode}`, { 'is-resizing-split': resizing }]"
        :style="mode === 'split' ? { '--editor-split-ratio': `${splitRatio}%` } : undefined">
        <section v-show="mode !== 'preview'" class="editor-main-pane" :inert="readOnly"
          :class="mode === 'rich' ? 'editor-rich-pane' : 'editor-source-pane'">
          <MarkdownEditor ref="input" v-model="source" :directory-tree-source="previewSource" :live="mode === 'rich'"
            :position-key="positionKey" @insert-dialog="emit('insert-dialog', $event)"
            :spellcheck="spellcheck" :typewriter="typewriter" :focus-mode="focusMode" :theme-mode="themeMode"
            :autofocusing="!stabilizeFocus" :resolve-url="resolveUrl"
            @keydown="emit('keydown', $event)" @paste="emit('paste', $event)" @copy="emit('line-clipboard', $event, false)"
            @cut="emit('line-clipboard', $event, true)" @caret="trackCaret" @history="emit('history', $event)"
            @message="emit('message', $event)" @link="emit('link', $event)" @code-language="emit('code-language', $event)"
            @refresh-directory-tree="emit('refresh-directory-tree')" />
          <slot name="input-extras" />
        </section>
        <ResizeHandle v-if="mode === 'split'" class="editor-split-divider" :value="splitRatio" :min="36" :max="70"
          :track="editorResizeTrack" aria-label="调整源码与预览宽度" @resize="splitRatio = $event" @dragging="resizing = $event">
          <span />
        </ResizeHandle>
        <section v-if="mode === 'split' || mode === 'preview'" class="editor-preview-pane" aria-label="实时阅读预览">
          <div class="editor-pane-heading">
            <span class="editor-pane-title"><i class="editor-pane-dot editor-pane-dot-preview" />阅读预览</span>
            <span class="editor-pane-heading-actions">
              <small>{{ mode === 'preview' ? '仅阅读预览' : document?.headings.length ? `${document.headings.length} 个章节` : '无标题结构' }}</small>
              <button v-if="mode === 'preview'" type="button" @click="emit('show-source')">显示源码</button>
            </span>
          </div>
          <div ref="preview" class="editor-preview-scroll" @scroll.passive="syncScroll" @click="followPreviewFragment">
            <article class="editor-preview" :class="{ 'is-virtual': virtual }">
              <p v-if="previewFailed" class="editor-preview-error">预览暂时无法解析，请检查 Markdown 语法。</p>
              <p v-else-if="!document" class="editor-preview-empty">输入 Markdown 后即可查看预览。</p>
              <div v-if="range.before" :style="{ height: `${range.before}px` }" aria-hidden="true" />
              <template v-for="region in range.regions" :key="region.id">
                <div v-if="region.asciiTree" :data-editor-region-id="region.id">
                  <TreeDiagram :node="region.asciiTree" root directory :copy-text="region.textContent" />
                </div>
                <MarkdownContent v-else :data-reading-type="region.type" :data-editor-region-id="region.id" :html="region.html"
                  :code-region="region.type === 'code' ? region : undefined" :theme-mode="themeMode" preview-images
                  @open-image="emit('open-image', $event, region.documentId)" />
              </template>
              <div v-if="range.after" :style="{ height: `${range.after}px` }" aria-hidden="true" />
            </article>
          </div>
        </section>
      </div>
    </div>
    <div v-if="focusMode && status !== undefined" class="focus-word-count">
      <template v-if="selected && mode !== 'preview'">已选 {{ selected.toLocaleString() }} 字 / </template>{{ total.toLocaleString() }} 字
    </div>
    <div v-else-if="status !== undefined" class="editor-statusbar">
      <span>{{ mode === 'write' ? '源码写作' : mode === 'rich' ? '所见即所得' : mode === 'preview' ? '阅读预览' : '边写边读' }}</span>
      <span class="save-feedback editor-save-state" role="status" aria-atomic="true" :class="{ saved: !warning && !saving && !dirty, warning }">
        <i v-if="dirty && !saving && !warning" aria-hidden="true" />
        <AppIcon v-else aria-hidden="true" :class="{ spinning: saving }" :name="saving ? 'sync' : warning ? 'info' : 'check'" :size="14" />
        {{ status }}
      </span>
      <span class="editor-status-spacer" />
      <div class="word-count" title="按 Markdown 源码统计，不含空白字符，每分钟约 400 字">
        <template v-if="selected && mode !== 'preview'"><strong>已选 {{ selected.toLocaleString() }} 字</strong> / </template>{{ total.toLocaleString() }} 字
        <span v-if="total && (!selected || mode === 'preview')" class="reading-estimate"> · 约 {{ readingMinutes(total) }} 分钟</span>
      </div>
      <template v-if="mode !== 'preview' && !readOnly">
        <input v-if="jumping" ref="lineInput" v-model.number="destination" type="number" required min="1" :max="input?.lineCount"
          aria-label="跳转到行" @keydown.enter.prevent.stop="finishJump()" @keydown.esc.stop.prevent="finishJump(true)" @blur="jumping = false" />
        <button v-else type="button" title="跳转到行" @click="startJump">行 {{ cursor.line }} · 列 {{ cursor.column }}</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.focus-word-count {
  align-self: flex-end; padding: 3px 16px; color: color-mix(in srgb, var(--ink) 72%, var(--muted));
  font: 12px/1.5 var(--ui-font); font-variant-numeric: tabular-nums;
}
.editor-statusbar {
  container-type: inline-size; flex-wrap: wrap; font-variant-numeric: tabular-nums;
  box-sizing: border-box; min-height: 36px; padding: 3px clamp(8px, 2%, 20px); gap: 2px 12px;
  border-top: 1px solid color-mix(in srgb, var(--border) 65%, transparent);
}
.word-count { white-space: nowrap; }
.word-count strong { color: var(--ink); font-weight: 600; }
.editor-statusbar .save-feedback { color: inherit; margin: 0; }
.editor-statusbar .save-feedback.warning { white-space: normal; overflow-wrap: anywhere; }
@container (max-width: 540px) {
  .editor-statusbar .reading-estimate, .editor-statusbar > span:first-child { display: none; }
}
@container (max-width: 380px) {
  .editor-statusbar:has(.warning) .word-count { display: none; }
  .editor-statusbar .word-count { font-size: 12px; }
}
.save-feedback { display: inline-flex; align-items: center; gap: 5px; }
.save-feedback i { width: 6px; height: 6px; background: var(--accent); border-radius: 50%; }
.editor-statusbar .save-feedback.warning { color: var(--ink); font-weight: 600; }
.editor-statusbar button, .editor-statusbar input {
  border: none; padding: 4px 7px; border-radius: 5px; background: transparent; color: inherit; font: inherit;
}
.editor-statusbar button { cursor: pointer; min-height: 28px; white-space: nowrap; }
.editor-statusbar input { width: 88px; }
.editor-statusbar button:hover, .editor-statusbar input { background: var(--accent-soft); }
.editor-statusbar :focus-visible { outline: 2px solid var(--accent); }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: saving-spin 1s linear infinite; }
  .saved { animation: saved-feedback 2.2s ease-out; }
  @keyframes saving-spin { to { transform: rotate(360deg); } }
  @keyframes saved-feedback { 0%, 85% { color: var(--accent); } }
}
.editor-preview.is-virtual > [data-editor-region-id] { display: flow-root; }
</style>
