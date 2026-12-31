<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { AnnotationEditorType, AnnotationMode, GlobalWorkerOptions, PasswordResponses, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { EventBus, FindState, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'
import 'pdfjs-dist/legacy/web/pdf_viewer.css'
import { readLocalPdf } from '../fileService'
import type { HeadingItem } from '../types'
import { detectPdfHeadings, pdfTextLines, type GeneratedPdfOutline, type PdfTextPage } from '../pdfOutline'
import { createWorker, PSM } from 'tesseract.js'

const props = defineProps<{
  tabId: string
  source: string | File
  name: string
  position: { page: number; scale: string }
  generatedOutline?: GeneratedPdfOutline
}>()
const emit = defineEmits<{
  position: [id: string, position: { page: number; scale: string }]
  outline: [id: string, headings: HeadingItem[] | null, generated?: GeneratedPdfOutline]
  detectingOutline: [id: string]
  ocrProgress: [id: string, completed: number, total: number]
}>()
type PdfOutlineNode = { title: string; dest: string | unknown[] | null; items: PdfOutlineNode[] }
const outlineDestinations = new Map<string, NonNullable<PdfOutlineNode['dest']>>()
const container = ref<HTMLDivElement>()
const searchInput = ref<HTMLInputElement>()
const page = ref(1)
const pageCount = ref(0)
const zoom = ref(180)
const ready = ref(false)
const error = ref('')
const pageError = ref('')
const password = ref('')
const passwordPrompt = ref('')
const passwordInput = ref<HTMLInputElement>()
const query = ref('')
const searchStatus = ref('')
const lifetime = new AbortController()
const eventBus = new EventBus()
const linkService = new PDFLinkService({ eventBus })
linkService.externalLinkEnabled = false
const findController = new PDFFindController({ eventBus, linkService })
let viewer: PDFViewer | undefined
let task: ReturnType<typeof getDocument> | undefined
let pdfDocument: PDFDocumentProxy | undefined
let submitPassword: ((value: string) => void) | undefined

function goToPage(event: Event) {
  const input = event.target as HTMLInputElement
  if (!viewer || !pageCount.value) return
  const target = input.valueAsNumber
  if (Number.isInteger(target)) viewer.currentPageNumber = Math.max(1, Math.min(pageCount.value, target))
  input.value = String(viewer.currentPageNumber)
}

function find(type = '', findPrevious = false) {
  if (!ready.value) return
  searchStatus.value = query.value.trim() ? '正在搜索…' : ''
  eventBus.dispatch('find', {
    source: searchInput.value,
    query: query.value.trim(),
    type,
    findPrevious,
    highlightAll: true,
  })
}

function focusSearch() {
  if (!ready.value) return
  searchInput.value?.focus()
  searchInput.value?.select()
}

function zoomBy(delta: number) {
  if (!ready.value) return
  if (delta > 0) viewer?.increaseScale()
  else viewer?.decreaseScale()
}

function outlineHeadings(nodes: PdfOutlineNode[] | null) {
  const headings: HeadingItem[] = []
  function visit(items: PdfOutlineNode[], depth: number) {
    for (const item of items) {
      const id = `bookmark-${headings.length}`
      if (item.dest !== null) outlineDestinations.set(id, item.dest)
      headings.push({ id, text: item.title.trim() || '未命名书签', depth, regionId: item.dest === null ? '' : id, sourceLineStart: 0 })
      visit(item.items, depth + 1)
    }
  }
  visit(nodes ?? [], 1)
  return headings
}

async function resolveDestinationPage(destination: NonNullable<PdfOutlineNode['dest']>) {
  if (!pdfDocument) return undefined
  let explicit: unknown[] | null | undefined
  try {
    explicit = typeof destination === 'string' ? await pdfDocument.getDestination(destination) : destination
  } catch (failure) {
    if (!lifetime.signal.aborted) console.warn('PDF named destination:', failure)
    return undefined
  }
  if (!Array.isArray(explicit) || !explicit.length) return undefined
  const reference = explicit[0]
  if (Number.isInteger(reference)) {
    const pageNumber = Number(reference) + 1
    return pageNumber >= 1 && pageNumber <= pdfDocument.numPages ? { explicit, pageNumber } : undefined
  }
  if (!reference || typeof reference !== 'object' || !('num' in reference) || !('gen' in reference)) return undefined
  try {
    const pageNumber = await pdfDocument.getPageIndex(reference as { num: number; gen: number }) + 1
    return pageNumber >= 1 && pageNumber <= pdfDocument.numPages ? { explicit, pageNumber } : undefined
  } catch (failure) {
    if (!lifetime.signal.aborted) console.warn('PDF page reference:', failure)
    return undefined
  }
}

async function jumpToBookmark(id: string) {
  const generatedPage = /^pdf-page-(\d+)(?:-(\d+))?$/.exec(id)
  if (generatedPage) {
    const pageNumber = Number(generatedPage[1])
    const offset = generatedPage[2] === undefined ? undefined : Number(generatedPage[2]) / 100
    if (!offset || !pdfDocument) {
      linkService.goToPage(pageNumber)
      return
    }
    const pdfPage = await pdfDocument.getPage(pageNumber)
    const [, bottom, , top] = pdfPage.view
    const y = Math.min(top, Math.max(bottom, bottom + offset))
    await linkService.goToDestination([pageNumber - 1, { name: 'XYZ' }, null, y, null])
    return
  }
  const destination = outlineDestinations.get(id)
  if (destination === undefined) return
  const target = await resolveDestinationPage(destination)
  if (!target) {
    if (!lifetime.signal.aborted) console.warn('PDF bookmark has no valid page:', destination)
    return
  }
  await linkService.goToDestination(target.explicit)
  // PDF.js may reject a malformed zoom/position tuple after resolving the page.
  // The page fallback keeps the outline useful even when only the page reference is valid.
  if (viewer && viewer.currentPageNumber !== target.pageNumber) viewer.currentPageNumber = target.pageNumber
}

async function readTextPages(pdf: PDFDocumentProxy, signal: AbortSignal) {
  const pages: PdfTextPage[] = []
  const batchSize = 4
  for (let first = 1; first <= pdf.numPages && !signal.aborted; first += batchSize) {
    const numbers = Array.from({ length: Math.min(batchSize, pdf.numPages - first + 1) }, (_, index) => first + index)
    const batch = await Promise.all(numbers.map(async number => {
      const pdfPage = await pdf.getPage(number)
      const { items } = await pdfPage.getTextContent()
      const [, bottom, , top] = pdfPage.view
      return { number, bottom, height: top - bottom, lines: pdfTextLines(items) }
    }))
    pages.push(...batch)
  }
  return signal.aborted ? undefined : pages
}

async function generateOcrOutline(pdf: PDFDocumentProxy, signal: AbortSignal, assets: string) {
  const worker = await createWorker('chi_sim', 1, {
    workerPath: assets + 'ocr/worker.min.js',
    corePath: assets + 'ocr/core',
    langPath: assets + 'ocr',
    workerBlobURL: false,
    gzip: true,
    logger: () => {},
  })
  const pages: PdfTextPage[] = []
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
    })
    for (let number = 1; number <= pdf.numPages && !signal.aborted; number += 1) {
      const pdfPage = await pdf.getPage(number)
      const baseViewport = pdfPage.getViewport({ scale: 1 })
      const scale = Math.min(2.4, Math.max(1.5, 1800 / baseViewport.width))
      const viewport = pdfPage.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('浏览器无法创建 OCR 画布')
      await pdfPage.render({ canvas, canvasContext: context, viewport }).promise
      const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
      const blocks = (result.data as {
        blocks?: Array<{ paragraphs?: Array<{ lines?: Array<{ text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }> }> }>
      }).blocks ?? []
      const lines = blocks.flatMap(block => block.paragraphs?.flatMap(paragraph => paragraph.lines ?? []) ?? [])
      const [, bottom, , top] = pdfPage.view
      const height = top - bottom
      pages.push({
        number,
        bottom,
        height,
        lines: lines
          .filter(line => line.confidence >= 35 && line.text.trim())
          .map(line => ({
            text: line.text.trim(),
            x: line.bbox.x0 / scale,
            y: bottom + (viewport.height - line.bbox.y1) / scale,
            size: Math.max(8, line.bbox.y1 - line.bbox.y0) / scale,
            font: 'ocr',
          }))
          .sort((left, right) => right.y - left.y || left.x - right.x),
      })
      canvas.width = 0
      canvas.height = 0
      emit('ocrProgress', props.tabId, number, pdf.numPages)
    }
    return signal.aborted ? undefined : detectPdfHeadings(pages)
  } finally {
    await worker.terminate()
  }
}

