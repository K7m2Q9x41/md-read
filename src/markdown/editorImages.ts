import { inlineImages } from './inlineImages'
import { markdownMediaDestinations } from './mediaDestinations'
export { inlineImages }

export function editImageReferences(source: string, url: string, replacement?: string) {
  const images = inlineImages(source).filter(image => image.url === url)
  const ranges = replacement === undefined ? images : markdownMediaDestinations(source)
    .filter(dest => dest.url === url && images.some(image => dest.from >= image.from && dest.to <= image.to))
  for (const { from, to } of ranges.reverse()) {
    source = source.slice(0, from) + (replacement ?? '') + source.slice(to)
  }
  return source
}
