import type { ReaderRegion } from './types'

export function regionAtOffset(regions: readonly ReaderRegion[], offset: number) {
  return regions.find(region => region.sourceEnd >= offset) ?? regions.at(-1)
}

// Keep positions in the unchanged prefix and suffix when a draft differs from disk.
export function mapDraftOffset(from: string, to: string, offset: number) {
  if (from === to) return Math.min(offset, to.length)
  let start = 0
  while (start < offset && start < to.length && from[start] === to[start]) start++
  if (start === offset) return offset
  let end = from.length, target = to.length
  while (end > offset && target > start && from[end - 1] === to[target - 1]) { end--; target-- }
  return end === offset ? target : Math.min(target, offset)
}
