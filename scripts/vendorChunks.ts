import { deflateRawSync } from 'node:zlib'
import type { Plugin } from 'vite'

// These packages ship generated data inside JS. Compress only string literals,
// leaving their original parsers, lazy initialization and exports intact.
function packed(text: string) {
  const data = deflateRawSync(text, { level: 9 }).toString('base64')
  return `unpackGrammar("${data}")`
}

const decoder = `
import { inflateSync as inflateGrammar } from 'fflate'
function unpackGrammar(data) {
  return new TextDecoder().decode(inflateGrammar(Uint8Array.from(atob(data), c => c.charCodeAt(0))))
}
`

export const protocolId = '\0mermaid-language-protocol'

export function vendorChunks(): Plugin {
  let protocol: string
  return {
    name: 'moyue-vendor-chunks',
    apply: 'build',
    resolveId(id) {
      if (id === protocolId) return id
    },
    load(id) {
      if (id === protocolId) return protocol
    },
    transform(code, id) {
      if (/\/@shikijs\/langs\/dist\/(cpp|cpp-macro|emacs-lisp)\.mjs$/.test(id)) {
        const result = code.replace(/JSON\.parse\((".*")\)/, (_, value) =>
          `JSON.parse(${packed(JSON.parse(value))})`)
        if (result !== code) return { code: decoder + result, map: null }
      }

      if (!id.includes('/@mermaid-js/parser/dist/chunks/mermaid-parser.core/') || !code.includes('loadGrammarFromJson(`')) return

      // Mermaid prebundles its VS Code protocol dependencies before Langium.
      // Split at the upstream module boundary, independent of hashed filenames.
      const boundary = code.search(/^\/\/ .*\/node_modules\/langium\/lib\/index\.js\s*$/m)
      if (boundary < 0) return this.warn('Mermaid parser layout changed. Review the protocol split.')
      const prefix = code.slice(0, boundary)
      const names: string[] = []
      for (const statement of this.parse(prefix).body) {
        if (statement.type !== 'VariableDeclaration') continue
        for (const declaration of statement.declarations) {
          if (declaration.id.type === 'Identifier') names.push(declaration.id.name)
        }
      }
      protocol = prefix + '\nexport { ' + names.join(', ') + ' }'
      const parser = code.slice(boundary).replace(/loadGrammarFromJson\((`(?:[^`\\]|\\.)*`)\)/g, (match, literal) => {
        const statement = this.parse(literal).body[0]
        if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'TemplateLiteral') return match
        const { expressions, quasis } = statement.expression
        const json = quasis[0].value.cooked
        if (expressions.length || !json) return match
        return `loadGrammarFromJson(${packed(json)})`
      })
      return { code: `import { ${names.join(', ')} } from ${JSON.stringify(protocolId)}\n` + decoder + parser, map: null }
    },
  }
}
