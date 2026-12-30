import { autocompletion, type CompletionContext } from '@codemirror/autocomplete'
import { isolateHistory } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

export type InsertDialog = 'image' | 'table'

export function canInsertBlock(state: EditorState, pos: number) {
  if (state.readOnly || !state.selection.main.empty) return false
  for (const side of [-1, 1] as const) {
    let node = syntaxTree(state).resolveInner(pos, side)
    while (node.parent) {
      if (/^(FencedCode|CodeBlock|Table|HTMLBlock)$/.test(node.name)) return false
      node = node.parent
    }
  }
  return true
}

const blocks = [
  ['一级标题', '# ', '# '], ['二级标题', '## ', '## '],
  ['图片', '图片文件', 'image'], ['表格', '行与列', 'table'],
  ['代码块', '```', '```\n\n```'], ['引用', '>', '> '],
  ['待办事项', '- [ ]', '- [ ] '], ['无序列表', '-', '- '],
] as const

export function quickInsert(open: (kind: InsertDialog) => void) {
  function source({ state, pos, explicit, view }: CompletionContext) {
    const line = state.doc.lineAt(pos)
    if (pos !== line.to || !(line.text === '/' || (explicit && !line.length)) ||
        view?.compositionStarted || !canInsertBlock(state, pos)) return null
    return {
      from: line.from, filter: false as const,
      options: blocks.map(([label, detail, block]) => ({
        label, detail,
        apply(editor: EditorView) {
          if (editor.state.doc !== state.doc || editor.state.selection.main.head !== pos || editor.compositionStarted) return
          const dialog = block === 'image' || block === 'table'
          const insert = dialog ? '' : block
          editor.dispatch({
            changes: { from: line.from, to: pos, insert },
            selection: { anchor: line.from + (insert.includes('\n') ? 4 : insert.length) },
            userEvent: 'input.complete', annotations: isolateHistory.of('full'),
          })
          if (dialog) open(block)
        },
      })),
    }
  }
  return autocompletion({ override: [source], icons: false, activateOnTypingDelay: 45,
    interactionDelay: 0, defaultKeymap: false, maxRenderedOptions: blocks.length })
}
