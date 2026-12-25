<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Checkbox } from 'ant-design-vue'
import Input from './AppInput.vue'
import AppIcon from './AppIcon.vue'
import type MarkdownEditor from './MarkdownEditor.vue'
import { findEditorMatches, replaceEditorMatches, type EditorFindOptions } from '../editorFind'

const props = defineProps<{ source: string; editor?: InstanceType<typeof MarkdownEditor> | null }>()
const query = defineModel<string>('query', { required: true })
const replacement = defineModel<string>('replacement', { required: true })
const options = defineModel<Omit<EditorFindOptions, 'scope'>>('options', { required: true })
const emit = defineEmits<{ close: [] }>()
const input = ref<InstanceType<typeof Input>>()
const expanded = ref(false)
const settings = ref(false)
const scope = ref<{ start: number; end: number }>()
const index = ref(-1)
const feedback = ref('')
const replaced = ref(0)
const result = computed(() => findEditorMatches(props.source, query.value, { ...options.value, scope: scope.value }))
const count = computed(() => result.value.matches.length)
let pending: string | undefined

function open(replace: boolean) {
  expanded.value = replace
  input.value?.focus()
  input.value?.select()
}
function toggleScope() {
  feedback.value = ''
  if (scope.value) { scope.value = undefined; return }
  const editor = props.editor
  if (!editor || editor.selectionStart === editor.selectionEnd) { feedback.value = '请先选中要查找的范围'; return }
  scope.value = { start: editor.selectionStart, end: editor.selectionEnd }
}
function select(i: number) {
  const hit = result.value.matches[i]
  if (!hit) return
  index.value = i
  props.editor?.setSelectionRange(hit.start, hit.end, 'center')
}
function navigate(direction: number) {
  if (!count.value) return
  const current = index.value < 0 && direction < 0 ? 0 : index.value
  select((current + direction + count.value) % count.value)
}
async function replace(all: boolean) {
  const editor = props.editor
  const matches = result.value.matches
  const active = matches[Math.max(0, index.value)]
  if (!editor || !active) return
  const updated = replaceEditorMatches(props.source, all ? matches : [active], replacement.value, options.value.regex)
  if (updated.value === props.source) { feedback.value = '替换前后内容相同'; replaced.value = 0; return }
  if (scope.value) scope.value = { ...scope.value, end: scope.value.end + updated.delta }
  const caret = all ? matches[0].start : active.end + updated.delta
  pending = updated.value
  editor.replaceSource(updated.value, caret, caret, true)
  await nextTick()
  if (props.source !== updated.value || props.editor !== editor) return
  replaced.value = all ? matches.length : 1
  if (!all && count.value) select(Math.max(0, result.value.matches.findIndex(hit => hit.start >= caret)))
}
function undoReplace() {
  if (replaced.value && props.editor?.undo()) replaced.value = 0
}
function onKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('close') }
  if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement) || event.target.type === 'checkbox') return
  event.preventDefault()
  if (event.target.closest('.replace-row')) void replace(false)
  else navigate(event.shiftKey ? -1 : 1)
}
watch(() => props.source, value => {
  if (pending !== value) scope.value = undefined
  pending = undefined
  replaced.value = 0
})
watch([query, options, scope, () => props.source], () => {
  index.value = -1
  feedback.value = ''
}, { deep: true })
watch([result, index, () => props.editor], () => {
  props.editor?.highlightMatches(result.value.matches, index.value)
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => props.editor?.highlightMatches([], -1))
defineExpose({ open, navigate })
</script>

<template>
  <section class="editor-find-panel" aria-label="草稿查找替换" @keydown="onKey">
    <div class="editor-find-row">
      <button type="button" aria-label="展开或折叠替换" title="替换 (Ctrl+H)" :aria-expanded="expanded" @click="expanded = !expanded">
        <AppIcon :name="expanded ? 'chevron-down' : 'chevron-right'" />
      </button>
      <Input ref="input" v-model="query" aria-label="查找草稿内容" placeholder="查找当前草稿…" :aria-invalid="!!result.error" />
      <output>{{ !query || result.error ? '' : !count ? '无匹配' : index < 0 ? count + ' 处' : (index + 1) + ' / ' + count }}</output>
      <button type="button" :disabled="!count" aria-label="上一个匹配" title="上一个 (Shift+Enter)" @click="navigate(-1)"><AppIcon name="arrow-up" /></button>
      <button type="button" :disabled="!count" aria-label="下一个匹配" title="下一个 (Enter)" @click="navigate(1)"><AppIcon name="arrow-down" /></button>
      <button type="button" :aria-expanded="settings" :class="{ active: scope || options.regex || options.caseSensitive || options.wholeWord }" @click="settings = !settings">选项</button>
      <button type="button" aria-label="关闭草稿查找" title="关闭 (Esc)" @click="emit('close')"><AppIcon name="close" /></button>
    </div>
    <div v-if="expanded" class="editor-find-row replace-row">
      <Input v-model="replacement" aria-label="草稿替换内容" placeholder="替换为…（留空则删除匹配）" />
      <button type="button" :disabled="!count" @click="replace(false)">替换一处</button>
      <button type="button" :disabled="!count" @click="replace(true)">全部替换</button>
    </div>
    <div v-if="settings" class="editor-find-options">
      <Checkbox v-model:checked="options.caseSensitive">区分大小写</Checkbox>
      <Checkbox v-model:checked="options.wholeWord">整词</Checkbox>
      <Checkbox v-model:checked="options.regex">正则</Checkbox>
      <button type="button" :aria-pressed="!!scope" @click="toggleScope">{{ scope ? '取消选区范围' : '仅在选区查找' }}</button>
    </div>
    <p v-if="result.error" role="alert" class="search-error">{{ result.error }}</p>
    <div role="status">
      {{ feedback }}
      <template v-if="replaced">已替换 {{ replaced }} 处 <button type="button" class="active" @click="undoReplace">撤销替换</button></template>
    </div>
  </section>
</template>

<style scoped>
.editor-find-panel { container-type: inline-size; }
.editor-find-panel .editor-find-row { gap: 4px; }
@container (max-width: 410px) {
  .editor-find-panel .editor-find-row :deep(.moyue-input-field) { flex-basis: calc(100% - 42px); min-width: 0; }
  output { margin-right: auto; }
}
.editor-find-row :deep(.moyue-input-field) { flex: 1 1 160px; min-width: 110px; }
output { color: var(--muted); font-variant-numeric: tabular-nums; padding-inline: 5px; }
button {
  display: inline-flex; align-items: center; justify-content: center; min-width: 30px; height: 30px;
  border: 0; border-radius: 6px; background: transparent; color: var(--ink); font: inherit; cursor: pointer;
}
button:enabled:hover, .active, button[aria-pressed=true] { background: var(--accent-soft); color: var(--accent); }
button:disabled { opacity: .42; cursor: default; }
</style>
