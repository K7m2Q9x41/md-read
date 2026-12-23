<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { advance, contour, lensMap } from './liquidMotion'

const props = defineProps<{ selected?: string | null; vertical?: boolean; reveal?: boolean }>()
const glass = ref<HTMLElement>()
const filterId = 'lens-' + useId()
let resize: ResizeObserver | undefined
let children: MutationObserver | undefined
let frame = 0
type Box = { x: number; y: number; w: number; h: number }
const at = (position: number) => ({ position, velocity: 0 })
let low = at(0)
let high = at(0)
let size = at(0)
let target: Box | undefined

function paint(box: Box, tension = 0, drift = 0) {
  const style = glass.value!.style
  const { x, y, w, h } = box
  const base = target ?? box
  // Scale around the center, keeping the press interaction centered too.
  style.translate = (x + (w - base.w) / 2) + 'px ' + (y + (h - base.h) / 2) + 'px'
  style.transform = box === base ? 'none' : 'scale(' + w / base.w + ', ' + h / base.h + ')'
  style.clipPath = contour(base.w, base.h, !!props.vertical, tension)
  style.setProperty('--drift', Math.round(drift * 30) + '%')
}

function align(animate = false) {
  const el = glass.value!
  const track = el.parentElement!
  const tab = track.querySelector<HTMLElement>(':scope > .active')
  if (!tab || !tab.offsetWidth || !tab.offsetHeight) {
    cancelAnimationFrame(frame)
    target = undefined
    el.classList.remove('moving')
    el.hidden = true
    return
  }
  el.hidden = false
  const end = { x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight }
  if (props.reveal && !props.vertical && track.scrollWidth > track.clientWidth) {
    const right = end.x + end.w + 3
    if (end.x - 3 < track.scrollLeft) track.scrollLeft = end.x - 3
    else if (right > track.scrollLeft + track.clientWidth) track.scrollLeft = right - track.clientWidth
  }
  const previous = target
  if (previous && previous.x === end.x && previous.y === end.y && previous.w === end.w && previous.h === end.h) return
  target = end
  cancelAnimationFrame(frame)
  const vertical = props.vertical
  const left = vertical ? end.y : end.x
  const length = vertical ? end.h : end.w
  const right = left + length
  const limit = Math.max(right, vertical ? track.scrollHeight : track.scrollWidth)
  el.style.width = end.w + 'px'
  el.style.height = end.h + 'px'
  const settle = () => {
    low = at(left)
    high = at(right)
    size = at(length)
    el.classList.remove('moving')
    paint(end)
  }
  if (!animate || !previous || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return settle()

  el.classList.add('moving')
  const distance = (left + right - low.position - high.position) / 2
  // Reduce the delay on long jumps so the lens never spans the whole strip.
  const lag = .105 * Math.min(1, 235 / Math.max(1, Math.abs(distance)))
  let last = performance.now()
  let t = 0
  const fromLow = low
  const fromHigh = high
  const fromSize = size
  const renderMotion = () => {
    const a = Math.max(0, Math.min(limit - 1, low.position))
    const b = Math.max(a + 1, Math.min(limit, high.position))
    const span = b - a
    const tension = Math.min(1, Math.max(0, span - size.position) / Math.max(10, size.position * .34))
    const drift = Math.tanh((low.velocity + high.velocity) / 1300)
    paint(vertical ? { ...end, y: a, h: span } : { ...end, x: a, w: span }, tension, drift)
  }
  // Compensate the new base size synchronously, even on a mid-flight reversal.
  renderMotion()
  const tick = (now: number) => {
    // Keep a slow content render from skipping the launch or the neck.
    t += Math.min(t === 0 ? 16 : 32, Math.max(0, now - last)) / 1000
    last = now
    if (t >= .52) return settle()
    low = advance(fromLow, left, t, .285 + (distance > 0 ? lag : 0))
    high = advance(fromHigh, right, t, .285 + (distance < 0 ? lag : 0))
    size = advance(fromSize, length, t, .33)
    if (Math.abs(low.position - left) < .12 && Math.abs(high.position - right) < .12 &&
        Math.abs(low.velocity) + Math.abs(high.velocity) < 9) return settle()
    renderMotion()
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}

watch(() => props.selected, () => align(true), { flush: 'post' })
onMounted(() => {
  const track = glass.value!.parentElement!
  align()
  if (typeof ResizeObserver === 'undefined') return
  resize = new ResizeObserver(() => align())
  function observeTabs() {
    resize!.disconnect()
    resize!.observe(track)
    for (const tab of track.children) if (tab !== glass.value) resize!.observe(tab)
  }
  observeTabs()
  children = new MutationObserver(observeTabs)
  children.observe(track, { childList: true })
})
onUnmounted(() => {
  cancelAnimationFrame(frame)
  resize?.disconnect()
  children?.disconnect()
})
</script>

<template>
  <span ref="glass" class="liquid-tab" aria-hidden="true" :style="{ '--lens': 'url(#' + filterId + ')' }">
    <svg width="0" height="0" style="position:absolute">
      <filter :id="filterId" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feImage :href="lensMap" preserveAspectRatio="none" result="lens" />
        <feDisplacementMap in="SourceGraphic" in2="lens" scale="9" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  </span>
</template>

<style>
.sliding-tabs.liquid-track {
  isolation: isolate;
  box-sizing: border-box;
  padding: 3px !important;
  border: 0 !important;
  border-radius: 999px !important;
  background: #e3e3e8 !important;
  box-shadow: inset 0 0 0 1px #00000008 !important;

}
.sliding-tabs.liquid-track.vertical {
  border-radius: 18px !important;
}
.liquid-track > button {
  border-radius: 999px !important;
}
.liquid-track > button:not(.active) {
  color: #565654 !important;
  background: transparent !important;
  box-shadow: none !important;
}
.liquid-track > button:enabled:not(.active):hover {
  background: #ffffff4d !important;
  color: #20242b !important;
}
.reader-display-switch.liquid-track > button {
  padding-inline: 10px !important;
}
.reader-tabbar .reader-tab-scroll > .liquid-tab {
  border-radius: 9px;
  background: #ffffffed;
  box-shadow: 0 1px 3px #00000012, inset 0 0 0 1px #00000014;
}
</style>

<style scoped>
.liquid-tab {
  position: absolute;
  inset: 0 auto auto 0;
  z-index: -1;
  pointer-events: none;
  border-radius: 999px;
  overflow: hidden;
  transition: scale 160ms ease-out;
  --rim: rgb(38 38 38 / 8%);
  background:
    radial-gradient(ellipse 54% 32% at 75% 100%, #ffffff50, transparent),
    linear-gradient(115deg, #ffffff26, transparent 36%, transparent 74%, #ffffff21),
    linear-gradient(180deg, #ffffffd9, #ffffffed);
  box-shadow:
    inset 0 0 0 1px var(--rim),
    inset 0 2px 1px #ffffffad,
    0 1px 3px #00000016;

}
.liquid-tab::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 65% 65% at 36% 0%, #ffffffa3, transparent 85%);
  translate: var(--drift, 0%) 0;
}
.liquid-tab.moving {
  will-change: transform, translate;

}
@supports (backdrop-filter: url(#lens)) {
  :is(.sliding-tabs, .reader-tab-scroll):active > .liquid-tab:not(.moving) { backdrop-filter: var(--lens) blur(2px) saturate(155%); }
}
:is(.sliding-tabs, .reader-tab-scroll):has(> :is(button:enabled, .reader-tab):active) > .liquid-tab {
  --rim: #ffffffed;
  scale: 1.025 1.07;
  transition-duration: 70ms;
}
@media (prefers-reduced-motion: reduce) {
  .liquid-tab { scale: none !important; transition: none; }
}
@media (forced-colors: active) {
  .liquid-tab { outline: 2px solid Highlight; outline-offset: -2px; }
}
</style>
