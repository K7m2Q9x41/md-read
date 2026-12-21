import { markdownProcessor } from './processor'
import type { MdastNode } from './shared'

export function inlineImages(source: string) {
  const images: { url: string; alt: string; from: number; to: number }[] = []
  function visit(node: MdastNode) {
    const from = node.position?.start?.offset
    const to = node.position?.end?.offset
    if (node.type === 'image' && node.url && from !== undefined && to !== undefined) {
      images.push({ url: node.url, alt: node.alt ?? '', from, to })
    }
    node.children?.forEach(visit)
  }
  visit(markdownProcessor.parse(source) as unknown as MdastNode)
  return images
}
