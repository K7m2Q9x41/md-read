<script lang="ts">
import { defineComponent, type PropType } from 'vue'
import type { ReaderMindmapBindings } from '../App.vue'
import { Popover } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import Button from './AppButton.vue'
import Input from './AppInput.vue'
import TreeDiagram from './TreeDiagram.vue'
import MindmapModules from './MindmapModules.vue'
import MindmapKnowledge from './MindmapKnowledge.vue'

export default defineComponent({
  components: { AppIcon, Button, Popover, Input, TreeDiagram, MindmapModules, MindmapKnowledge },
  props: {
    bindings: { type: Object as PropType<ReaderMindmapBindings>, required: true },
  },
  setup(props) {
    return props.bindings
  },
})
</script>

<template>
  <div ref="mindmapPanel" class="reader-mindmap"
    @dragstart="startMindmapDrag" @dragover="overMindmapDrag" @drop="dropMindmapNode" @dragend="endMindmapDrag" @dragleave="leaveMindmapDrag">
    <Teleport defer to="#reader-mindmap-toolbar" :disabled="readerDisplayMode !== 'mindmap'">
    <div class="reader-mindmap-heading has-mindmap-controls" @focusout="onMindmapSearchFocusout" @keydown.esc="closeMindmapResults">
      <label v-if="store.currentDocument" class="mindmap-layout-picker">
        <select class="reader-mindmap-layout" aria-label="导图布局" :value="mindmapModuleLayout ? mindmapModuleMode : mindmapLayout" @change="changeMindmapLayout">
          <option value="clustered">主题簇地图</option>
          <option value="radial">放射总览</option>
          <option value="balanced">左右布局</option>
          <option value="knowledge">知识关系图（试用）</option>
          <option value="modules" :disabled="!mindmapChapterPaths.length">模块聚合</option>
          <option value="matrix" :disabled="!mindmapChapterPaths.length">矩阵</option>
        </select>
        <AppIcon name="chevron-down" :size="11" />
      </label>
      <button v-if="mindmapModuleLayout && !mindmapMatrix && currentMindmap" type="button" class="chapter-index-toggle"
        :aria-expanded="chapterIndexOpen" :aria-label="chapterIndexToggleLabel" :title="chapterIndexToggleLabel"
        @click="chapterIndexOpen = !chapterIndexOpen">
        <AppIcon name="sidebar" :size="18" />
      </button>
      <details name="mindmap-tools" class="reader-mindmap-canvas-actions">
        <summary><AppIcon name="components" :size="15" />画布操作<AppIcon name="chevron-down" :size="11" /></summary>
        <div class="reader-mindmap-menu" :class="{ 'module-canvas-menu': mindmapModuleLayout }" @click="closeMindmapAction">
          <div class="reader-mindmap-options">
            <template v-if="mindmapOverview && mindmapChapterPaths.length">
              <Button type="text" size="small" aria-label="上一章" :disabled="mindmapChapterIndex < 1" @click="stepMindmapChapter(-1)"><AppIcon name="chevron-left" :size="15" /></Button>
              <span v-if="mindmapChapterIndex >= 0" class="reader-mindmap-chapter-position" aria-live="polite">{{ mindmapChapterIndex + 1 }} / {{ mindmapChapterPaths.length }}</span>
              <Button type="text" size="small" aria-label="下一章" :disabled="mindmapChapterIndex >= mindmapChapterPaths.length - 1" @click="stepMindmapChapter(1)"><AppIcon name="chevron-right" :size="15" /></Button>
            </template>
            <Button v-if="readerDisplayMode === 'mindmap' && mindmapLayout === 'balanced' && currentMindmap?.children.length" type="text" size="small" :aria-pressed="mindmapMotion" @click="mindmapMotion = !mindmapMotion">路径淡入</Button>
            <Popover v-if="!mindmapKnowledgeLayout && currentMindmap?.children.length" trigger="click" placement="bottomRight" content="拖动空白处可移动画布，拖动标题可调整同级顺序，按住 Shift 从标题上拖动可移动画布。单击标题可使用节点操作，点击加减号操作一层，点击双箭头操作整个分支。">
              <Button type="text" size="small" aria-label="导图操作说明"><AppIcon name="info" :size="16" /><span v-if="mindmapModuleLayout">操作说明</span></Button>
            </Popover>
            <span v-if="mindmapKnowledgeLayout">选择概念查看关联和原文。</span>
            <span v-else-if="!currentMindmap?.children.length">暂无可操作的节点</span>
          </div>
          <div v-if="!mindmapKnowledgeLayout && currentMindmap?.children.length" class="reader-mindmap-tools" role="group" aria-label="导图导航">
            <div v-if="!mindmapModuleLayout" class="reader-mindmap-search">
              <Input ref="mindmapSearchInput" v-model="mindmapQuery" size="small" placeholder="搜索节点" :input-attrs="{ 'aria-label': '搜索节点' }" @focus="mindmapResultsOpen = true" @click="mindmapResultsOpen = true" @update:model-value="mindmapResultsOpen = true" @keydown.enter="onMindmapSearchEnter" />
              <Button size="small" type="text" aria-label="上一个匹配节点" :disabled="!mindmapMatches.length" @click="navigateMindmapMatches(-1)"><AppIcon name="chevron-up" :size="14" /></Button>
              <Button size="small" type="text" aria-label="下一个匹配节点" :disabled="!mindmapMatches.length" @click="navigateMindmapMatches(1)"><AppIcon name="chevron-down" :size="14" /></Button>
              <small v-if="mindmapQuery.trim()" role="status">{{ mindmapMatchIndex >= 0 ? `${mindmapMatchIndex + 1} / ${mindmapMatches.length}` : mindmapMatches.length ? `${mindmapMatches.length} 个匹配` : '无匹配节点' }}</small>
            </div>
            <div class="reader-mindmap-actions">
              <Button v-if="!mindmapMatrix" size="small" :type="mindmapModuleLayout ? 'text' : 'primary'" :disabled="!mindmapSelectedNode?.regionId" @click="jumpFromMindmapToSource"><AppIcon v-if="mindmapModuleLayout" name="note" :size="16" />定位原文</Button>
              <Button size="small" type="text" :disabled="!mindmapFocusedPath && (!mindmapSelectedNode || mindmapSelectedPath === '0')" @click="focusMindmapBranch"><AppIcon v-if="mindmapModuleLayout" :name="mindmapFocusedPath ? 'fit' : 'expand'" :size="16" />{{ mindmapFocusedPath ? '退出聚焦' : '聚焦分支' }}</Button>
              <Button size="small" type="text" @click="centerMindmap"><AppIcon v-if="mindmapModuleLayout" name="focus" :size="16" />{{ mindmapOverview ? '回到总览' : '回到中心' }}</Button>
            </div>
          </div>
          <ul v-if="!mindmapModuleLayout && !mindmapKnowledgeLayout && mindmapResultsOpen && mindmapMatches.length" class="reader-mindmap-results" aria-label="节点搜索结果">
            <li v-for="path in mindmapMatches" :key="path">
              <button type="button" :aria-current="path === mindmapSelectedPath ? 'true' : undefined" @click="chooseMindmapMatch(path, true)">{{ mindmapResultLabel(path) }}</button>
            </li>
          </ul>
          <div v-if="mindmapFlowcharts.length" class="reader-mindmap-flows">
            <Button v-for="(chart, index) in mindmapFlowcharts" :key="chart.region.id" size="small" :type="mindmapModuleLayout ? 'text' : 'secondary'" @click="openViewer(chart.region, true)">
              <AppIcon v-if="mindmapModuleLayout" name="components" :size="16" />
              {{ mindmapFlowcharts.length === 1 ? '播放数据流' : `播放数据流 ${index + 1}${chart.heading ? ` · ${chart.heading}` : ''}` }}
            </Button>
          </div>
        </div>
      </details>
      <div class="reader-mindmap-title-row" :title="mindmapModuleTitle">
        <AppIcon name="file" :size="18" />
        <h2>{{ mindmapModuleTitle }}</h2>
      </div>
      <details name="mindmap-tools" class="reader-mindmap-node-actions" @click="closeMindmapAction">
        <summary><AppIcon name="edit" :size="15" />节点编辑<AppIcon name="chevron-down" :size="11" /></summary>
        <div v-if="mindmapKnowledgeLayout" class="reader-mindmap-menu">知识关系图仅供查看</div>
        <div v-else class="reader-mindmap-menu reader-mindmap-edit-actions" role="group" aria-label="节点编辑">
          <span class="reader-mindmap-edit-label">当前节点</span>
          <span class="reader-mindmap-edit-target" :title="mindmapSelectedNode?.label || store.currentDocument?.title">{{ mindmapEditPath === '0' ? '整篇文档' : mindmapSelectedNode?.label || store.currentDocument?.title }}</span>
          <div v-if="!mindmapModuleLayout || mindmapCanAdd || mindmapEditSection" class="reader-mindmap-edit-controls">
            <Button type="text" size="small" :disabled="!mindmapCanAdd || mindmapEditBlocked" @click="beginMindmapEdit('add')"><AppIcon name="plus" :size="14" />新增子节点</Button>
            <Button type="text" size="small" :disabled="!mindmapEditSection || mindmapEditBlocked" @click="beginMindmapEdit('rename')"><AppIcon name="edit" :size="14" />改名</Button>
            <Button type="text" size="small" :disabled="!mindmapPreviousSibling || mindmapEditBlocked" @click="moveMindmapNode(mindmapPreviousSibling, false)"><AppIcon name="arrow-up" :size="14" />上移</Button>
            <Button type="text" size="small" :disabled="!mindmapNextSibling || mindmapEditBlocked" @click="moveMindmapNode(mindmapNextSibling, true)"><AppIcon name="arrow-down" :size="14" />下移</Button>
            <Button type="text" size="small" status="danger" :disabled="!mindmapEditSection || mindmapEditPath === '0' || mindmapEditBlocked" @click="beginMindmapEdit('delete')"><AppIcon name="trash" :size="14" />删除节点</Button>
          </div>
          <small v-if="mindmapSelectedPath && mindmapSelectedNode?.detail === undefined && !mindmapSections" role="status">当前导图的章节无法与 Markdown 原文逐一对应</small>
        </div>
      </details>
    </div>
    </Teleport>
    <div v-if="mindmapModuleLayout && currentMindmap"
      :ref="readerDisplayMode === 'split' ? 'splitMindmapViewport' : undefined"
      :class="{ 'reader-split-mindmap-scroll': readerDisplayMode === 'split' }" v-on="mindmapPanEvents">
      <MindmapModules :index-collapsed="!chapterIndexOpen" :node="currentMindmap" :mode="mindmapModuleMode" :selected="mindmapSelectedPath" :title="mindmapModuleTitle" :split="readerDisplayMode === 'split'" :expanded="mindmapExpanded.has('0')" :resolve-url="resolveMindmapUrl"
        @select-chapter="selectMindmapModuleChapter" @select-summary="selectMindmapModuleSummary"
        @jump-to-source="focusHeading" @open-link="openExternalLink" @open-image="openDocumentImage"
        v-slot="{ positions, title, range, matrix, summaryPanel, matrixExpanded, setMatrixExpanded, matrixChapterControls }">
        <TreeDiagram :node="currentMindmap" root horizontal :root-title="title" :module-positions="positions" :module-range="range" :module-matrix="matrix" node-path="0"
          :navigation="matrix ? { ...mindmapNavigation, expanded: matrixExpanded, setExpanded: setMatrixExpanded } : mindmapNavigation"
          :matrix-chapter-controls="matrix ? matrixChapterControls : undefined" :summary-panel="summaryPanel" :resolve-url="resolveMindmapUrl"
          @select-node="selectMindmapNode" @open-link="openExternalLink" @open-image="openDocumentImage" @jump-to-source="scrollToHeading" />
      </MindmapModules>
    </div>
    <div v-else-if="mindmapKnowledgeLayout && store.currentDocument"
      :ref="readerDisplayMode === 'split' ? 'splitMindmapViewport' : undefined"
      :class="{ 'reader-split-mindmap-scroll': readerDisplayMode === 'split' }" v-on="mindmapPanEvents">
      <MindmapKnowledge :document="store.currentDocument" @jump-to-source="scrollToHeading" />
    </div>
    <TreeDiagram v-else-if="currentMindmap && readerDisplayMode === 'mindmap'" :node="currentMindmap" root horizontal :balanced="!mindmapOverview" :clustered="mindmapClustered" :radial="mindmapRadial" :root-title="mindmapRootTitle" node-path="0" :navigation="mindmapNavigation" :resolve-url="resolveMindmapUrl" @select-node="selectMindmapNode" @open-link="openExternalLink" @open-image="openDocumentImage" @jump-to-source="scrollToHeading" />
    <div v-else-if="currentMindmap" ref="splitMindmapViewport" class="reader-split-mindmap-scroll" role="region" aria-label="并排思维导图" tabindex="0" v-on="mindmapPanEvents">
      <TreeDiagram :node="currentMindmap" root horizontal :balanced="!mindmapOverview" :clustered="mindmapClustered" :radial="mindmapRadial" :root-title="mindmapRootTitle" node-path="0" :navigation="mindmapNavigation" :resolve-url="resolveMindmapUrl" @select-node="selectMindmapNode" @open-link="openExternalLink" @open-image="openDocumentImage" @jump-to-source="scrollToHeading" />
    </div>
    <p v-else class="reader-mindmap-empty">请使用 Markdown 标题或独立加粗小标题来生成思维导图。</p>
  </div>
</template>
