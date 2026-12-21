import { importMarkdownAsset, uploadMarkdownImage, downloadMarkdownImages, organizeMarkdownAssets, readMarkdownExportAssets, exportDocumentWithPandoc, type PandocExportFormat, saveBinaryExportFile, saveExportFile } from './fileService'
import { promptAppText } from './appDialog'
import { nextTick } from 'vue'
import { normalizeLatexDelimiters } from './markdown/fragment'
import type { EditorOperationsContext, EditorInput, EditorInputTarget } from './App.vue'
import type { ReaderDocument } from './types'

export async function importMedia(context: EditorOperationsContext, document: ReaderDocument, kind: 'image' | 'video', comparisonInput: EditorInput | undefined, target: EditorInputTarget | undefined) {
  const {
    advancedSettings, lastMediaAction, editorSource, notify, insertEditorMedia,
  } = context
  const url = await importMarkdownAsset(document.path, kind, kind === 'image' && advancedSettings.value.relativeImagePathPrefix)
  if (!url) return
  if (!comparisonInput) lastMediaAction.value = { source: editorSource.value, path: url }
  const videoOptions = kind === 'video'
    ? await promptAppText({ title: '视频封面/字幕（可选）', description: '可填写 poster、track 和 lang 参数；留空也可继续。', inputLabel: '参数', defaultValue: 'poster=封面.jpg;track=字幕.vtt;lang=zh-CN', confirmLabel: '插入' })
    : ''
  const videoTitle = (videoOptions ?? '').trim().replace(/["\r\n]/g, '')
  if (comparisonInput && !target?.unchanged()) { notify('编辑位置已变化，媒体文件已导入，请重新插入'); return }
  insertEditorMedia(kind, url, videoTitle, comparisonInput)
  notify(kind === 'image' ? '图片已导入并插入' : '视频已导入并插入')
}

export async function uploadImage(context: EditorOperationsContext) {
  const {
    advancedSettings, lastMediaAction, editorSource, insertEditorMedia, notify,
  } = context
  const url = await uploadMarkdownImage(advancedSettings.value.picListEndpoint, advancedSettings.value.picListKey)
  if (!url) return
  lastMediaAction.value = { source: editorSource.value, path: null }
  insertEditorMedia('image', url)
  notify('图片已通过 PicList 上传并插入')
}

export async function downloadImages(context: EditorOperationsContext, document: ReaderDocument) {
  const {
    editorSource, advancedSettings, notify, lastMediaAction, imageDownloadPendingSave,
    editorMode, mountRichEditor,
  } = context
  if (context.editorDocumentId.value !== document.id) return
  const previous = editorSource.value
  const result = await downloadMarkdownImages(document.path, previous, advancedSettings.value.relativeImagePathPrefix)
  if (context.editorDocumentId.value !== document.id || editorSource.value !== previous) {
    notify('草稿已变化，未替换图片链接')
    return
  }
  if (!result.count) { notify('没有需要下载的远程图片'); return }
  lastMediaAction.value = { source: previous, path: null }
  editorSource.value = result.source
  imageDownloadPendingSave.value = true
  if (editorMode.value === 'rich') void nextTick(mountRichEditor)
  notify(`已下载 ${result.count} 张图片到 .moyue-assets，请保存文档`)
}

export async function organizeMedia(context: EditorOperationsContext, document: ReaderDocument) {
  const {
    editorSource, advancedSettings, notify, editorMode, mountRichEditor,
  } = context
  if (context.editorDocumentId.value !== document.id) return
  const previous = editorSource.value
  const result = await organizeMarkdownAssets(document.path, previous, advancedSettings.value.relativeImagePathPrefix)
  if (context.editorDocumentId.value !== document.id || editorSource.value !== previous) {
    notify('草稿已变化，请检查整理后的媒体链接')
    return
  }
  if (!result.count) {
    notify('没有需要移动的本地图片或视频')
    return
  }
  editorSource.value = result.source
  if (editorMode.value === 'rich') void nextTick(mountRichEditor)
  notify(`已整理 ${result.count} 个媒体文件，请保存文档`)
}

export async function exportFile(context: EditorOperationsContext, document: ReaderDocument, format: 'markdown' | 'html' | 'html-clean' | 'image' | PandocExportFormat) {
  const {
    isTauriRuntime, exportAppContext, store, advancedSettings, renderDocumentPng,
    exportHtmlSource, notify,
  } = context
  let path: string | null = null
  if (isTauriRuntime() && ['docx', 'latex', 'odt', 'rtf', 'mediawiki'].includes(format)) {
    const [{ prepareExportDiagrams }, { embedExportImages, rasterizeExportImages }, { createExportCss }] =
      await Promise.all([import('./exportDiagrams'), import('./exportImages'), import('./exportPresentation')])
    let source = await prepareExportDiagrams(normalizeLatexDelimiters(document.source), exportAppContext)
    if (format === 'docx' || format === 'latex') source = embedExportImages(source, await rasterizeExportImages(await readMarkdownExportAssets(document.path, source), true))
    path = await exportDocumentWithPandoc(source, document.title || '文档', format as PandocExportFormat, document.path, { css: createExportCss(store.activeTheme, store.readerSettings), referenceDocx: advancedSettings.value.referenceDocx, chapterDepth: advancedSettings.value.epubChapterDepth, title: document.title })
  } else if (format === 'docx' || format === 'epub') {
    const { prepareExportDiagrams } = await import('./exportDiagrams')
    const source = await prepareExportDiagrams(document.source, exportAppContext)
    const assets = await readMarkdownExportAssets(document.path, source)
    const [{ createDocx, createEpub }, { createExportCss }] = await Promise.all([import('./exportService'), import('./exportPresentation')])
    const bytes = format === 'docx' ? createDocx(document.title, source, assets) : createEpub(document.title, source, assets, { chapterDepth: advancedSettings.value.epubChapterDepth, css: createExportCss(store.activeTheme, store.readerSettings) })
    path = await saveBinaryExportFile(bytes, document.title || '文档', format, format === 'docx' ? 'Word 文档' : 'EPUB 电子书', format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/epub+zip')
  } else if (format === 'image') {
    path = await saveBinaryExportFile(await renderDocumentPng(document), document.title || '文档', 'png', 'PNG 长图', 'image/png')
  } else if (format === 'odt' || format === 'rtf' || format === 'mediawiki') {
    throw new Error('此格式需要桌面端和 Pandoc')
  } else {
    const extension = format === 'html' || format === 'html-clean' ? 'html' : format === 'latex' ? 'tex' : 'md'
    const source = format === 'html' || format === 'html-clean' ? await exportHtmlSource(document, format === 'html') : format === 'latex' ? (await import('./exportService')).createLatex(document.title, document.source) : document.source
    path = await saveExportFile(source, document.title || '文档', extension, format === 'latex' ? 'LaTeX' : extension.toUpperCase())
  }
  if (path) notify(`已导出：${path}`)
}
