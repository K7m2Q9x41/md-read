<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { EditorMenusBindings } from '../App.vue'
import AppIcon from './AppIcon.vue'
import EditorMenuBar from './EditorMenuBar.vue'
import { repairWechatLinks } from '../pasteText'
import { toggleHeadingLines } from '../editorInput'

type EditorMenuItem = { label?: string; shortcut?: string; disabled?: boolean; separator?: boolean; checkable?: boolean; checked?: boolean; action?: () => void; children?: EditorMenuItem[] }
type EditorMenuGroup = { label: string; items: EditorMenuItem[] }

export default defineComponent({
  components: { AppIcon, EditorMenuBar },
  props: {
    bindings: { type: Object as PropType<EditorMenusBindings>, required: true },
  },
  setup(props) {
    const {
      menuEditorMode, comparisonMenuActive, comparisonDraft, comparisonSurface, comparisonDirty,
      editorDirty, editorSaving, saveComparisonEditor, saveEditor, saveComparisonCopy,
      saveEditorCopy, exporting, exportDocument, exportPdfDocument, closeMenuEditor,
      editorUndoAvailable, editorMenuInputAction, editorRedoAvailable, notify, runEditorClipboard,
      editorMenuDocumentAction, copyEditorImage, pasteIntoEditor, copyEditorAs, openEditorFind,
      selectEditorAll, selectEditorParagraph, selectEditorLine, selectEditorWord, moveEditorLine,
      deleteEditorSelection, deleteEditorLine, deleteEditorParagraph, deleteEditorToLineBoundary,
      wrapEditorSelection, insertEditorMathBlock, copyEditorMathMl, transformEditorSelection,
      insertEditorTextAt, trimEditorCurrentLine, normalizeEditorBlankLines, checkEditorTable,
      advancedSettings, editorEmojiPickerOpen, updateEditor, setEditorParagraph,
      changeEditorHeadingLevel, insertEditorTable, openDraftTableEditor, insertEditorCodeBlock,
      chooseEditorCodeLanguage, indentEditorSelection, insertEditorAlert, toggleEditorLines,
      setEditorTaskState, insertEditorParagraph, insertEditorLinkReference, insertEditorFootnote,
      insertEditorDivider, insertEditorFrontMatter, insertEditorLink, importEditorMedia,
      uploadEditorImage, imageManagerOpen, organizeEditorMedia, lastMediaAction,
      undoLastMediaAction, store, outlinePanelCollapsed, toggleEditorSidebar, menuOutlineOpen,
      toggleMenuOutline, leftPanelTab, fileBrowserMode, openEditorFilePanel, openSearch,
      setMenuEditorMode, editorFocusMode, toggleTypewriterMode, editorStatusbarVisible, quietWriting,
      editorToolbarVisible, openWordCount, requestFullscreen, editorAlwaysOnTop, isTauriRuntime,
      toggleEditorAlwaysOnTop, toggleEditorDevtools, resetEditorZoom, changeReaderZoom,
      switchDocument,
    } = props.bindings
    const editorMenuGroups = computed<EditorMenuGroup[]>(() => {
      const disabled = menuEditorMode.value === 'preview'
      const comparison = comparisonMenuActive.value
      const draft = comparisonDraft.value
      const history = comparisonSurface.value?.history
      const separator: EditorMenuItem = { separator: true }
      return [
        { label: '文件', items: [
          { label: '保存', shortcut: 'Ctrl+S', disabled: comparison ? !comparisonDirty.value || !!draft?.saving : !editorDirty.value || editorSaving.value, action: () => void (comparison ? saveComparisonEditor() : saveEditor()) },
          { label: '另存草稿副本', action: () => void (comparison ? saveComparisonCopy() : saveEditorCopy()) },
          { label: '导出 Markdown', disabled: exporting.value, action: () => void exportDocument('markdown', comparison ? draft?.document.id : undefined) },
          { label: '导出 HTML', disabled: exporting.value, action: () => void exportDocument('html', comparison ? draft?.document.id : undefined) },
          { label: '导出 DOCX', disabled: exporting.value, action: () => void exportDocument('docx', comparison ? draft?.document.id : undefined) },
          { label: '导出 EPUB', disabled: exporting.value, action: () => void exportDocument('epub', comparison ? draft?.document.id : undefined) },
          { label: '导出 LaTeX', disabled: exporting.value, action: () => void exportDocument('latex', comparison ? draft?.document.id : undefined) },
          { label: '导出 PNG', disabled: exporting.value, action: () => void exportDocument('image', comparison ? draft?.document.id : undefined) },
          { label: '导出 PDF', disabled: exporting.value, action: () => void exportPdfDocument(false, comparison ? draft?.document.id : undefined) },
          { label: '返回阅读', action: closeMenuEditor },
        ] },
        { label: '编辑', items: [
          { label: '撤销', shortcut: 'Ctrl+Z', disabled: comparison ? !history?.undo : !editorUndoAvailable.value, action: editorMenuInputAction(({ input }) => { input.undo(); input.focus() }) },
          { label: '重做', shortcut: 'Ctrl+Y', disabled: comparison ? !history?.redo : !editorRedoAvailable.value, action: editorMenuInputAction(({ input }) => { input.redo(); input.focus() }) },
          separator,
          { label: '修复微信断链', disabled, action: editorMenuInputAction(target => {
            const { source, count, mapPosition } = repairWechatLinks(target.source)
            if (!count) { notify('未发现因换行断开的微信链接'); return }
            target.apply(source, mapPosition(target.input.selectionStart), mapPosition(target.input.selectionEnd), true)
            notify(`已修复 ${count} 条微信链接`)
          }) },
          separator,
          { label: '剪切', shortcut: 'Ctrl+X', disabled, action: editorMenuInputAction(target => runEditorClipboard('cut', target)) },
          { label: '复制', shortcut: 'Ctrl+C', disabled, action: editorMenuInputAction(target => runEditorClipboard('copy', target)) },
          { label: '复制图片', disabled, action: editorMenuDocumentAction(() => copyEditorImage()) },
          { label: '粘贴', shortcut: 'Ctrl+V', disabled, action: editorMenuInputAction((_, input) => pasteIntoEditor(false, input)) },
          separator,
          { label: '复制为…', children: [
            { label: '纯文本', disabled, action: editorMenuInputAction(target => copyEditorAs('plain', target)) },
            { label: 'Markdown', shortcut: 'Ctrl+Shift+C', disabled, action: editorMenuInputAction(target => copyEditorAs('markdown', target)) },
            { label: 'HTML', disabled, action: editorMenuInputAction(target => copyEditorAs('html', target)) },
            { label: '简化格式', disabled, action: editorMenuInputAction(target => copyEditorAs('plain', target)) },
          ] },
          { label: '粘贴为…', children: [
            { label: '纯文本', shortcut: 'Ctrl+Shift+V', disabled, action: editorMenuInputAction((_, input) => pasteIntoEditor(true, input)) },
          ] },
          separator,
          { label: '查找与替换', shortcut: 'Ctrl+F / H', action: () => comparison ? comparisonSurface.value?.showFind() : openEditorFind() },
          { label: '选择', children: [
            { label: '全选', shortcut: 'Ctrl+A', disabled, action: editorMenuInputAction(selectEditorAll) },
            { label: '当前段落', disabled, action: editorMenuInputAction(selectEditorParagraph) },
            { label: '当前行', disabled, action: editorMenuInputAction(selectEditorLine) },
            { label: '当前单词', disabled, action: editorMenuInputAction(selectEditorWord) },
          ] },
          { label: '移动当前段落', children: [
            { label: '上移', shortcut: 'Alt+↑', disabled, action: editorMenuInputAction(target => moveEditorLine(-1, target)) },
            { label: '下移', shortcut: 'Alt+↓', disabled, action: editorMenuInputAction(target => moveEditorLine(1, target)) },
          ] },
          { label: '删除范围', children: [
            { label: '选中内容', disabled, action: editorMenuInputAction(deleteEditorSelection) },
            { label: '当前行', disabled, action: editorMenuInputAction(deleteEditorLine) },
            { label: '当前段落', disabled, action: editorMenuInputAction(deleteEditorParagraph) },
            { label: '到行首', disabled, action: editorMenuInputAction(target => deleteEditorToLineBoundary(false, target)) },
            { label: '到行尾', disabled, action: editorMenuInputAction(target => deleteEditorToLineBoundary(true, target)) },
          ] },
          { label: '数学工具', children: [
            { label: '插入行内公式', disabled, action: editorMenuInputAction(target => wrapEditorSelection('$', '$', '公式', target)) },
            { label: '插入块级公式', shortcut: 'Ctrl+Shift+M', disabled, action: editorMenuInputAction(insertEditorMathBlock) },
            { label: '复制选中公式为 MathML', disabled, action: editorMenuInputAction(copyEditorMathMl) },
          ] },
          { label: '智能标点', children: [
            { label: '转换为中文引号', disabled, action: editorMenuInputAction(target => transformEditorSelection(text => text.replace(/"([^"]+)"/g, '“$1”').replace(/'([^']+)'/g, '‘$1’'), target)) },
            { label: '转换为直引号', disabled, action: editorMenuInputAction(target => transformEditorSelection(text => text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'"), target)) },
            { label: '转换省略号与破折号', disabled, action: editorMenuInputAction(target => transformEditorSelection(text => text.replace(/\.\.\./g, '…').replace(/--/g, '—'), target)) },
          ] },
          { label: '换行符', children: [
            { label: '插入硬换行', disabled, action: editorMenuInputAction(({ input }, comparisonInput) => insertEditorTextAt('  \n', input.selectionStart, input.selectionEnd, false, comparisonInput)) },
            { label: '插入段落换行', disabled, action: editorMenuInputAction(({ input }, comparisonInput) => insertEditorTextAt('\n\n', input.selectionStart, input.selectionEnd, false, comparisonInput)) },
          ] },
          { label: '空格与换行', children: [
            { label: '清理当前行空格', disabled, action: editorMenuInputAction(trimEditorCurrentLine) },
            { label: '压缩选区多余空行', disabled, action: editorMenuInputAction(normalizeEditorBlankLines) },
          ] },
          { label: '检查当前表格', disabled, action: editorMenuInputAction(checkEditorTable) },
          { label: advancedSettings.value.spellcheck ? '关闭拼写检查' : '开启拼写检查', checkable: true, checked: advancedSettings.value.spellcheck, action: () => { advancedSettings.value.spellcheck = !advancedSettings.value.spellcheck } },
          { label: '表情与符号…', disabled, action: editorMenuDocumentAction(() => { editorEmojiPickerOpen.value = !editorEmojiPickerOpen.value }) },
        ] },
        { label: '段落', items: [
          ...[1, 2, 3, 4, 5, 6].map(level => ({ label: `${level} 级标题`, shortcut: `Ctrl+${level}`, disabled, action: editorMenuInputAction(target => updateEditor((value, start, end) => toggleHeadingLines(value, start, end, level), target)) })),
          { label: '普通段落', shortcut: 'Ctrl+0', disabled, action: editorMenuInputAction(setEditorParagraph) },
          { label: '提升标题级别', shortcut: 'Ctrl+=', disabled, action: editorMenuInputAction(target => changeEditorHeadingLevel(-1, target)) },
          { label: '降低标题级别', shortcut: 'Ctrl+-', disabled, action: editorMenuInputAction(target => changeEditorHeadingLevel(1, target)) },
          separator,
          { label: '表格', children: [
            { label: '插入表格', disabled, action: editorMenuInputAction((_, input) => insertEditorTable(input)) },
            { label: '编辑当前表格', disabled, action: editorMenuDocumentAction(openDraftTableEditor) },
          ] },
          { label: '公式', children: [
            { label: '插入行内公式', disabled, action: editorMenuInputAction(target => wrapEditorSelection('$', '$', '公式', target)) },
            { label: '插入块级公式', shortcut: 'Ctrl+Shift+M', disabled, action: editorMenuInputAction(insertEditorMathBlock) },
          ] },
          { label: '代码工具', children: [
            { label: '代码块', shortcut: 'Ctrl+Shift+K', disabled, action: editorMenuInputAction(insertEditorCodeBlock) },
            { label: '设置代码块语言…', disabled, action: () => void chooseEditorCodeLanguage() },
            { label: '行内代码', disabled, action: editorMenuInputAction(target => wrapEditorSelection('`', '`', '代码', target)) },
            { label: '增加缩进', disabled, action: editorMenuInputAction(target => indentEditorSelection(false, target)) },
            { label: '减少缩进', disabled, action: editorMenuInputAction(target => indentEditorSelection(true, target)) },
          ] },
          { label: '提示框', children: (['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'] as const).map(kind => ({ label: `插入 ${kind}`, disabled, action: editorMenuInputAction(target => insertEditorAlert(kind, target)) })) },
          { label: '引用', disabled, action: editorMenuInputAction(target => toggleEditorLines('quote', target)) },
          { label: '列表', children: [
            { label: '无序列表', shortcut: 'Ctrl+Shift+]', disabled, action: editorMenuInputAction(target => toggleEditorLines('unordered', target)) },
            { label: '有序列表', shortcut: 'Ctrl+Shift+[', disabled, action: editorMenuInputAction(target => toggleEditorLines('ordered', target)) },
            { label: '任务列表', shortcut: 'Ctrl+Shift+X', disabled, action: editorMenuInputAction(target => toggleEditorLines('task', target)) },
            { label: '标记任务为未完成', disabled, action: editorMenuInputAction(target => setEditorTaskState(false, target)) },
            { label: '标记任务为已完成', disabled, action: editorMenuInputAction(target => setEditorTaskState(true, target)) },
            { label: '增加缩进', disabled, action: editorMenuInputAction(target => indentEditorSelection(false, target)) },
            { label: '减少缩进', disabled, action: editorMenuInputAction(target => indentEditorSelection(true, target)) },
          ] },
          { label: '插入段落', children: [
            { label: '在上方插入段落', disabled, action: editorMenuInputAction(target => insertEditorParagraph(-1, target)) },
            { label: '在下方插入段落', disabled, action: editorMenuInputAction(target => insertEditorParagraph(1, target)) },
          ] },
          { label: '引用', children: [
            { label: '插入链接引用', disabled, action: editorMenuInputAction(insertEditorLinkReference) },
            { label: '插入脚注', disabled, action: editorMenuInputAction(insertEditorFootnote) },
          ] },
          { label: '分隔线', disabled, action: editorMenuInputAction(insertEditorDivider) },
          { label: '目录', disabled, action: editorMenuInputAction(({ input }, comparisonInput) => insertEditorTextAt('[toc]', input.selectionStart, input.selectionEnd, true, comparisonInput)) },
          { label: 'YAML Front Matter', disabled, action: editorMenuInputAction(insertEditorFrontMatter) },
        ] },
        { label: '格式', items: [
          { label: '粗体', shortcut: 'Ctrl+B', disabled, action: editorMenuInputAction(target => wrapEditorSelection('**', '**', '粗体', target)) },
          { label: '斜体', shortcut: 'Ctrl+I', disabled, action: editorMenuInputAction(target => wrapEditorSelection('*', '*', '斜体', target)) },
          { label: '删除线', disabled, action: editorMenuInputAction(target => wrapEditorSelection('~~', '~~', '删除线', target)) },
          { label: '行内代码', disabled, action: editorMenuInputAction(target => wrapEditorSelection('`', '`', '代码', target)) },
          { label: '高亮', disabled, action: editorMenuInputAction(target => wrapEditorSelection('==', '==', '高亮', target)) },
          { label: '下标', disabled, action: editorMenuInputAction(target => wrapEditorSelection('~', '~', '下标', target)) },
          { label: '上标', disabled, action: editorMenuInputAction(target => wrapEditorSelection('^', '^', '上标', target)) },
          { label: '链接', shortcut: 'Ctrl+K', disabled, action: editorMenuInputAction(insertEditorLink) },
          { label: '插入图片', disabled, action: editorMenuInputAction((_, input) => importEditorMedia('image', input)) },
          { label: '上传图片', disabled, action: editorMenuDocumentAction(() => uploadEditorImage()) },
          { label: '图片管理', disabled, action: editorMenuDocumentAction(() => { imageManagerOpen.value = true }) },
          { label: '整理媒体', disabled, action: editorMenuDocumentAction(() => organizeEditorMedia()) },
          { label: '撤销上次图片操作', disabled: disabled || !lastMediaAction.value, action: editorMenuDocumentAction(() => undoLastMediaAction()) },
          { label: '插入视频', disabled, action: editorMenuInputAction((_, input) => importEditorMedia('video', input)) },
        ] },
        { label: '视图', items: [
          { label: store.mode === 'focus' || store.mode === 'clean' || outlinePanelCollapsed.value ? '显示侧边栏' : '隐藏侧边栏', shortcut: 'Ctrl+Shift+L', checkable: true, checked: store.mode !== 'focus' && store.mode !== 'clean' && !outlinePanelCollapsed.value, action: toggleEditorSidebar },
          { label: '侧边栏内容', children: [
            { label: menuOutlineOpen.value ? '隐藏大纲' : '显示大纲', shortcut: 'Ctrl+Shift+1', checkable: true, checked: menuOutlineOpen.value, action: toggleMenuOutline },
            { label: '文档列表', shortcut: 'Ctrl+Shift+2', checkable: true, checked: leftPanelTab.value === 'files' && fileBrowserMode.value === 'list', action: () => openEditorFilePanel('list') },
            { label: '文件树', shortcut: 'Ctrl+Shift+3', checkable: true, checked: leftPanelTab.value === 'files' && fileBrowserMode.value === 'tree', action: () => openEditorFilePanel('tree') },
            { label: '搜索', shortcut: 'Ctrl+Shift+F', action: () => openSearch('all') },
          ] },
          separator,
          { label: '编辑模式', children: [
            { label: '所见即所得', checkable: true, checked: menuEditorMode.value === 'rich', action: () => setMenuEditorMode('rich') },
            { label: '源码', shortcut: 'Ctrl+/', checkable: true, checked: menuEditorMode.value === 'write', action: () => setMenuEditorMode('write') },
            { label: '并排预览', checkable: true, checked: menuEditorMode.value === 'split', action: () => setMenuEditorMode('split') },
            { label: menuEditorMode.value === 'preview' ? '退出只读模式' : '只读模式', checkable: true, checked: menuEditorMode.value === 'preview', action: () => setMenuEditorMode(menuEditorMode.value === 'preview' ? 'rich' : 'preview') },
          ] },
          { label: editorFocusMode.value ? '关闭专注模式' : '专注模式', shortcut: 'F8', checkable: true, checked: editorFocusMode.value, action: () => { editorFocusMode.value = !editorFocusMode.value } },
          { label: '连续输入时淡化工具栏', checkable: true, checked: quietWriting.value, action: () => { quietWriting.value = !quietWriting.value } },
          { label: advancedSettings.value.typewriterMode ? '关闭打字机模式' : '打字机模式', shortcut: 'F9', checkable: true, checked: advancedSettings.value.typewriterMode, action: toggleTypewriterMode },
          separator,
          { label: editorStatusbarVisible.value ? '隐藏状态栏' : '显示状态栏', checkable: true, checked: editorStatusbarVisible.value, action: () => { editorStatusbarVisible.value = !editorStatusbarVisible.value } },
          { label: editorToolbarVisible.value ? '隐藏工具栏' : '显示工具栏', checkable: true, checked: editorToolbarVisible.value, action: () => { editorToolbarVisible.value = !editorToolbarVisible.value } },
          { label: '字数统计', action: editorMenuDocumentAction(openWordCount) },
          separator,
          { label: '窗口', children: [
            { label: '切换全屏', shortcut: 'F11', action: () => void requestFullscreen() },
            { label: editorAlwaysOnTop.value ? '取消窗口置顶' : '保持窗口最前', disabled: !isTauriRuntime(), checkable: true, checked: editorAlwaysOnTop.value, action: () => void toggleEditorAlwaysOnTop() },
            { label: '开发者工具', shortcut: 'Shift+F12', disabled: !isTauriRuntime(), action: () => void toggleEditorDevtools() },
          ] },
          { label: '缩放', children: [
            { label: '实际大小', shortcut: 'Ctrl+Shift+9', action: resetEditorZoom },
            { label: '放大', shortcut: 'Ctrl+Shift+=', action: () => changeReaderZoom(1) },
            { label: '缩小', shortcut: 'Ctrl+Shift+-', action: () => changeReaderZoom(-1) },
          ] },
          { label: '切换文档', children: [
            { label: '下一篇文档', shortcut: 'Ctrl+Tab', disabled: store.openDocuments.length < 2, action: () => switchDocument(1) },
            { label: '上一篇文档', shortcut: 'Ctrl+Shift+Tab', disabled: store.openDocuments.length < 2, action: () => switchDocument(-1) },
          ] },
        ] },
      ]
    })
    const utilities = ref<HTMLDetailsElement>()
    function closeUtilities(event?: Event) {
      const panel = utilities.value
      if (!panel?.open || (event?.target instanceof Node && panel.contains(event.target))) return
      panel.open = false
      if (!event) panel.querySelector('summary')?.focus()
    }
    watch(editorFocusMode, () => { if (utilities.value) utilities.value.open = false })
    onMounted(() => {
      document.addEventListener('pointerdown', closeUtilities, true)
      document.addEventListener('focusin', closeUtilities, true)
    })
    onBeforeUnmount(() => {
      document.removeEventListener('pointerdown', closeUtilities, true)
      document.removeEventListener('focusin', closeUtilities, true)
    })
    return { ...props.bindings, editorMenuGroups, utilities, closeUtilities }
  },
})
</script>

<template>
  <EditorMenuBar v-show="!editorFocusMode" :groups="editorMenuGroups">
    <details ref="utilities" class="editor-utilities" @keydown.esc.stop.prevent="closeUtilities()">
      <summary aria-label="更多编辑工具" title="更多编辑工具"><AppIcon name="more" :size="18" /></summary>
      <div class="editor-utility-panel" @click.capture="closeUtilities()">
        <button class="editor-menu-trigger editor-download-images-trigger" type="button" title="把文档中的外链图片下载到本地（仅下载外链图片）" :disabled="menuEditorMode === 'preview' || !/!\[[^\]\n]*\]\(<?https?:\/\//i.test(editorSource)" @click="downloadImagesFromMenu()"><AppIcon name="download" :size="14" />下载外链图片</button>
        <button class="editor-menu-trigger editor-syntax-guide-trigger" type="button" aria-haspopup="dialog" aria-keyshortcuts="F1" title="Markdown 语法帮助（F1）" @click="editorSyntaxGuideOpen = true"><AppIcon name="info" :size="14" />语法帮助</button>
      </div>
    </details>
  </EditorMenuBar>
</template>

<style scoped>
.editor-utilities { position: relative; margin-inline-start: auto; align-self: center; }
summary { display: grid; place-items: center; width: 34px; height: 28px; border-radius: 6px; cursor: pointer; color: var(--ink); }
summary::-webkit-details-marker { display: none; }
summary:hover, details[open] summary { background: var(--accent-soft); }
summary:focus-visible { outline: 2px solid var(--accent); }
.editor-utility-panel {
  position: absolute; right: 0; top: calc(100% + 5px); width: 176px; padding: 5px;
  border-radius: 10px; border: 1px solid var(--border); background: var(--surface-raised);
  box-shadow: 0 6px 20px rgb(0 0 0 / 12%);
}
.editor-utility-panel button { width: 100%; min-height: 34px; border: 0; justify-content: flex-start; }
</style>