defineExpose({ focusSearch, zoomBy, jumpToBookmark })

function unlock() {
  const value = password.value
  if (!value || !submitPassword) return
  password.value = ''
  passwordPrompt.value = ''
  submitPassword(value)
  submitPassword = undefined
}

onMounted(async () => {
  const { signal } = lifetime
  const assets = `${import.meta.env.BASE_URL}pdfjs/`
  try {
    const file = await readLocalPdf(props.source)
    if (signal.aborted) return
    GlobalWorkerOptions.workerSrc = workerUrl
    const viewerOptions = {
      container: container.value!,
      eventBus,
      linkService,
      findController,
      abortSignal: signal,
      annotationMode: AnnotationMode.ENABLE,
      annotationEditorMode: AnnotationEditorType.DISABLE,
      enableAutoLinking: false,
      enablePermissions: true,
      enableHWA: true,
      maxCanvasPixels: 2 ** 26,
      imageResourcesPath: assets + 'images/',
    }
    viewer = new PDFViewer(viewerOptions)
    linkService.setViewer(viewer)
    eventBus.on('pagesinit', () => {
      if (!viewer) return
      viewer.currentScaleValue = props.position.scale
      viewer.currentPageNumber = Math.min(props.position.page, pageCount.value)
      ready.value = true
    }, { signal })
    eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => { page.value = pageNumber; pageError.value = '' }, { signal })
    eventBus.on('scalechanging', ({ scale }: { scale: number }) => { zoom.value = Math.round(scale * 100) }, { signal })
    eventBus.on('pagerendered', ({ error: failure, pageNumber }: { error?: unknown; pageNumber: number }) => {
      if (failure && pageNumber === page.value) pageError.value = `第 ${pageNumber} 页渲染失败`
    }, { signal })
    const showMatches = ({ matchesCount, state, rawQuery }: {
      matchesCount: { current: number; total: number }
      state?: number
      rawQuery?: string
    }) => {
      const term = query.value.trim()
      if (!term || (rawQuery != null && rawQuery !== term)) return
      if (state === FindState.NOT_FOUND) searchStatus.value = '无匹配'
      else if (matchesCount.total) searchStatus.value = `${matchesCount.current} / ${matchesCount.total}`
    }
    eventBus.on('updatefindmatchescount', showMatches, { signal })
    eventBus.on('updatefindcontrolstate', showMatches, { signal })

    task = getDocument({
      data: file.bytes,
      cMapUrl: assets + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: assets + 'standard_fonts/',
      wasmUrl: assets + 'wasm/',
      iccUrl: assets + 'iccs/',
    })
    task.onPassword = async (update: (value: string) => void, reason: number) => {
      if (signal.aborted) return
      submitPassword = update
      passwordPrompt.value = reason === PasswordResponses.INCORRECT_PASSWORD ? '密码错误，请重试' : '请输入 PDF 打开密码'
      await nextTick()
      passwordInput.value?.focus()
    }
    const pdf = await task.promise
    if (signal.aborted) return
    pdfDocument = pdf
    pageCount.value = pdf.numPages
    linkService.setDocument(pdf)
    viewer.setDocument(pdf)
    await viewer.firstPagePromise
    try {
      const outline = await pdf.getOutline()
      if (signal.aborted) return
      if (outline?.length) {
        emit('outline', props.tabId, outlineHeadings(outline))
      } else {
        const fingerprint = pdf.fingerprints.join(':')
        const cached = props.generatedOutline
        if (cached?.fingerprint === fingerprint) {
          emit('outline', props.tabId, cached.headings, cached)
        } else {
          const textPages = await readTextPages(pdf, signal)
          if (!textPages) return
          const headings = detectPdfHeadings(textPages)
          if (textPages.some(page => page.lines.length)) {
            emit('outline', props.tabId, headings, { fingerprint, headings })
          } else {
            emit('detectingOutline', props.tabId)
            emit('ocrProgress', props.tabId, 0, pdf.numPages)
            const ocrHeadings = await generateOcrOutline(pdf, signal, assets)
            if (ocrHeadings) emit('outline', props.tabId, ocrHeadings, { fingerprint, headings: ocrHeadings })
          }
        }
      }
    } catch (failure) {
      if (!signal.aborted) {
        console.warn('PDF outline:', failure)
        emit('outline', props.tabId, null)
      }
    }
  } catch (failure) {
    if (signal.aborted) return
    console.error('PDF reader:', failure)
    error.value = '无法打开此 PDF。请确认文件完整后重试。'
    ready.value = false
    emit('outline', props.tabId, null)
  }
})

