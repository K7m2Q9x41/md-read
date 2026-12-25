import { syntaxTree } from '@codemirror/language'
import { Decoration, ViewPlugin, type EditorView } from '@codemirror/view'

// A pause breaks a typing streak, but never wakes the controls on its own.
export function writingStreak() {
  let first = 0
  let last = -Infinity
  let quiet = false
  return {
    type(now: number) {
      if (now - last > 1200) first = now
      last = now
      quiet ||= now - first >= 2000
      return quiet
    },
    reset() {
      last = -Infinity
      quiet = false
    },
  }
}

const paragraphLine = Decoration.line({ class: 'writing-paragraph' })
function visibleParagraph(view: EditorView) {
  const { state, viewport } = view
  const { head, empty } = state.selection.main
  if (!empty || head < viewport.from || head > viewport.to) return Decoration.none
  const line = state.doc.lineAt(head)
  let paragraph = syntaxTree(state).resolveInner(head, head === line.from ? 1 : -1)
  while (paragraph.name !== 'Paragraph') {
    if (!paragraph.parent) return Decoration.none
    paragraph = paragraph.parent
  }
  const first = state.doc.lineAt(Math.max(viewport.from, paragraph.from)).number
  const last = state.doc.lineAt(Math.min(viewport.to, paragraph.to)).number
  const marks = []
  for (let n = first; n <= last; n++) marks.push(paragraphLine.range(state.doc.line(n).from))
  return Decoration.set(marks)
}

export const paragraphFocus = ViewPlugin.define(view => ({
  decorations: visibleParagraph(view),
  update(update) {
    if (update.docChanged || update.viewportChanged || update.selectionSet || syntaxTree(update.state) !== syntaxTree(update.startState)) {
      this.decorations = visibleParagraph(update.view)
    }
  },
}), { decorations: plugin => plugin.decorations })
