<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue'
import { sourceCharacters } from '../documentStats'
import type { ReaderToolbarBindings } from '../App.vue'
import LiquidTab from './LiquidTab.vue'
import AppIcon from './AppIcon.vue'
import IconButton from './IconButton.vue'
import AppDropdown from './AppDropdown.vue'
import FontPicker from './FontPicker.vue'
import AiWebMenu from './AiWebMenu.vue'
import WebResourcesMenu from './WebResourcesMenu.vue'
import Button from './AppButton.vue'
import SlidingTabs from './SlidingTabs.vue'
import WorkspaceActions from './WorkspaceActions.vue'
import ReaderHeader from './ReaderHeader.vue'

export default defineComponent({
  components: { LiquidTab, AppIcon, IconButton, AppDropdown, FontPicker, AiWebMenu, WebResourcesMenu, Button, SlidingTabs, WorkspaceActions, ReaderHeader },
  props: {
    bindings: { type: Object as PropType<ReaderToolbarBindings>, required: true },
  },
  setup(props) {
    // Previously saved documents may still carry the old whitespace-inclusive count.
    const characterCount = computed(() => sourceCharacters(props.bindings.store.currentDocument?.source ?? ''))
    return { ...props.bindings, characterCount }
  },
})
</script>

<template>
  <ReaderHeader>
    <template #tabs>
      <div class="reader-tabbar" aria-label="已打开文档">
        <button v-if="!editorOpen && readerSidebarAvailable && outlinePanelCollapsed" ref="outlinePanelExpandButton" class="outline-panel-expand" type="button"
          title="悬停预览，点击展开阅读侧栏" aria-label="展开阅读侧栏" :aria-expanded="outlinePanelPreview" aria-controls="reader-sidebar"
          @pointerenter="scheduleOutlinePanelPreview" @pointerleave="leaveOutlinePanel" @click="toggleOutlinePanel">
          <AppIcon name="sidebar" :size="16" />
        </button>
        <div class="reader-tab-tools" role="group" aria-label="文档标签操作">
          <IconButton class="reader-new-tab" icon="plus" size="sm" label="打开新文档" :disabled="busyAction !== null" @click="openFile" />
          <IconButton icon="file" size="sm" label="打开 PDF" :disabled="busyAction !== null" @click="() => openPdf()" />
          <div class="reader-tab-list-wrap">
            <IconButton class="reader-tab-list-trigger" icon="unordered-list" size="sm" :label="`查看全部标签（${readerTabs.length}）`"
              :aria-expanded="tabListOpen" :aria-controls="tabListOpen ? 'reader-tab-list' : undefined" @click.stop="toggleTabList" />
          </div>
        </div>
        <div ref="readerTabScroll" class="reader-tab-scroll" role="tablist" aria-label="已打开文档">
          <LiquidTab :selected="activeReaderTabId" />
          <div v-for="document in readerTabs" :key="document.id" class="reader-tab" :class="{ active: activeReaderTabId === document.id }" role="tab" :aria-selected="activeReaderTabId === document.id" :aria-label="`打开 ${tabLabel(document)}`" :title="`${tabLabel(document)}\n${document.path}`" tabindex="0" @click="chooseDocument(document.id)" @contextmenu.prevent="openTabContextMenu($event, document.id)" @keydown.shift.f10.prevent.stop="openTabContextMenu($event, document.id)" @auxclick="onTabAuxClick($event, document.id)" @keydown.enter="chooseDocument(document.id)" @keydown.space.prevent="chooseDocument(document.id)">
            <span><AppIcon :name="'position' in document ? 'file' : 'reader'" :size="15" /></span>
            <strong>{{ tabLabel(document) }}</strong>
            <button class="reader-tab-close" type="button" :aria-label="`关闭 ${tabLabel(document)}`" @click.stop="closeDocument(document.id)" @keydown.enter.stop @keydown.space.stop>
              <AppIcon name="close" :size="12" />
            </button>
          </div>
        </div>
        <div v-if="!activePdfId" class="reader-tab-actions">
          <button class="dual-document-toggle" type="button" :aria-pressed="dualDocumentMode" :disabled="store.openDocuments.length < 2" :title="store.openDocuments.length < 2 ? '先打开两篇 Markdown 文档' : dualDocumentMode ? '返回单文档' : '并排打开两篇 Markdown 文档'" @click="dualDocumentMode ? exitDualDocumentMode() : (dualDocumentMode = true)">
            <span class="dual-document-mark" aria-hidden="true" />双文档
          </button>
        </div>
        <div v-if="!activePdfId" class="reader-tab-status" :data-tone="readerTabStatus.tone">
          <small v-if="store.currentDocument" class="reader-tab-word-count" title="Markdown 源码字数，不含空白字符">{{ characterCount.toLocaleString('zh-CN') }} 字</small>
          <span role="status">
            <AppIcon :name="readerTabStatus.icon" :size="14" />
            {{ readerTabStatus.label }}
          </span>
        </div>
      </div>
    </template>
    <template #toolbar>
      <div v-if="!editorOpen && !activePdfId" class="reader-meta reader-meta-topbar">
        <div class="reader-meta-document">
          <span class="section-kicker reader-path" :title="store.currentDocument?.path"><AppIcon name="file" :size="13" /><span class="reader-path-value">{{ currentDocumentFileName }}</span></span>
          <span class="reader-stat">{{ editorOpen && editorPreviewResult.failed ? '正文解析失败' : `${(editorOpen ? editorPreviewDocument : store.currentDocument)?.wordCount ?? 0} 字 · 约 ${(editorOpen ? editorPreviewDocument : store.currentDocument)?.estimatedReadMinutes ?? 0} 分钟` }}</span>
        </div>
        <div v-if="!editorOpen" class="reader-meta-tools">
          <div class="reader-edit-actions">
            <button type="button" :class="{ active: editorOpen }" @click="editorOpen ? closeEditor() : openEditor()">{{ editorOpen ? '阅读' : '编辑' }}</button>
            <button v-if="showSecondDocument" type="button" @click="openDualEditor">双编辑</button>
            <button v-if="hasReaderDirectoryTrees && (readerDisplayMode === 'markdown' || readerDisplayMode === 'split')" type="button" @click="readerTreeExpansionRequest = { open: false }">折叠全部目录树</button>
            <button v-if="!isRealDocumentPath(store.currentDocument?.path ?? '')" class="save-pasted-button" type="button" :disabled="savingDocument" @click="saveCurrentDocument">{{ savingDocument ? '保存中…' : '保存 Markdown' }}</button>
            <AppDropdown class="reader-more-menu">
              <button ref="readerMoreTrigger" aria-label="更多文档操作" type="button">更多</button>
              <template #menu>
                <button type="button" @click="toggleCleanMode">纯净阅读</button>
                <button type="button" :class="{ active: contextPanelOpen }" @click="contextPanelOpen = !contextPanelOpen">{{ contextPanelOpen ? '收起阅读信息' : '查看阅读信息' }}</button>
                <button type="button" @click="openWordCount">字数统计</button>
                <button type="button" @click="exportDocument('markdown')">导出 Markdown</button>
                <button type="button" @click="exportDocument('html')">导出 HTML</button>
                <button type="button" @click="exportDocument('html-clean')">导出无样式 HTML</button>
                <button type="button" @click="copyDocumentHtml">复制整篇 HTML</button>
                <button type="button" @click="copyDocumentPlain">复制整篇纯文本</button>
                <button type="button" @click="exportDocument('image')">导出 PNG 长图</button>
                <button type="button" @click="exportDocument('docx')">导出 DOCX</button>
                <button type="button" @click="exportDocument('epub')">导出 EPUB</button>
                <button type="button" @click="exportDocument('latex')">导出 LaTeX</button>
                <button type="button" @click="exportDocument('odt')">导出 ODT</button>
                <button type="button" @click="exportDocument('rtf')">导出 RTF</button>
                <button type="button" @click="exportDocument('mediawiki')">导出 MediaWiki</button>
                <button type="button" @click="exportPdfDocument()">导出 PDF</button>
                <button type="button" @click="printDocument">打印</button>
              </template>
            </AppDropdown>
            <FontPicker class="reader-toolbar-font-picker" compact label="正文字体" :model-value="store.readerSettings.fontFamily" :fallback-family="defaultTokens.reader.fontFamily" @update:model-value="store.updateSettings({ fontFamily: $event })" />
            <AiWebMenu :previews="aiWebPreviews" @select="openAiWebModel" />
            <WebResourcesMenu @select="site => openWebTab(site.url, site.name)" />
            <button type="button" @keydown.enter.stop @click="addWebTab('', '新标签页')">打开网页</button>
          </div>
          <div class="reader-reading-actions">
            <SlidingTabs class="reader-display-switch" label="阅读视图" :selected="readerDisplayMode"
              :items="readerViewTabs" @select="selectReaderView" />
            <button class="reader-outline-action" v-if="(hasWebPreviews || readerDisplayMode === 'html') && readerSidebarAvailable" type="button" aria-controls="reader-sidebar"
              :aria-expanded="!outlinePanelCollapsed && leftPanelTab === 'outline'"
              :class="{ active: !outlinePanelCollapsed && leftPanelTab === 'outline' }"
              @keydown.enter.stop @click="toggleReaderOutline">大纲</button>
            <Button v-if="mindmapReturnPath && readerDisplayMode === 'split'" size="small" type="secondary" @click="returnToMindmapNode">回到导图节点</Button>
            <div v-if="readerDisplayMode !== 'html'" class="reader-navigation" aria-label="阅读位置与跳转">
              <span v-if="advancedSettings.showReadingProgress" class="reader-progress-label" aria-live="polite">阅读到 {{ Math.round(readerScrollPercent * 100) }}%</span>
              <button class="reader-zoom-button" type="button" :disabled="store.readerSettings.fontSize <= 15" aria-label="缩小正文字号" title="缩小正文字号" @click="changeReaderZoom(-1, false)">A−</button>
              <button class="reader-zoom-button" type="button" :disabled="store.readerSettings.fontSize >= 24" aria-label="放大正文字号" title="放大正文字号" @click="changeReaderZoom(1, false)">A+</button>
              <button v-if="store.mode === 'clean' && currentHeading" type="button" @click="jumpToCurrentHeading">本章开头</button>
              <button type="button" :disabled="readerAtTop" @click="scrollToTop">回到顶部</button>
              <button type="button" :disabled="readerAtBottom" @click="scrollToBottom">到文末</button>
            </div>
            <button class="command-trigger reader-command-trigger" type="button" aria-label="搜索文档、标题、内容" title="搜索：Ctrl/Cmd + K；快速打开：Ctrl/Cmd + P" @click="openSearch('all')"><AppIcon name="search" :size="16" /><span>搜索文档、标题、内容</span><kbd>⌘ K</kbd></button>
          </div>
          <WorkspaceActions class="reader-top-actions" :focused="store.mode === 'focus'" :fullscreen="fullscreenActive"
            :themes="store.themes" :active-theme-id="store.activeThemeId" @apply="applyReaderTheme" @focus="toggleFocusMode" @themes="view = 'themes'" @fullscreen="requestFullscreen" />
        </div>
        <div v-else class="reader-editing-meta">
          <span class="section-kicker">写作模式</span>
          <strong>编辑中</strong>
          <span>{{ editorStatus }}</span>
          <button type="button" @click="closeEditor">退出编辑</button>
        </div>
        <div v-if="!editorOpen && store.currentDocument && advancedSettings.showReadingProgress" class="reader-progress-track" role="progressbar" aria-label="文档阅读进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(readerScrollPercent * 100)"><span :style="{ transform: `scaleX(${readerScrollPercent})` }" /></div>
      </div>
    </template>
  </ReaderHeader>
