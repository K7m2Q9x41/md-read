import { renameMarkdownPath, moveFilePath, copyMarkdownPath } from './fileService'
import type { FileOperationsContext, FileTreeEntry } from './App.vue'

export async function renameFile(context: FileOperationsContext, file: FileTreeEntry, nextPath: string, name: string) {
  const {
    comparisonDraft, filePathKey, comparisonDirty, notify, closeComparisonEditor,
    assetScanRoot, store, renameReaderDocument, refreshFileTree, refreshFilesystemDirectory,
    fileDirectoryPath,
  } = context
  if (comparisonDraft.value && filePathKey(comparisonDraft.value.document.path) === filePathKey(file.path)) {
    if (comparisonDirty.value || comparisonDraft.value.saving) { notify('请先保存对照文档，再重命名文件'); return }
    if (!(await closeComparisonEditor())) return
  }
  const renamedSource = await renameMarkdownPath(file.path, nextPath, assetScanRoot(file.path), store.documents)
  if (file.documentId) await renameReaderDocument(file.documentId, nextPath, renamedSource ?? undefined)
  await refreshFileTree()
  await refreshFilesystemDirectory(fileDirectoryPath(file.path))
  notify(`已重命名为 ${name}`)
}

export async function moveFile(context: FileOperationsContext, file: FileTreeEntry, nextPath: string, sourceKey: string, sourceDirectory: string, directory: string) {
  const {
    comparisonDraft, filePathKey, comparisonDirty, notify, closeComparisonEditor,
    assetScanRoot, store, editorOpen, editorDocumentPath, editorDirty, editorOriginalSource,
    editorSource, editorConflict, renameReaderDocument, filesystemTreeTarget, refreshFileTree,
    refreshFilesystemDirectory, filesystemNodeAt, expandFilesystemTree,
  } = context
  if (comparisonDraft.value && filePathKey(comparisonDraft.value.document.path) === sourceKey) {
    if (comparisonDirty.value || comparisonDraft.value.saving) { notify('请先保存对照文档，再移动文件'); return }
    if (!(await closeComparisonEditor())) return
  }
  const { source: movedSource, retainedAssets } = await moveFilePath(file.path, nextPath, assetScanRoot(file.path), store.documents)
  const document = store.documents.find(item => filePathKey(item.path) === filePathKey(file.path))
  let syncFailed = false
  try {
    if (editorOpen.value && filePathKey(editorDocumentPath.value) === sourceKey) {
      editorDocumentPath.value = nextPath
      if (movedSource !== null && !editorDirty.value) {
        editorOriginalSource.value = movedSource
        editorSource.value = movedSource
        editorConflict.value = false
      }
    }
    if (document) await renameReaderDocument(document.id, nextPath, movedSource ?? undefined)
    if (filePathKey(filesystemTreeTarget.value) === filePathKey(file.path)) filesystemTreeTarget.value = nextPath
  } catch (error) {
    syncFailed = true
    console.error('移动文件后同步阅读记录失败', error)
  }
  await refreshFileTree()
  await refreshFilesystemDirectory(sourceDirectory)
  await refreshFilesystemDirectory(directory)
  const destination = filesystemNodeAt(directory)
  if (destination) await expandFilesystemTree(destination)
  const retainedNotice = retainedAssets ? `，原目录保留 ${retainedAssets} 个共享或无法清理的资源` : ''
  notify(`已移动到 ${directory}${retainedNotice}${syncFailed ? '，但阅读记录同步失败' : ''}`)
}

export async function duplicateFile(context: FileOperationsContext, file: FileTreeEntry, nextPath: string, name: string) {
  const {
    refreshFileTree, refreshFilesystemDirectory, fileDirectoryPath, notify,
  } = context
  await copyMarkdownPath(file.path, nextPath)
  await refreshFileTree()
  await refreshFilesystemDirectory(fileDirectoryPath(file.path))
  notify(`已创建副本 ${name}`)
}
