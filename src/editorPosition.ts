import type { ReaderRegion } from './types'

const positionsKey = 'moyue:writing-positions'
type WritingPosition = { path: string; offset: number; top: number; length: number; anchor: number; margin: number }

function recentPositions(): WritingPosition[] {
  try {
    const data = JSON.parse(localStorage.getItem(positionsKey) ?? '[]')
    return Array.isArray(data) ? data.filter(p => typeof p?.path === 'string' &&
      [p.offset, p.length, p.anchor].every(n => Number.isSafeInteger(n) && n >= 0) &&
      p.anchor <= p.length && Number.isFinite(p.margin) &&
      Number.isFinite(p.top) && p.top >= 0) : []
  } catch { return [] }
}

export function writingPosition(path: string, length: number) {
  const saved = recentPositions().find(p => p.path === path)
  if (!saved) return
  return { offset: Math.min(saved.offset, length), viewport: saved.length === length ? saved : undefined }
}

export function rememberWritingPosition(position: WritingPosition) {
  try {
    const others = recentPositions().filter(p => p.path !== position.path)
    localStorage.setItem(positionsKey, JSON.stringify([position, ...others.slice(0, 59)]))
  } catch { /* Disabled or full storage must never prevent closing a draft. */ }
}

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
