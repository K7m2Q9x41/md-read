import { expect, it } from 'vitest'
import { advance, contour } from './liquidMotion'

it('retains instantaneous position and momentum when a click reverses travel', () => {
  const moving = advance({ position: 20, velocity: 0 }, 150, .065, .235)
  expect(moving.velocity).toBeGreaterThan(0)
  const reversal = advance(moving, 20, 0, .34)
  expect(reversal.position).toBeCloseTo(moving.position)
  expect(reversal.velocity).toBeCloseTo(moving.velocity)
  expect(advance(reversal, 20, .005, .34).position).toBeGreaterThan(moving.position)
  expect(advance(reversal, 20, .12, .34).velocity).toBeLessThan(0)
})

it('keeps the spring trajectory independent of refresh rate', () => {
  const start = { position: 10, velocity: -300 }
  const afterFrame = advance(start, 110, 1 / 120, .34)
  const second = advance(afterFrame, 110, 1 / 120, .34)
  const single = advance(start, 110, 1 / 60, .34)
  expect(second.position).toBeCloseTo(single.position)
  expect(second.velocity).toBeCloseTo(single.velocity)
})

it('turns the waist with the direction of the tab strip', () => {
  expect(contour(120, 40, false, 1)).toContain('60 12.4')
  expect(contour(40, 120, true, 1)).toContain('12.4 60')
  expect(contour(120, 40, false, 0)).toBe('none')
})
