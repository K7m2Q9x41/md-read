import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import githubDark from 'shiki/dist/themes/github-dark.mjs'
import githubLight from 'shiki/dist/themes/github-light.mjs'
import { codeLanguageLoader, normalizeCodeLanguage } from './codeLanguages'
import { canHighlightCode, plainCodeHtml } from './codeDisplay'
import type { ThemeManifest } from './types'

export { normalizeCodeLanguage } from './codeLanguages'

const themes = { light: 'github-light', dark: 'github-dark' } as const
let highlighterPromise: ReturnType<typeof createHighlighterCore> | undefined
const languagePromises = new Map<string, Promise<void>>()
// A token carries two theme variants. Bound both the number of retained
// blocks and their estimated cost; pending work is charged for its key.
function highlightCache<T>(budget: number, cost: (result: T) => number) {
  const entries = new Map<string, { task: Promise<T>; weight: number }>()
  let total = 0
  function remove(key: string) {
    const entry = entries.get(key)
    if (!entry) return
    total -= entry.weight
    entries.delete(key)
  }
  function trim() {
    while (entries.size > 128 || total > budget) remove(entries.keys().next().value!)
  }
  return (key: string, render: () => Promise<T>) => {
    const hit = entries.get(key)
    if (hit) {
      entries.delete(key)
      entries.set(key, hit)
      return hit.task
    }
    const entry = { task: render(), weight: key.length * 2 }
    entries.set(key, entry)
    total += entry.weight
    trim()
    entry.task.then(result => {
      if (entries.get(key) !== entry) return
      const extra = cost(result)
      if (extra + entry.weight > budget) return remove(key)
      total += extra
      entry.weight += extra
      trim()
    }, () => { if (entries.get(key) === entry) remove(key) })
    return entry.task
  }
}

const htmlCache = highlightCache<string>(6 * 1024 * 1024, html => html.length * 2)
const tokenCache = highlightCache<Awaited<ReturnType<typeof tokenize>>>(8 * 1024 * 1024,
  lines => lines.reduce((bytes, line) => bytes + 64 + line.length * 320, 0))

async function highlighterFor(language: string) {
  const loader = codeLanguageLoader(language)
  if (!loader) return
  const highlighter = await (highlighterPromise ??= createHighlighterCore({
    engine: createJavaScriptRegexEngine({ forgiving: true }),
    themes: [githubDark, githubLight],
  }))
  let pending = languagePromises.get(language)
  if (!pending) {
    pending = loader().then(({ default: grammar }) => highlighter.loadLanguage(grammar))
    languagePromises.set(language, pending)
  }
  await pending
  return highlighter
}

async function tokenize(code: string, lang: string) {
  try {
    const highlighter = await highlighterFor(lang)
    return highlighter?.codeToTokensWithThemes(code, { lang, themes }) ?? []
  } catch {
    return []
  }
}

export function codeTokens(code: string, language: string) {
  if (!canHighlightCode(code)) return Promise.resolve([])
  const lang = normalizeCodeLanguage(language)
  const key = `${lang}:${code}`
  return tokenCache(key, () => tokenize(code, lang))
}

export function highlightCode(code: string, language = 'text', mode: ThemeManifest['mode'] = 'dark'): Promise<string> {
  if (!canHighlightCode(code)) return Promise.resolve(plainCodeHtml(code))
  const lang = normalizeCodeLanguage(language)
  const theme = themes[mode === 'light' ? 'light' : 'dark']
  const key = `${theme}:${lang}:${code}`
  return htmlCache(key, async () => {
    try {
      const highlighter = await highlighterFor(lang)
      return highlighter?.codeToHtml(code, { lang, theme }) ?? plainCodeHtml(code)
    } catch {
      return plainCodeHtml(code)
    }
  })
}