onBeforeUnmount(() => {
  if (ready.value && viewer) emit('position', props.tabId, { page: viewer.currentPageNumber, scale: viewer.currentScaleValue })
  // PDF.js accepts null to detach the current document.
  const resettable = viewer as { setDocument(document: PDFDocumentProxy | null): void } | undefined
  resettable?.setDocument(null)
  linkService.setDocument(null)
  lifetime.abort()
  pdfDocument = undefined
  void task?.destroy().catch(failure => console.warn('PDF reader cleanup:', failure))
})
</script>

<template>
  <section class="moyue-pdf reader-column" role="tabpanel" :aria-label="name">
    <div class="pdf-tools" role="group" aria-label="PDF 阅读工具">
      <div class="pdf-tool-group">
        <button type="button" aria-label="上一页" :disabled="!ready || page <= 1" @click="viewer?.previousPage()">‹</button>
        <input type="number" aria-label="页码" min="1" :max="pageCount" :value="page" :disabled="!ready" @change="goToPage" @keydown.enter.prevent="goToPage" />
        <span>/ {{ pageCount || '…' }}</span>
        <button type="button" aria-label="下一页" :disabled="!ready || page >= pageCount" @click="viewer?.nextPage()">›</button>
      </div>
      <div class="pdf-tool-group">
        <button type="button" aria-label="缩小" :disabled="!ready" @click="viewer?.decreaseScale()">−</button>
        <span class="pdf-zoom">{{ zoom }}%</span>
        <button type="button" aria-label="放大" :disabled="!ready" @click="viewer?.increaseScale()">+</button>
        <button type="button" :disabled="!ready" @click="viewer && (viewer.currentScaleValue = 'page-width')">适合宽度</button>
      </div>
      <form class="pdf-tool-group pdf-search" role="search" aria-label="搜索 PDF 正文" @submit.prevent="find('again')">
        <input ref="searchInput" v-model="query" type="search" aria-label="搜索 PDF 正文" placeholder="搜索正文" :disabled="!ready" @input="find()" @keydown.shift.enter.prevent="find('again', true)" />
        <span class="pdf-matches" aria-live="polite">{{ searchStatus }}</span>
        <button type="button" aria-label="上一个匹配" :disabled="!ready || !query.trim()" @click="find('again', true)">↑</button>
        <button type="submit" aria-label="下一个匹配" :disabled="!ready || !query.trim()">↓</button>
      </form>
    </div>
    <div class="pdf-stage">
      <div ref="container" class="pdf-scroll" role="region" aria-label="PDF 页面" tabindex="0"><div class="pdfViewer"></div></div>
      <div v-if="error" class="pdf-status" role="alert">{{ error }}</div>
      <form v-else-if="passwordPrompt" class="pdf-status pdf-password" @submit.prevent="unlock">
        <label for="moyue-pdf-password">{{ passwordPrompt }}</label>
        <input id="moyue-pdf-password" ref="passwordInput" v-model="password" type="password" autocomplete="off" required />
        <button type="submit">打开</button>
      </form>
      <div v-else-if="!ready" class="pdf-status" role="status">正在打开 PDF…</div>
      <div v-else-if="pageError" class="pdf-status pdf-page-error" role="alert">{{ pageError }}</div>
    </div>
  </section>
