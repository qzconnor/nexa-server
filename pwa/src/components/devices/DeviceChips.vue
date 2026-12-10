<script setup lang="ts">
import { Activity, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, MemoryStick } from '@lucide/vue'
import { computed, type Component } from 'vue'
import { formatPercent, type DeviceInfo } from '../../shared/device-info'

/**
 * A device's load, battery and ping in a line of small figures, under its name in the settings, each with
 * what it means as its title. The thresholds are the app's (`DeviceChips.vue`).
 */
const props = defineProps<{ info: DeviceInfo }>()

interface Chip {
  key: string
  icon: Component
  text: string
  hint: string
  warn: boolean
}

function batteryIcon(level: number, charging: boolean): Component {
  if (charging) return BatteryCharging
  return level < 0.2 ? BatteryLow : level < 0.7 ? BatteryMedium : BatteryFull
}

const chips = computed<Chip[]>(() => {
  const { cpu, memory, battery, net } = props.info
  const list: Chip[] = []
  if (cpu?.load != null) {
    list.push({ key: 'cpu', icon: Cpu, text: formatPercent(cpu.load), hint: `Prozessor zu ${formatPercent(cpu.load)} ausgelastet`, warn: cpu.load >= 0.9 })
  }
  if (memory) {
    const share = memory.used / memory.total
    list.push({ key: 'memory', icon: MemoryStick, text: formatPercent(share), hint: `Arbeitsspeicher zu ${formatPercent(share)} belegt`, warn: share >= 0.9 })
  }
  if (battery) {
    list.push({
      key: 'battery',
      icon: batteryIcon(battery.level, battery.charging),
      text: formatPercent(battery.level),
      hint: `Akku ${formatPercent(battery.level)}${battery.charging ? ', lädt' : ''}`,
      warn: !battery.charging && battery.level < 0.2,
    })
  }
  if (net.ping !== null) {
    list.push({ key: 'ping', icon: Activity, text: `${Math.round(net.ping)} ms`, hint: `Ping zum Server: ${Math.round(net.ping)} ms`, warn: net.ping >= 300 })
  }
  return list
})
</script>

<template>
  <span v-if="chips.length" class="inline-flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
    <span v-for="chip in chips" :key="chip.key" class="inline-flex shrink-0 items-center gap-1" :class="chip.warn && 'text-warning'" :title="chip.hint">
      <component :is="chip.icon" class="size-3" aria-hidden="true" />
      <span class="sr-only">{{ chip.hint }}</span>
      <span aria-hidden="true">{{ chip.text }}</span>
    </span>
  </span>
</template>
