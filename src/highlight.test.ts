import { describe, expect, it } from 'vitest'
import { codeTokens, highlightCode, normalizeCodeLanguage } from './highlight'

describe('code highlighting aliases', () => {
  it('maps Typora language names to bundled Shiki grammars', async () => {
    expect(normalizeCodeLanguage('gas')).toBe('asm')
    expect(normalizeCodeLanguage('url')).toBe('hurl')
    expect(await highlightCode('mov rax, rbx', 'gas')).toContain('class="shiki ')
    expect(await highlightCode('GET https://example.com', 'url')).toContain('class="shiki ')
  })

  it.each([
    ['cpp', 'std::vector<int> values;', 'cpp'],
    ['js', 'const message = "你好";', 'javascript'],
    ['yml', 'name: sample', 'yaml'],
    ['jinja2', '{{ user.name }}', 'jinja'],
    ['jade', 'p Hello', 'pug'],
    ['kotlin', 'val message = "hello"', 'kotlin'],
  ])('loads and highlights %s on demand', async (language, source, canonical) => {
    expect(normalizeCodeLanguage(language)).toBe(canonical)
    const html = await highlightCode(source, language, 'light')
    expect(html).toContain('shiki github-light')
    expect(new Set(html.match(/color:#[0-9a-f]+/gi)).size).toBeGreaterThan(1)
  })

  it('escapes plain text and unrecognized language tags', async () => {
    expect(await highlightCode('<img>', 'text')).toBe('<pre><code>&lt;img&gt;</code></pre>')
    expect(await highlightCode('<img>', 'constructor')).toBe('<pre><code>&lt;img&gt;</code></pre>')
  })

  it('keeps very long blocks readable without allocating syntax tokens', async () => {
    const lines = ['echo "<first>"', ...Array.from({ length: 1332 }, () => 'echo link'), 'echo "<last>"']
    const code = lines.join('\n')
    expect(await highlightCode(code, 'bash')).toBe(
      `<pre><code>${code.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</code></pre>`,
    )
    expect(await codeTokens(code, 'bash')).toEqual([])
    expect(await highlightCode('echo small', 'bash')).toContain('class="shiki ')
  })
})

it('keeps a frequently reused code block during a long browsing session', async () => {
  const block = highlightCode('const keep = true', 'js')
  await block
  for (let i = 0; i < 160; i++) {
    await highlightCode('const item = ' + i, 'js')
    expect(highlightCode('const keep = true', 'js')).toBe(block)
  }
})

it('evicts large HTML results before reaching the entry count limit', async () => {
  const code = ('<'.repeat(1000) + '\n').repeat(20)
  const first = highlightCode(code)
  await first
  for (let i = 0; i < 55; i++) await highlightCode(code + i)
  expect(highlightCode(code)).not.toBe(first)
})
