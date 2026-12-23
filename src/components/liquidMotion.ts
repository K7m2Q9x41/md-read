type Motion = { position: number; velocity: number }

// Exact solution for an underdamped spring. Velocity is in px/s, including
// when a new destination interrupts an in-flight transition.
export function advance(from: Motion, goal: number, seconds: number, response: number): Motion {
  const omega = 2 * Math.PI / response
  const decay = .78 * omega
  const frequency = Math.sqrt(omega ** 2 - decay ** 2)
  const delta = from.position - goal
  const b = (from.velocity + decay * delta) / frequency
  const sin = Math.sin(frequency * seconds)
  const cos = Math.cos(frequency * seconds)
  const envelope = Math.exp(-decay * seconds)
  const offset = envelope * (delta * cos + b * sin)
  return {
    position: goal + offset,
    velocity: envelope * frequency * (b * cos - delta * sin) - decay * offset,
  }
}

// Draw in travel-axis coordinates. Each cubic meets the next horizontally
// at the waist so the two lobes stay connected even during a reversal.
export function contour(width: number, height: number, vertical: boolean, tension: number) {
  if (tension < .01) return 'none'
  const length = vertical ? height : width
  const depth = vertical ? width : height
  const r = Math.min(length * .24, depth / 2)
  const mid = length / 2
  const neck = depth * .31 * tension
  const pt = (x: number, y: number) => vertical ? y + ' ' + x : x + ' ' + y
  const corner = (x: number, y: number) => 'A ' + r + ' ' + r + ' 0 0 ' + (vertical ? 0 : 1) + ' ' + pt(x, y)
  const side = (y: number, inset: number, sign: number) => {
    const span = (mid - r) * sign
    return [
      'C', pt(mid - span * .58, y), pt(mid - span * .42, inset), pt(mid, inset),
      'S', pt(mid + span * .58, y), pt(mid + span, y),
    ].join(' ')
  }
  const path = [
    'M', pt(r, 0), side(0, neck, 1), corner(length, r),
    'L', pt(length, depth - r), corner(length - r, depth),
    side(depth, depth - neck, -1), corner(0, depth - r),
    'L', pt(0, r), corner(r, 0), 'Z',
  ]
  return 'path("' + path.join(' ') + '")'
}

// Red and green encode horizontal and vertical sampling offsets. The
// neutral center leaves the backdrop intact, with refraction at the rim.
export const lensMap = 'data:image/svg+xml,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">
  <defs>
    <linearGradient id="x">
      <stop stop-color="#ff0000"/><stop offset=".12" stop-color="#800000"/>
      <stop offset=".88" stop-color="#800000"/><stop offset="1" stop-color="#000"/>
    </linearGradient>
    <linearGradient id="y" x2="0" y2="1">
      <stop stop-color="#00ff00"/><stop offset=".3" stop-color="#008000"/>
      <stop offset=".7" stop-color="#008000"/><stop offset="1" stop-color="#000"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" fill="url(#x)"/>
  <rect width="100" height="100" fill="url(#y)" style="mix-blend-mode:screen"/>
</svg>`)
