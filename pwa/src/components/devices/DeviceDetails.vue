<script setup lang="ts">
import { ArrowDown, ArrowUp, Gauge, LoaderCircle } from '@lucide/vue'
import { computed } from 'vue'
import type { DeviceInfoEntry } from '../../device-info-store'
import { formatBytes, formatRelative } from '../../lib/format'
import type { Role } from '../../shared/nexa-server/protocol'
import {
  connectionLabel,
  DEVICE_KIND_LABELS,
  formatBitRate,
  formatByteRate,
  formatPercent,
  formatUptime,
  type DeviceKind,
} from '../../shared/device-info'

/**
 * What a device tells about itself, as in the app's settings (`DeviceDetails.vue`): the system (what, how
 * long up), the load (processor, memory, battery) and the network (ping, traffic now, the last speed
 * test). Empty values leave their line out; a device that doesn't answer shows why.
 */
const props = defineProps<{
  kind: DeviceKind
  /** A controller is a browser with this web app, a host Nexa on a computer. */
  role: Role
  entry: DeviceInfoEntry | undefined
  /** Online and reachable from here: else only what came last, marked as such. */
  live: boolean
  now: number
  /** A speed test of it runs now. */
  testing: boolean
  /** It may be asked for one from here. */
  canTest: boolean
  /** Why the last speed test failed. */
  testError: string | null
}>()
const emit = defineEmits<{ speedTest: [] }>()

const info = computed(() => props.entry?.info ?? null)
/** `uptime` and `online` were as long when the info came; they grew since. */
const since = computed(() => (props.entry ? Math.max(0, props.now - props.entry.at) : 0))

interface Meter {
  label: string
  /** Its bar, 0..1; null: none. */
  share: number | null
  text: string
  detail: string | null
  warn: boolean
}

const meters = computed<Meter[]>(() => {
  const i = info.value
  if (!i) return []
  const list: Meter[] = []
  if (i.cpu) {
    const cores = `${i.cpu.cores} ${i.cpu.cores === 1 ? 'Kern' : 'Kerne'}`
    // A browser tells its cores, never its load: a bar that stays empty would look like a reading to come.
    if (props.role === 'controller') list.push({ label: 'Prozessor', share: null, text: cores, detail: null, warn: false })
    else {
      const detail = [i.cpu.model, cores].filter(Boolean).join(' · ')
      list.push({ label: 'Prozessor', share: i.cpu.load ?? 0, text: i.cpu.load === null ? '…' : formatPercent(i.cpu.load), detail, warn: (i.cpu.load ?? 0) >= 0.9 })
    }
  }
  if (i.memory) {
    const share = i.memory.used / i.memory.total
    list.push({ label: 'Arbeitsspeicher', share, text: formatPercent(share), detail: `${formatBytes(i.memory.used)} von ${formatBytes(i.memory.total)}`, warn: share >= 0.9 })
  }
  if (i.battery) {
    const { level, charging } = i.battery
    list.push({ label: 'Akku', share: level, text: formatPercent(level), detail: charging ? 'Lädt' : 'Entlädt', warn: !charging && level < 0.2 })
  }
  return list
})

const system = computed(() => {
  const i = info.value
  const rows: { label: string; value: string }[] = [{ label: 'Gerät', value: DEVICE_KIND_LABELS[props.kind] }]
  if (i?.os) rows.push({ label: 'System', value: i.os })
  if (i?.version) rows.push({ label: props.role === 'controller' ? 'Web-App' : 'Nexa', value: i.version })
  if (props.live && i?.online != null) rows.push({ label: 'Online seit', value: formatUptime(i.online + since.value) })
  if (props.live && i?.uptime != null) rows.push({ label: 'Läuft seit', value: formatUptime(i.uptime + since.value) })
  return rows
})

const speed = computed(() => info.value?.net.speed ?? null)
</script>

