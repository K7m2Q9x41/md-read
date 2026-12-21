// Run after the production build. Vitest uses source modules without the build transforms.
import assert from 'node:assert/strict'
import { readdirSync, statSync } from 'node:fs'
import { Window } from 'happy-dom'
import { bundledLanguagesBase } from 'shiki/langs'

const assets = new URL('../dist/assets/', import.meta.url)
const scripts = readdirSync(assets).filter(file => file.endsWith('.js'))
const load = name => {
  const file = scripts.find(file => file.startsWith(name + '-'))
  assert.ok(file, `Missing production chunk ${name}`)
  return import(new URL(file, assets))
}

for (const script of scripts) {
  const bytes = statSync(new URL(script, assets)).size
  assert.ok(bytes <= 500_000, `${script} exceeds 500 kB (${bytes} bytes)`)
}

const browser = new Window({
  url: 'http://localhost/',
  settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true },
})
try {
  for (const key of [
    'window', 'document', 'location', 'self', 'HTMLElement', 'Element', 'SVGElement', 'Node',
    'DOMParser', 'XMLSerializer', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame',
    'cancelAnimationFrame', 'localStorage', 'sessionStorage', 'CSS',
  ]) globalThis[key] = browser[key]

  for (const language of ['cpp', 'emacs-lisp']) {
    const original = await bundledLanguagesBase[language]()
    assert.deepEqual((await load(language)).default, original.default)
  }

  const math = Object.values(await load('mathRenderer')).find(value => value?.renderMath)
  const formula = String.raw`\int_0^1 \frac{x^2}{\sqrt{2}}\,dx`
  assert.match(math.renderMath(formula, true), /<svg/)
  assert.match(math.renderMathMl(formula, true), /<mfrac/)

  const mermaid = Object.values(await load('mermaid.core')).find(value => value?.default?.initialize).default
  mermaid.initialize({ startOnLoad: false })
  for (const [source, type] of [
    ['flowchart TD\n A-->B', 'flowchart-v2'],
    ['pie\n "one": 1', 'pie'],
    ['cynefin-beta\n clear\n   "Example"', 'cynefin'],
  ]) assert.equal((await mermaid.parse(source)).diagramType, type)

  console.log(`Checked ${scripts.length} JS chunks, Shiki grammars, MathJax output and Mermaid parsing.`)
} finally {
  await browser.happyDOM.close()
}