</template>

<style scoped>
.moyue-pdf {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--surface, #fff);
  color: var(--ink, #1d2a29);
  font: 13px var(--ui-font, system-ui);
}
.pdf-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border, #cad2d1);
}
.pdf-tools { flex-wrap: wrap; }
.pdf-tool-group { display: flex; align-items: center; gap: 6px; }
.pdf-search { margin-inline-start: auto; }
.pdf-zoom, .pdf-matches { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
.moyue-pdf :is(button, input) {
  min-height: 30px;
  border: 1px solid var(--border, #cad2d1);
  border-radius: 5px;
  background: var(--surface, #fff);
  color: inherit;
  font: inherit;
}
.moyue-pdf button { padding: 0 8px; cursor: pointer; }
.moyue-pdf button:disabled { cursor: default; opacity: .45; }
.moyue-pdf button:hover:not(:disabled) { background: var(--accent-soft, #e7f1ee); }
.moyue-pdf input { padding: 0 6px; }
.moyue-pdf input[type="number"] { width: 60px; }
.moyue-pdf input[type="search"] { width: clamp(110px, 20vw, 220px); }
.pdf-stage { position: relative; flex: 1; min-height: 0; background: var(--paper, #e6ebea); }
.pdf-scroll { position: absolute; inset: 0; overflow: auto; }
.pdfViewer { padding-top: 12px; }
.pdf-status { position: absolute; inset: 0; display: grid; place-content: center; padding: 20px; text-align: center; }
.pdf-password { gap: 10px; }
.pdf-page-error { inset: auto 12px 12px; border-radius: 6px; background: var(--surface, #fff); pointer-events: none; }
</style>