</template>

<style scoped>
/* Switching modes must not change the hit areas under the pointer. */
.reader-reading-actions .reader-display-switch :deep(button) {
  font-weight: 550 !important;
}
.reader-reading-actions .reader-outline-action {
  background: transparent;
  color: var(--muted);
  font: 500 13px var(--ui-font);
  white-space: nowrap;
}
.reader-reading-actions .reader-outline-action:is(.active, :hover) { color: var(--accent); }
.reader-tabbar > .reader-tab-scroll {
  position: relative;
  isolation: isolate;
  align-items: center;
  padding: 0 3px !important;
  min-height: 36px;
}
.reader-tabbar > .reader-tab-scroll > .reader-tab {
  height: 32px !important;
  border-radius: 9px !important;
  padding-block: 0 !important;
  min-height: 0;
  border-color: transparent !important;
}
.reader-tabbar > .reader-tab-scroll > .reader-tab > .reader-tab-close {
  height: 24px;
  padding: 0;
  color: inherit;
}
.reader-tabbar > .reader-tab-scroll > .reader-tab > .reader-tab-close:hover {
  background: #80808024;
}
.reader-tab-scroll > .reader-tab.active > :is(span, .reader-tab-close) { color: #525252; }
.reader-tab-scroll > .reader-tab.active > strong {
  color: #20242b;
}
.reader-tab-scroll > .reader-tab.active {
  background: transparent !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
</style>