<template>
  <div class="space-y-3 text-xs">
    <p v-if="entry?.error && live" class="text-destructive">{{ entry.error }}</p>
    <p v-else-if="!info && live" class="flex items-center gap-2 text-muted-foreground">
      <LoaderCircle class="size-3.5 animate-spin" aria-hidden="true" /> Fragt das Gerät …
    </p>
    <p v-else-if="!live" class="text-muted-foreground">
      {{ info ? 'Nicht verbunden. Zuletzt gemeldet:' : 'Nicht verbunden. Was das Gerät über sich sagt, steht hier, sobald es online ist.' }}
    </p>

    <div v-if="info" class="grid gap-x-6 gap-y-4 sm:grid-cols-2" :class="!live && 'opacity-60'">
      <dl class="flex flex-col gap-1.5">
        <div v-for="row in system" :key="row.label" class="flex min-w-0 justify-between gap-3">
          <dt class="shrink-0 text-muted-foreground">{{ row.label }}</dt>
          <dd class="truncate text-right select-text" :title="row.value">{{ row.value }}</dd>
        </div>
      </dl>

      <div v-if="meters.length" class="flex flex-col gap-2.5">
        <div v-for="meter in meters" :key="meter.label" class="flex flex-col gap-1">
          <div class="flex justify-between gap-3">
            <span class="text-muted-foreground">{{ meter.label }}</span>
            <span class="truncate tabular-nums" :class="meter.warn && 'text-warning'">{{ meter.text }}</span>
          </div>
          <template v-if="meter.share !== null">
            <div
              class="h-1 overflow-hidden rounded-full bg-muted"
              role="meter"
              :aria-label="meter.label"
              :aria-valuenow="Math.round(meter.share * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div
                class="h-full rounded-full transition-[width] duration-500"
                :class="meter.warn ? 'bg-warning' : 'bg-primary'"
                :style="{ width: `${Math.round(meter.share * 100)}%` }"
              />
            </div>
            <span v-if="meter.detail" class="truncate text-muted-foreground select-text" :title="meter.detail">{{ meter.detail }}</span>
          </template>
        </div>
      </div>

      <dl class="flex flex-col gap-1.5">
        <div v-if="connectionLabel(info.net.type)" class="flex justify-between gap-3">
          <dt class="text-muted-foreground">Verbindung</dt>
          <dd>{{ connectionLabel(info.net.type) }}</dd>
        </div>
        <div v-if="info.net.ping !== null" class="flex justify-between gap-3">
          <dt class="text-muted-foreground">Ping zum Server</dt>
          <dd class="tabular-nums">{{ Math.round(info.net.ping) }} ms</dd>
        </div>
        <div v-if="live && (info.net.rx !== null || info.net.tx !== null)" class="flex justify-between gap-3">
          <dt class="text-muted-foreground">Gerade</dt>
          <dd class="flex items-center gap-2 tabular-nums">
            <span v-if="info.net.rx !== null" class="inline-flex items-center gap-0.5" title="Empfangen, das ganze Gerät">
              <ArrowDown class="size-3 text-muted-foreground" aria-hidden="true" />{{ formatByteRate(info.net.rx) }}
            </span>
            <span v-if="info.net.tx !== null" class="inline-flex items-center gap-0.5" title="Gesendet, das ganze Gerät">
              <ArrowUp class="size-3 text-muted-foreground" aria-hidden="true" />{{ formatByteRate(info.net.tx) }}
            </span>
          </dd>
        </div>
        <div v-if="info.speedTest || speed" class="mt-1 flex flex-col gap-1 border-t border-border pt-2">
          <div class="flex min-h-7 items-center justify-between gap-3">
            <span class="text-muted-foreground">Speedtest</span>
            <button
              v-if="canTest && info.speedTest"
              type="button"
              class="-mr-2 flex h-7 items-center gap-1.5 rounded-md px-2 font-medium hover:bg-accent disabled:opacity-60"
              :disabled="testing"
              @click="emit('speedTest')"
            >
              <LoaderCircle v-if="testing" class="size-3.5 animate-spin" aria-hidden="true" />
              <Gauge v-else class="size-3.5" aria-hidden="true" />
              {{ testing ? 'Misst …' : speed ? 'Neu messen' : 'Messen' }}
            </button>
          </div>
          <template v-if="speed">
            <div class="flex items-center gap-3 tabular-nums">
              <span class="inline-flex items-center gap-0.5" title="Download">
                <ArrowDown class="size-3 text-muted-foreground" aria-hidden="true" />{{ formatBitRate(speed.down) }}
              </span>
              <span class="inline-flex items-center gap-0.5" title="Upload">
                <ArrowUp class="size-3 text-muted-foreground" aria-hidden="true" />{{ formatBitRate(speed.up) }}
              </span>
              <span class="text-muted-foreground" title="Latenz zum Testserver">{{ speed.latency }} ms</span>
            </div>
            <span class="text-muted-foreground">{{ formatRelative(speed.at, now) }}</span>
          </template>
          <span v-else-if="!testing" class="text-muted-foreground">Noch nicht gemessen.</span>
          <p v-if="testError && !testing" class="text-destructive">{{ testError }}</p>
        </div>
      </dl>
    </div>
  </div>
</template>
