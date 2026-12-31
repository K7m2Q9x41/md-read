import { expect, it } from 'vitest'
import { detectPdfHeadings, pdfTextLines, type PdfTextPage } from './pdfOutline'

function textItem(str: string, x: number, y: number, size = 11, fontName = 'body', hasEOL = true) {
  return { str, dir: 'ltr', transform: [size, 0, 0, size, x, y], width: str.length * size / 2, height: size, fontName, hasEOL }
}

function page(number: number, items: ReturnType<typeof textItem>[]): PdfTextPage {
  return { number, bottom: 0, height: 800, lines: pdfTextLines(items) }
}

const paragraph = 'This paragraph contains regular body text that should stay out of the outline.'
const body = () => Array.from({ length: 5 }, (_, index) => textItem(paragraph, 40, 650 - index * 14))

it('rejoins split titles and maps Chinese and decimal section numbers to clickable pages', () => {
  const pages = [
    page(1, [textItem('第一章', 40, 720, 22, 'title', false), textItem('阅读方法', 80, 720, 22, 'title'), ...body()]),
    page(2, [textItem('1.1 Start here', 40, 700, 16, 'title'), ...body()]),
  ]
  expect(detectPdfHeadings(pages).map(({ text, depth, regionId }) => ({ text, depth, regionId }))).toEqual([
    { text: '第一章 阅读方法', depth: 1, regionId: 'pdf-page-1-72000' },
    { text: '1.1 Start here', depth: 2, regionId: 'pdf-page-2-70000' },
  ])
})

it('detects font and spacing changes while skipping repeated running titles and the contents page', () => {
  const pages = [
    page(1, [textItem('目 录', 160, 730, 22), textItem('First section ........... 2', 40, 680, 16)]),
    ...[2, 3, 4].map(number => page(number, [
      textItem('Study guide', 40, 780, 18, 'header'),
      textItem(number === 2 ? 'Getting started' : number === 3 ? 'Planning the work' : 'Reviewing the result', 40, 704, 18, 'title'),
      ...body(),
      ...(number === 2 ? [textItem('Preparing your workspace', 40, 545, 11, 'bold'), textItem(paragraph, 40, 522)] : []),
      textItem(String(number), 260, 18),
    ])),
  ]
  expect(detectPdfHeadings(pages).map(item => item.text)).toEqual([
    'Getting started', 'Preparing your workspace', 'Planning the work', 'Reviewing the result',
  ])
})

it('keeps distinct numbered chapters and gives textless PDFs an empty outline', () => {
  const pages = [1, 2, 3].map(number => page(number, [textItem(`Chapter ${number}`, 40, 755, 20), ...body()]))
  expect(detectPdfHeadings(pages).map(item => item.text)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3'])
  expect(detectPdfHeadings([page(1, []), page(2, body())])).toEqual([])
})
