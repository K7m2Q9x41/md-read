import { markdownProcessor, markdownTableLineIndexes } from './markdown/processor'
import type { MdastNode } from './markdown/shared'
import { formatJson } from './formatJson'

export type ClipboardFormat = 'default' | 'baidu-netdisk-ai' | 'wechat-article'

export function isWordClipboardHtml(html: string) {
  return /<meta\b[^>]*\bMicrosoft Word\b|\bxmlns:w\s*=\s*["']urn:schemas-microsoft-com:office:word["']/i.test(html)
    || /\bclass\s*=\s*["']?\s*Mso(?:Normal|ListParagraph\w*|Title|Heading[1-6])\b|\bmso-list\s*:\s*l\d+\s+level\d+/i.test(html)
}

export function renderCodeBlock(source: string, language = 'plain') {
  const value = source.replace(/\r\n?/g, '\n').replace(/^\n|\n$/g, '')
  if (!value.trim()) return ''
  const fence = value.includes('```') ? '~~~' : '```'
  return `${fence}${language}\n${value}\n${fence}\n\n`
}

export function formatClipboardJson(text: string) {
  if (!/^\s*[\[{]/.test(text)) return ''
  const formatted = formatJson(text)
  return formatted === null ? '' : renderCodeBlock(formatted, 'json').trimEnd()
}

export function clipboardCodeCardLanguage(chrome: string, label: string): string {
  const language = label.trim().toLowerCase()
  if (!/^[●•·](?:\s*[●•·]){2}$/.test(chrome.trim())) return ''
  return /^(?:bash|sh|shell|zsh|fish|powershell|ps1|cmd|batch|javascript|js|typescript|ts|python|py|go|rust|java|json|yaml|toml|sql|html|css|xml|diff|text|plain|plaintext)$/.test(language) ? language : ''
}

export function readClipboardStep(line: string) {
  const match = line.trim().match(/^(?:(?:\\?\*){2})?([1-9]\d?)[ \t]*(?:\\?\*){2,8}([^*\\\n：:]{1,80}?)(?:\\?\*){0,8}[ \t]*([：:])(?:\\?\*){0,8}[ \t]*(\S[^\n]*)$/)
  if (!match?.[2].trim()) return null
  const [, number, label, colon, description] = match
  return { number: Number(number), content: `**${label.trim()}**${colon} ${description}` }
}

export function clipboardStepsMarkdown(items: NonNullable<ReturnType<typeof readClipboardStep>>[]) {
  return ['> [!STEPS]', '>', ...items.map(({ number, content }) => `> ${number}. ${content}`)].join('\n')
}

export function isLikelyProseBlock(value: string) {
  const text = value.replace(/\u00a0/g, ' ').trim()
  const lines = text.split(/\r?\n/).filter((line) => line.trim())
  if (lines.length < 2) return false
  const visibleCharacters = Array.from(text).filter((character) => !/\s/.test(character)).length
  const proseCharacters = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  const codeSignals = /[{}]|=>|<\/?[a-z][^>]*>|\b(?:const|let|function|import|select|from|class)\b/i.test(text)
  return proseCharacters >= 12 && proseCharacters / Math.max(visibleCharacters, 1) >= 0.35 && !codeSignals
}

export function stripDecorativeHeadingStars(value: string) {
  let fence = ''
  return value.split('\n').map((line) => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = ''
      return line
    }
    if (fence) return line
    return line
      .replace(/^((?:#{1,6}[ \t]*)?)\*{4}(?=\s*\d)/, '$1')
      .replace(/^( {0,3}(?:#{1,6}[ \t]+)?\*\*[^*\n]+\*\*)[ \t]*\*{4}$/, '$1')
      .replace(/^( {0,3}#{1,6}[ \t]+[^*\n]+?)[ \t]*\*{4}$/, '$1')
  }).join('\n')
}

export function normalizeMarkdown(value: string) {
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
  const result: string[] = []
  let inFence = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^(?:```|~~~)/.test(trimmed)) inFence = !inFence
    if (!inFence && !trimmed && result[result.length - 1] === '') continue
    result.push(line.replace(/[ \t]+$/g, ''))
  }
  return result.join('\n').trim()
}

export function repairSplitClipboardSteps(source: string) {
  const lines = source.split('\n')
  let fence = ''
  for (let index = 0; index < lines.length; index += 1) {
    const marker = lines[index].match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = ''
      continue
    }
    if (fence) continue
    const step = lines[index].match(/^([ \t]*)(?:[•◦▪·][ \t]*|(?:[-+*]|(\d+)[.)])[ \t]+)(第[一二三四五六七八九十百零\d]+步[^*：:\n]{0,48}[：:])[ \t]*\*\*$/)
    if (!step) continue
    const next = lines[index + 1] === '' ? index + 2 : index + 1
    const description = lines[next]?.match(/^[ \t]*\*\*(?!\*)(\S.*)$/)?.[1]
    if (!description || description.includes('**')) continue
    const [, indent, number, label] = step
    const prefix = number ? `${number}.` : '-'
    lines.splice(index, next - index + 1, `${indent}${prefix} **${label}** ${description}`)
  }
  return lines.join('\n')
}

export function isClipboardImageLink(label: string, target: string) {
  const imageLabel = /^(?:image|图片|图像|截图)(?:\s*\d+)?$/i.test(label.trim())
  if (!imageLabel) return false
  const value = target.trim().replace(/^<|>$/g, '')
  return /\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(value) || /(?:^|[./_-])(?:img|image|preview)(?:[./?_-]|$)/i.test(value)
}

export function promoteClipboardImageLinks(value: string) {
  return value.split('\n').map((line) => line.replace(/^(\s*)\[([^\]\n]+)\]\((<[^>\n]+>|[^)\n]+)\)(\s*)$/, (match, indent: string, label: string, target: string, trailing: string) => {
    return isClipboardImageLink(label, target) ? `${indent}![${label}](${target})${trailing}` : match
  })).join('\n')
}

export function stripAccidentalClipboardIndent(value: string) {
  const lines = value.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').split('\n')
  const contentLines = lines.filter((line) => line.trim())
  if (!contentLines.length || lines.some((line) => /^\s*(?:```|~~~)/.test(line))) return value

  const indentation = contentLines.map((line) => line.match(/^[ \t]*/)?.[0].length ?? 0)
  const commonIndent = Math.min(...indentation)
  const proseLines = contentLines.filter((line) => /[\u3400-\u9fff]/.test(line)).length
  if (commonIndent < 4 || proseLines < Math.ceil(contentLines.length / 2)) return value

  return lines.map((line) => line.slice(Math.min(commonIndent, line.match(/^[ \t]*/)?.[0].length ?? 0))).join('\n')
}

function isArticleSectionHeading(value: string) {
  const heading = value.replace(/^(?:\*\*|__)|(?:\*\*|__)$/g, '').trim()
  const compact = heading.replace(/\s+/g, '')
  return /^[\u3400-\u9fffA-Za-z0-9+&·“”"（）()、\s]{2,16}(?:层|阶段|方向|机制|部分|设计)[：:]\S{4,}/.test(heading)
    || (compact.length >= 10 && /[：:]|(?:收入|玩家|方向|方案|原则|判断|优势|结果|问题|目标|逻辑|盘子|收费站)$/.test(heading))
}

function mergeAdjacentArticleHeadingSpans(value: string) {
  return value.replace(/\*\*([^*\n]+)\*\*(\s*)\*\*([^*\n]+)\*\*/g, (match, first, gap, second) => {
    const combined = `**${first}${gap}${second}**`
    return isArticleSectionHeading(combined) ? combined : match
  })
}

export function normalizeArticleSections(value: string) {
  let inFence = false
  const lines = value.split('\n')
  const tableLines = markdownTableLineIndexes(value)
  const result: string[] = []
  const imageCaptionStart = /^!\[.*\]\(.*\)\\$/
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence
      result.push(line)
      continue
    }
    if (inFence || !trimmed || tableLines.has(index)) {
      result.push(line)
      continue
    }
    if (imageCaptionStart.test(trimmed) || (imageCaptionStart.test(result[result.length - 1] ?? '') && /^\*.+\*$/.test(trimmed))) {
      result.push(line)
      continue
    }

    // Existing Markdown list items already have a hierarchy. Rewriting bold
    // spans inside them as section headings breaks nested lists and links.
    // Explicit headings and quoted blocks also need to keep their line structure.
    if (/^(?:[ \t]{2,}|\s*(?:>|#{1,6}\s+|[-+*]\s+|\d+[.)]\s+))/.test(line)) {
      result.push(line)
      continue
    }

    const candidateLine = mergeAdjacentArticleHeadingSpans(line)
    const strongHeading = Array.from(candidateLine.matchAll(/(?:\*\*|__)([^\n]+?)(?:\*\*|__)/g)).find((match) => match[0].trim() === candidateLine.trim() || isArticleSectionHeading(match[0]))
    if (strongHeading) {
      const before = candidateLine.slice(0, strongHeading.index).trim()
      const heading = strongHeading[0].trim()
      const after = candidateLine.slice(strongHeading.index + strongHeading[0].length).trim()
      if (before) result.push(before, '')
      if (!before && !after) result.push('')
      result.push(heading)
      if (after) result.push('', after)
      if (!before && !after) result.push('')
      continue
    }
    if (isArticleSectionHeading(trimmed)) result.push('', line.trim(), '')
    else result.push(line)
  }
  return normalizeMarkdown(result.join('\n'))
}

export function normalizeTimestampedHeadings(value: string) {
  let inFence = false
  const tableLines = markdownTableLineIndexes(value)
  return value.split('\n').map((line, index) => {
    const trimmed = line.trim()
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence
      return line
    }
    if (inFence || tableLines.has(index) || /^(?:>|#{1,6}\s+)/.test(trimmed)) return line
    const match = trimmed.match(/^(.+?)\s+(\d{1,2}:\d{2}(?::\d{2})?)$/)
    const title = match?.[1]?.trim() ?? ''
    if (!match || !title || title.length > 48 || !/[\u3400-\u9fff]/.test(title) || /[。！？!?]$/.test(title)) return line
    return `**${title} ${match[2]}**`
  }).join('\n')
}

export function formatPastedText(value: string) {
  const source = repairSplitClipboardSteps(normalizeMarkdown(stripAccidentalClipboardIndent(value)))
  return normalizeTimestampedHeadings(normalizeArticleSections(stripDecorativeHeadingStars(source)))
    .replace(/^([ \t]*)[•◦▪][ \t]+/gm, '$1- ')
    .replace(/^([ \t]*)(\d+)[.)][ \t]+/gm, '$1$2. ')
}

export function normalizeMixedOrderedListSource(value: string): { source: string; converted: number } {
  const source = value.replace(/\r\n?/g, '\n')
  if (!/^[ \t]*[-+*][ \t]+\d+[.)][ \t]+/m.test(source)) return { source, converted: 0 }
  const lines = source.split('\n')
  const result: string[] = []
  let converted = 0
  let index = 0
  while (index < lines.length) {
    const first = matchMixedOrderedListLine(lines[index] ?? '')
    if (!first || first.kind !== 'mixed') {
      result.push(lines[index] ?? '')
      index += 1
      continue
    }
    const group: Array<{ indent: string; number: number; content: string; kind: 'mixed' | 'ordered' }> = []
    let cursor = index
    while (cursor < lines.length) {
      const match = matchMixedOrderedListLine(lines[cursor] ?? '')
      if (match && match.indent === first.indent) {
        group.push(match)
        cursor += 1
        continue
      }
      if (lines[cursor]?.trim() === '' && group.length) {
        cursor += 1
        continue
      }
      break
    }
    if (group.length < 2 || !group.some((line) => line.kind === 'mixed')) {
      result.push(...lines.slice(index, cursor))
    } else {
      const start = group[0]?.number || 1
      let itemIndex = 0
      result.push(...lines.slice(index, cursor).map((line) => {
        const match = matchMixedOrderedListLine(line)
        if (!match || match.indent !== first.indent) return line
        const normalized = `${match.indent}${start + itemIndex}. ${match.content}`
        itemIndex += 1
        return normalized
      }))
      converted += group.length
    }
    index = cursor
  }
  return { source: result.join('\n'), converted }
}

function matchMixedOrderedListLine(line: string): { indent: string; number: number; content: string; kind: 'mixed' | 'ordered' } | null {
  const mixed = line.match(/^([ \t]*)[-+*][ \t]+(\d+)[.)][ \t]+(.+)$/)
  if (mixed) return { indent: mixed[1], number: Number(mixed[2]), content: mixed[3], kind: 'mixed' }
  const ordered = line.match(/^([ \t]*)(\d+)[.)][ \t]+(.+)$/)
  if (ordered) return { indent: ordered[1], number: Number(ordered[2]), content: ordered[3], kind: 'ordered' }
  return null
}

export function suggestPastedMarkdownName(source: string) {
  const heading = source.match(/^\s*#{1,6}\s+(.+)$/m)?.[1]
  const firstBlock = source.split(/\n\s*\n/).find((block) => block.trim()) ?? ''
  const candidate = heading ?? firstBlock
  const firstSentence = candidate.split(/[。！？!?]/)[0] || candidate
  const name = firstSentence
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[\*_~`>#]/g, '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  return Array.from(name || '未命名粘贴').slice(0, 32).join('')
}

export function formatClipboardImage(dataUrl: string, alt = '剪贴板图片') {
  const value = dataUrl.trim()
  return value ? `![${alt}](${value})` : ''
}

export function repairWechatLinks(source: string) {
  const gaps: [number, number][] = []
  const mapPosition = (position: number) => gaps.reduce((mapped, [from, to]) =>
    mapped - Math.max(0, Math.min(position, to) - from), position)
  const split = /(\]\(https?:\/\/mp\.weixin\.qq\.com\/s\?__)[ \t]*\r?\n\s*(?=biz=[^\s)]+\))/g
  if (!split.test(source)) return { source, count: 0, mapPosition }
  const code: [number, number][] = []
  function collect(node: MdastNode) {
    if (node.type === 'code' || node.type === 'inlineCode') {
      code.push([node.position!.start!.offset!, node.position!.end!.offset!])
    }
    node.children?.forEach(collect)
  }
  collect(markdownProcessor.parse(source) as unknown as MdastNode)
  const repaired = source.replace(split, (match, prefix, offset) => {
    if (code.some(([start, end]) => start <= offset && offset < end)) return match
    gaps.push([offset + prefix.length, offset + match.length])
    return prefix
  })
  return { source: repaired, count: gaps.length, mapPosition }
}
