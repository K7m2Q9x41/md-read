<script setup lang="ts" generic="T extends string">
import { computed, ref } from 'vue'
import LiquidTab from './LiquidTab.vue'
import AppIcon, { type AppIconName } from './AppIcon.vue'

const props = defineProps<{
  label: string
  selected: T
  group?: boolean
  compact?: boolean
  vertical?: boolean
  applied?: T
  items: readonly { value: T; label: string; count?: number; icon?: AppIconName; disabled?: boolean; title?: string; shortcut?: string }[]
}>()
const emit = defineEmits<{ select: [value: T] }>()
const focusable = computed(() => {
  const selected = props.items.find(item => item.value === props.selected)
  return selected && !selected.disabled ? selected.value : props.items.find(item => !item.disabled)?.value
})
const track = ref<HTMLDivElement>()
function navigate(event: KeyboardEvent) {
  if (event.altKey || event.metaKey || event.ctrlKey || !track.value) return
  const buttons = [...track.value.querySelectorAll('button')].filter(button => !button.disabled)
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  const count = buttons.length
  if (!count) return
  let next: number
  switch (event.key) {
    case (props.vertical ? 'ArrowUp' : 'ArrowLeft'): next = (index + count - 1) % count; break
    case (props.vertical ? 'ArrowDown' : 'ArrowRight'): next = (index + 1) % count; break
    case 'Home': next = 0; break
    case 'End': next = count - 1; break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
  buttons[next].focus()
  buttons[next].click()
}
</script>

<template>
  <div ref="track" class="sliding-tabs liquid-track" :class="{ compact, vertical }"
    :aria-orientation="vertical ? 'vertical' : undefined" :role="group ? 'group' : 'tablist'" :aria-label="label" @keydown="navigate">
    <LiquidTab reveal :selected="selected" :vertical="vertical" />
    <button v-for="item in items" :key="item.value" type="button" :role="group ? undefined : 'tab'"
      :class="{ active: selected === item.value }" :aria-selected="group ? undefined : selected === item.value"
      :aria-pressed="group ? selected === item.value : undefined"
      :tabindex="item.value === focusable ? 0 : -1"
      :disabled="item.disabled" :aria-keyshortcuts="item.shortcut" :title="item.title"
      :aria-current="applied === item.value ? 'true' : undefined" @click="emit('select', item.value)">
      <AppIcon v-if="item.icon" :name="item.icon" :size="14" />{{ item.label }}
      <b v-if="item.count !== undefined">{{ item.count }}</b>
    </button>
  </div>
</template>

<style scoped>
.sliding-tabs {
  display: inline-flex;
  position: relative;
}
.sliding-tabs.vertical { flex-direction: column; }
.sliding-tabs.vertical button { justify-content: flex-start; padding-block: 10px; }
.sliding-tabs button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 12px;
  white-space: nowrap;
  border-radius: 6px;
  background: transparent;
  color: #49525f;
  font: 500 13px var(--ui-font);
}
.sliding-tabs.compact button { min-height: 27px; gap: 4px; padding: 4px 7px; font-size: 12px; }
.sliding-tabs button b { color: inherit; font: 11px var(--mono); }
.sliding-tabs button:disabled { cursor: not-allowed; opacity: .45; }
.sliding-tabs button:is(:hover:not(:disabled), .active) { color: #20242b; background: transparent; }
/* Page-specific active backgrounds would cover the lens. */
.sliding-tabs > button.active {
  background: transparent !important;
  box-shadow: none !important;
  color: #20242b !important;
  font-weight: 650;
}
.sliding-tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sliding-tabs button[aria-current] { color: #263446; }
.sliding-tabs button[aria-current]::after {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
</style>
