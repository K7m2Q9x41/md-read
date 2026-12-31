<script lang="ts">
import { defineAsyncComponent, h, defineComponent, type PropType } from 'vue'
import type { ReaderFilesBindings } from '../App.vue'
import { SelectOption as Option, Switch, Checkbox } from 'ant-design-vue'
import AppIcon from './AppIcon.vue'
import SlidingTabs from './SlidingTabs.vue'
import Select from './AppSelect.vue'
import Input from './AppInput.vue'
import ContentSkeleton from './ContentSkeleton.vue'
import Button from './AppButton.vue'
import IconButton from './IconButton.vue'

const FileSystemTree = defineAsyncComponent({
  loader: () => import('./FileSystemTree.vue'),
  loadingComponent: () => h(ContentSkeleton, { label: '正在加载目录树', layout: 'compact' }),
})

export default defineComponent({
  components: { AppIcon, SlidingTabs, Option, Select, Input, Switch, FileSystemTree, ContentSkeleton, Checkbox, Button, IconButton },
  props: {
    bindings: { type: Object as PropType<ReaderFilesBindings>, required: true },
  },
  setup(props) {
    return props.bindings
  },
})
</script>

<template>
  <div class="file-browser-panel">
    <div class="file-location" :title="fileBrowserMode === 'tree' ? filesystemTree?.path : currentDirectory"><AppIcon name="folder" :size="15" /><span>{{ fileBrowserMode === 'tree' ? '目录树' : currentDirectoryLabel }}</span><button class="file-tree-back" type="button" :aria-label="fileBrowserMode === 'tree' ? '切换到文档列表' : '切换到目录树'" @click="fileBrowserMode === 'tree' ? showDocumentList() : showDocumentTree()">{{ fileBrowserMode === 'tree' ? '列表' : '目录树' }}</button></div>
    <div v-if="showSecondDocument" class="file-open-target">
      <span>打开到</span>
      <SlidingTabs compact group label="文件打开目标" :selected="fileOpenTarget" @select="fileOpenTarget = $event"
        :items="[{ value: 'primary', label: '主文档' }, { value: 'comparison', label: '对照文档' }] as const" />
    </div>
    <div class="file-filter-toolbar" aria-label="文件侧栏筛选">
      <Select v-model:value="sidebarFilter" size="small" label="文件筛选方式" class="file-filter-select" popup-class-name="file-control-dropdown"><Option value="markdown">Markdown 文件</Option><Option value="pdf">PDF 文件</Option><Option value="hidden">包含隐藏文件</Option><Option value="all">全部文件</Option><Option value="glob">自定义 glob</Option></Select>
      <Select v-model:value="fileSort" size="small" label="文件排序方式" class="file-sort-select" popup-class-name="file-control-dropdown"><Option value="name">名称</Option><Option value="natural">自然顺序</Option><Option value="created">创建时间</Option><Option value="modified">修改时间</Option><Option value="size">文件大小</Option></Select>
      <Input v-if="sidebarFilter === 'glob'" v-model="sidebarGlob" class="file-glob-input" allow-clear :input-attrs="{ 'aria-label': '自定义 glob' }" placeholder="例如 *.md" />
      <div v-if="fileBrowserMode === 'tree'" class="file-tree-mix"><span>文件夹与文件混排</span><Switch v-model:checked="fileTreeMixFolders" size="small" aria-label="文件夹与文件混排" /></div>
    </div>
    <div v-if="fileBrowserMode === 'tree'" class="filesystem-tree-panel">
      <div v-if="filesystemTree" ref="fileTreePanel" class="filesystem-tree" :class="{ 'is-moving-file': filesystemDragging }" :aria-label="filesystemTreeScope === 'system' ? '当前目录文档树' : '当前目录已载入文档'"
        @dragstart.prevent @pointerdown="startFilesystemDrag" @pointermove="updateFilesystemDrag" @pointerup="finishFilesystemDrag"
        @pointerleave="!filesystemDragging && cancelFilesystemDrag($event)" @pointercancel="cancelFilesystemDrag" @lostpointercapture="cancelFilesystemDrag">
        <FileSystemTree :node="filesystemTree" :selected-path="filesystemTreeTarget" :drop-path="filesystemDropPath" @toggle="toggleFilesystemNode" @open="openFilesystemTreeNode" @contextmenu="openFilesystemContextMenu" />
      </div>
      <p v-else class="file-browser-note"><AppIcon name="info" :size="13" />打开文档后显示所在目录</p>
    </div>
    <ContentSkeleton v-else-if="fileListLoading" class="file-loading-skeleton" label="正在读取文件列表" :rows="5" />
    <div v-else class="file-list-shell">
      <div v-if="batchDeletableFiles.length" class="file-list-toolbar">
        <Checkbox class="file-select-all" :checked="allFilesSelected" :indeterminate="selectedFiles.length > 0 && !allFilesSelected" aria-label="全选可移除文档" @change="toggleAllFileSelection">全选</Checkbox>
        <div class="file-list-actions"><span v-if="selectedFiles.length" class="file-selection-count" aria-live="polite">已选 {{ selectedFiles.length }}</span><Button v-if="selectedFiles.length" type="text" status="danger" size="mini" html-type="button" class="file-batch-delete" :disabled="busyAction !== null" @click="requestDeleteFiles(selectedFiles)"><template #icon><AppIcon name="trash" :size="12" /></template>删除</Button></div>
      </div>
      <div ref="fileListPanel" class="file-list" role="list" :aria-label="sidebarFilter === 'markdown' ? '当前文件夹中的 Markdown 文件' : sidebarFilter === 'pdf' ? '当前文件夹中的 PDF 文件' : '当前文件夹中的文件'">
        <div role="listitem" v-for="file in currentDirectoryFiles" :key="file.path" class="file-item" :class="{ active: isSidebarFileActive(file), selected: isFileSelected(file), 'is-unloaded': !file.documentId && !isSidebarFileActive(file) }">
          <span v-if="isSidebarFileActive(file)" class="row-selection" aria-hidden="true" />
          <Checkbox v-if="batchDeletableFiles.length && isBatchDeletableFile(file)" class="file-select" :aria-label="`选择 ${file.name}`" :checked="isFileSelected(file)" @click.stop @change="toggleFileSelection(file)" /><span v-else-if="batchDeletableFiles.length" class="file-select-spacer" aria-hidden="true" />
          <button type="button" class="file-item-open" :aria-current="isSidebarFileActive(file) ? 'page' : undefined" :aria-label="sidebarFileLabel(file)" @click="openSidebarFile(file)" @contextmenu.prevent="openFileContextMenu($event, file)"><AppIcon name="file" :size="14" /><span class="file-item-copy"><strong>{{ file.name }}</strong><small>{{ fileStatus(file) }}</small></span><i v-if="isSidebarFileActive(file)" class="file-active-mark" /></button><IconButton v-if="isDeletableFile(file)" class="file-delete" icon="trash" size="sm" :label="`删除 ${file.name}`" :disabled="busyAction !== null" @click="deleteFile(file, $event.currentTarget as HTMLElement)" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.file-loading-skeleton { min-height: 0; overflow: auto; }
</style>
