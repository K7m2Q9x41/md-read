import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import type { HeadingItem } from './types'

type TextLine = { text: string; x: number; y: number; size: number; font: string }
export type PdfTextPage = { number: number; bottom: number; height: number; lines: TextLine[] }
export type GeneratedPdfOutline = { fingerprint: string; headings: HeadingItem[] }

export function pdfTextLines(items: TextContent['items']): TextLine[] {
  const lines: TextLine[] = []
  let line: TextLine | undefined
  let end = 0
  let fontWeight = 0
  function finishLine() {
    if (line?.text.trim()) lines.push({ ...line, text: line.text.trim() })
    line = undefined
  }
  for (const item of items) {
    if (!('str' in item)) continue
    const [a, b, c, d, x, y] = item.transform
    const size = Math.hypot(c, d)
    if (!(size > 0) || item.dir === 'ttb' || Math.abs(b) > Math.abs(a) * .25) {
      finishLine()
      continue
    }
    const text = item.str.replace(/\s+/g, ' ')
    if (line && (Math.abs(line.y - y) > Math.max(1, size * .22) || x < end - size || x > end + size * 3)) finishLine()
    if (text.trim()) {
      if (!line) {
        line = { text, x, y, size, font: item.fontName }
        fontWeight = text.trim().length
      } else {
        if (x - end > size * .16 && !line.text.endsWith(' ') && !text.startsWith(' ')) line.text += ' '
        line.text += text
        if (text.trim().length > fontWeight) {
          line.font = item.fontName
          line.size = size
          fontWeight = text.trim().length
        }
      }
    } else if (line && text && !line.text.endsWith(' ')) {
      line.text += ' '
    }
    end = x + item.width
    if (item.hasEOL) finishLine()
  }
  finishLine()
  return lines.sort((left, right) => right.y - left.y || left.x - right.x)
}

function bodyStyle(lines: readonly TextLine[]) {
  const sizes = new Map<number, number>()
  const fonts = new Map<string, number>()
  let characters = 0
  for (const line of lines) {
    const weight = Math.min(line.text.length, 100)
    const size = Math.round(line.size * 2) / 2
    sizes.set(size, (sizes.get(size) ?? 0) + weight)
    fonts.set(line.font, (fonts.get(line.font) ?? 0) + weight)
    characters += weight
  }
  return {
    size: [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0,
    font: [...fonts].sort((a, b) => b[1] - a[1])[0]?.[0],
    characters,
  }
}

const contentsTitle = /^(?:目\s*录|table of contents|contents)$/iu
const runningTitle = (text: string) => text.normalize('NFKC').toLowerCase()

function headingNumber(text: string): { depth: number; explicit: boolean } | undefined {
  const chapter = /^第\s*[\d零〇一二两三四五六七八九十百千]+\s*([篇部卷章节回])/u.exec(text)
  if (chapter) return { depth: chapter[1] === '节' ? 2 : 1, explicit: true }
  const english = /^(chapter|part|section|appendix)\s+(?:[A-Z]|[IVXLCDM]+|\d{1,3})(?=\b)/iu.exec(text)
  if (english) return { depth: english[1].toLowerCase() === 'section' ? 2 : 1, explicit: true }
  if (/^(?:摘要|引言|前言|绪论|结论|附录|致谢|参考文献|abstract|introduction|conclusions?|references)$/iu.test(text)) {
    return { depth: 1, explicit: true }
  }
  if (/^[（(][一二两三四五六七八九十百\d]+[）)]\s*\S/u.test(text)) return { depth: 2, explicit: false }
  if (/^[一二两三四五六七八九十百]+[、.]\s*\S/u.test(text)) return { depth: 1, explicit: false }
  const decimal = /^(\d{1,3}(?:\.\d{1,3}){0,4})(?:[、.)）:]\s*|\s+|(?=\p{Script=Han}))(?=[\p{L}])/u.exec(text)
  if (decimal) return { depth: decimal[1].split('.').length, explicit: false }
}

export function detectPdfHeadings(pages: readonly PdfTextPage[]): HeadingItem[] {
  const documentStyle = bodyStyle(pages.flatMap(page => page.lines))
  const running = new Map<string, number>()
  const nearEdge = (line: TextLine, page: PdfTextPage) => {
    const relativeY = (line.y - page.bottom) / page.height
    return relativeY < .10 || relativeY > .88
  }
  for (const page of pages) {
    const edgeTitles = new Set(page.lines.filter(line => nearEdge(line, page)).map(line => runningTitle(line.text)))
    for (const title of edgeTitles) running.set(title, (running.get(title) ?? 0) + 1)
  }
  const candidates = pages.flatMap(page => {
    if (page.lines.slice(0, 5).some(line => contentsTitle.test(line.text))) return []
    const local = bodyStyle(page.lines)
    const body = local.characters >= 180 && page.lines.length >= 5 ? local : documentStyle
    return page.lines.flatMap((line, index) => {
      const text = line.text.normalize('NFKC')
      if (text.length > 100 || !/\p{L}/u.test(text) || /[。！？；;.!?]$/u.test(text)
        || /(?:[.·．]{3,}|…+)\s*\d*$/u.test(text)
        || (nearEdge(line, page) && (running.get(runningTitle(line.text)) ?? 0) >= 3)) return []
      const number = headingNumber(text)
      const above = index === 0 ? 0 : page.lines[index - 1].y - line.y
      const below = index === page.lines.length - 1 ? 0 : line.y - page.lines[index + 1].y
      const separated = above >= body.size * 1.65 || below >= body.size * 1.65
      const larger = line.size >= body.size * 1.19 && line.size - body.size >= 2
      const distinctFont = line.font !== body.font && line.size >= body.size * .98
      const isolatedLabel = distinctFont && text.length <= 48 && above >= body.size * 1.8 && below >= body.size * 1.4 && !nearEdge(line, page)
      if (!number?.explicit && !(larger && (separated || index === 0)) && !isolatedLabel && !(number && (larger || separated || distinctFont))) return []
      return {
        page: page.number,
        offset: line.y - page.bottom,
        text: line.text,
        depth: number?.depth,
        ratio: line.size / body.size,
      }
    })
  })
  const levels: number[] = []
  for (const { ratio } of candidates.filter(item => item.depth === undefined).sort((a, b) => b.ratio - a.ratio)) {
    if (!levels.some(level => Math.abs(level - ratio) < .14)) levels.push(ratio)
  }
  return candidates.map(({ page, offset, text, depth, ratio }, index) => ({
    id: `auto-heading-${index}`,
    text,
    depth: Math.min(6, depth ?? (levels.findIndex(level => Math.abs(level - ratio) < .14) + 1)),
    // Keep the page and the baseline position so headings on the same PDF page
    // can still jump to their individual locations.
    regionId: `pdf-page-${page}-${Math.round(offset * 100)}`,
    sourceLineStart: 0,
  }))
}
