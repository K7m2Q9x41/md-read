// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { paragraphFocus, writingStreak } from './editorImmersion'
import { mapDraftOffset, regionAtOffset } from './editorPosition'
import { parseMarkdown } from './parser'

it('requires sustained typing and stays quiet through a pause until explicitly reset', () => {
  const streak = writingStreak()
  expect([0, 1800, 2800, 3799, 3800, 15000].map(streak.type)).toEqual([false, false, false, false, true, true])
  streak.reset()
  expect(streak.type(15100)).toBe(false)
})

it('keeps all lines in a Markdown paragraph together and clears focus during selection', () => {
  const view = new EditorView({
    parent: document.body, doc: '第一行\n第二行有 **重点**\n\n下一段', extensions: [markdown(), paragraphFocus],
  })
  const focused = () => Array.from(view.dom.querySelectorAll('.writing-paragraph'), line => line.textContent)
  try {
    view.dispatch({ selection: { anchor: 12 } })
    expect(focused()).toEqual(['第一行', '第二行有 **重点**'])
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    expect(focused()).toEqual(['下一段'])
    view.dispatch({ selection: { anchor: 0, head: 5 } })
    expect(focused()).toEqual([])
  } finally { view.destroy() }
})

it('returns to the same paragraph when a draft adds text before the reading position', () => {
  const original = '第一段\n\n第二段'
  const draft = '新增\n\n' + original
  const doc = parseMarkdown('position.md', original)
  const offset = mapDraftOffset(draft, original, draft.indexOf('二'))
  expect(regionAtOffset(doc.regions, offset)?.textContent).toBe('第二段')
  expect(mapDraftOffset(original, draft, offset)).toBe(draft.indexOf('二'))
  expect(regionAtOffset(doc.regions, 100)?.textContent).toBe('第二段')
})
