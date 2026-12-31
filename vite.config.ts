import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { protocolId, vendorChunks } from './scripts/vendorChunks'

const sourceRoot = normalizePath(fileURLToPath(new URL('./src/', import.meta.url)))
const appEntry = sourceRoot + 'App.vue'

export default defineConfig({
  plugins: [
    vue(),
    vendorChunks(),
    viteStaticCopy({
      targets: [
        ...['cmaps', 'standard_fonts', 'wasm', 'iccs', 'web/images', 'LICENSE'].map(name => ({
          src: `node_modules/pdfjs-dist/${name}`,
          dest: 'pdfjs',
        })),
        {
          src: 'node_modules/tesseract.js/dist/worker.min.js',
          dest: 'pdfjs/ocr',
        },
        {
          src: 'node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
          dest: 'pdfjs/ocr',
        },
        ...[
          'tesseract-core.wasm.js',
          'tesseract-core-simd.wasm.js',
          'tesseract-core-lstm.wasm.js',
          'tesseract-core-simd-lstm.wasm.js',
          'tesseract-core-relaxedsimd.wasm.js',
          'tesseract-core-relaxedsimd-lstm.wasm.js',
        ].map(name => ({
          src: `node_modules/tesseract.js-core/${name}`,
          dest: 'pdfjs/ocr/core',
        })),
      ],
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id, { getModuleInfo }) {
          if (id === protocolId) return 'mermaid-protocol'
          // Follow static importers only. Lazy panels and their private dependencies
          // must stay out of the reader chunks, even when they share a directory.
          if (id.startsWith(sourceRoot) && !id.startsWith(appEntry) && /\.(vue|ts)(\?|$)/.test(id)) {
            const seen = new Set<string>()
            function usedByApp(module: string): boolean {
              if (module === appEntry) return true
              if (!module.startsWith(sourceRoot) || seen.has(module)) return false
              seen.add(module)
              return getModuleInfo(module)?.importers.some(usedByApp) ?? false
            }
            if (usedByApp(id)) return id.startsWith(sourceRoot + 'components/') ? 'reader-ui' : 'reader-core'
          }
          const pkg = id.split('/node_modules/').pop()
          if (!pkg || pkg === id) return
          if (pkg === 'pdfjs-dist/legacy/build/pdf.mjs') return 'pdf-engine'
          if (pkg === '@mathjax/mathjax-newcm-font/mjs/svg/normal.js') return 'math-glyphs'
          // Only leaf tables are independent. Font constructors refer back to the SVG renderer.
          if (pkg.startsWith('@mathjax/mathjax-newcm-font/mjs/svg/') && !getModuleInfo(id)?.importedIds.length) return 'math-symbols'
          if (pkg.startsWith('@mathjax/src/mjs/input/')) return 'math-tex'
          if (/^(d3-[^/]+|dagre-d3-es|roughjs|khroma|@iconify|marked|es-toolkit)\//.test(pkg)) return 'diagram-utils'
          if (/^ant-design-vue\/es\/(?:vc-)?slider\//.test(pkg)) return
          if (pkg.startsWith('@ant-design/')) return 'ant-icons'
          if (pkg.startsWith('ant-design-vue/')) return 'ant-ui'
          if (pkg.startsWith('dompurify/')) return 'html-sanitizer'
          if (pkg.startsWith('@tauri-apps/')) return 'desktop-api'
          if (/^@codemirror\/(state|view)\//.test(pkg)) return 'editor-core'
          // Keep the math HTML renderer (KaTeX) outside the synchronous parser.
          if (/^micromark(?:-(core|util|factory)-[^/]+|-extension-(gfm[^/]*|frontmatter))?\//.test(pkg)
            || /^(mdast-util-from-markdown|character-entities|decode-named-character-reference)\//.test(pkg)) {
            return 'markdown-parser'
          }
        }
      }
    }
  },
  // Micromark's browser decoder uses document.createElement, unavailable in Workers.
  resolve: { alias: {
    'decode-named-character-reference': createRequire(import.meta.url).resolve('decode-named-character-reference'),
  } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    headers: { 'Cache-Control': 'no-store' },
    watch: { ignored: ['**/src-tauri/**', '**/.cargo-task/**', '**/.rustup-task/**'] },
    warmup: { clientFiles: ['./src/main.ts', './src/App.vue', './src/styles.css'] }
  },
  test: {
    // Ant Design X imports Ant Design Vue's ESM files, which Vite must resolve for Node.
    server: { deps: { inline: ['ant-design-x-vue', 'ant-design-vue'] } }
  },
  optimizeDeps: { entries: ['./index.html'] },
  envPrefix: ['VITE_', 'TAURI_']
})
