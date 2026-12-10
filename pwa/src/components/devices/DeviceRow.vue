<script setup lang="ts">
import { ChevronRight, ShieldQuestion } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { LinkDevice } from '../../client/link-service'
import { deviceInfos, deviceKind, runSpeedTest, speedTesting } from '../../device-info-store'
import { issueText } from '../../format'
import { hosts } from '../../link'
import { formatRelative } from '../../lib/format'
import { DEVICE_KIND_LABELS, formatUptime } from '../../shared/device-info'
import { levelAllows } from '../../shared/remote'
import DeviceChips from './DeviceChips.vue'
import DeviceDetails from './DeviceDetails.vue'
import DeviceIcon from './DeviceIcon.vue'

/**
 * A device of the namespace in the settings, as in the app's (`DeviceRow.vue`): what it is and how it is
 * doing in a line, unfolded all it tells about itself. What it may do is set at the computers, not here.
 */
const props = defineProps<{
  device: LinkDevice
  /** This page is connected to the server. */
  linkOnline: boolean
  now: number
}>()

const open = ref(false)
const testError = ref<string | null>(null)

const kind = computed(() => deviceKind(props.device))
const entry = computed(() => deviceInfos.get(props.device.id))
/** It answers now: this device always, another while both are connected. */
const live = computed(() => props.device.self || (props.linkOnline && props.device.online && props.device.trusted))
const info = computed(() => (live.value ? (entry.value?.info ?? null) : null))
const issue = computed(() => (!props.device.self && !props.device.trusted && props.device.issue ? issueText(props.device.issue) : null))

/** A speed test runs on a computer that lets this device act there, not only read. */
const canTest = computed(() => {
  const host = hosts.get(props.device.id)?.info
  return live.value && !props.device.self && props.device.role === 'host' && !!host?.enabled && levelAllows(host.level, 'prompt')
})

const status = computed(() => {
  const d = props.device
  const online = info.value?.online
  // `now` ticks slower than infos come: one newer than it must not count back.
  const since = online != null && entry.value ? ` seit ${formatUptime(online + Math.max(0, props.now - entry.value.at))}` : ''
  if (d.self) return props.linkOnline ? `online${since}` : 'nicht verbunden'
  if (!props.linkOnline) return null
  if (d.online) return `online${since}`
  return d.lastSeen ? `zuletzt online ${formatRelative(d.lastSeen, props.now)}` : 'noch nie verbunden'
})

const subtitle = computed(() => [DEVICE_KIND_LABELS[kind.value], status.value].filter(Boolean).join(' · '))

async function speedTest(): Promise<void> {
  testError.value = null
  try {
    await runSpeedTest(props.device.id)
  } catch (error) {
    testError.value = `Speedtest fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`
  }
}
</script>

<template>
  <li>
    <button
      type="button"
      class="flex w-full items-center gap-3 px-4 py-3 text-left"
      :aria-expanded="open"
      :aria-label="`${device.name}: ${open ? 'Details ausblenden' : 'Details zeigen'}`"
      @click="open = !open"
    >
      <DeviceIcon :kind="kind" :online="live && (device.self ? linkOnline : device.online)" />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex min-w-0 items-center gap-2">
          <span class="truncate font-medium">{{ device.name }}</span>
          <span v-if="device.self" class="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Dieses Gerät</span>
          <span
            v-else-if="!device.trusted"
            class="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs text-warning"
            title="Hat noch nicht gezeigt, dass es zum Namespace gehört. Bis dahin tauschen die beiden Geräte nichts aus."
          >
            <ShieldQuestion class="size-3" aria-hidden="true" />
            Nicht bestätigt
          </span>
        </span>
        <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span class="truncate">{{ subtitle }}</span>
          <DeviceChips v-if="info" :info="info" />
        </span>
        <span v-if="issue" class="text-xs text-warning">{{ issue }}</span>
      </span>
      <ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform" :class="open && 'rotate-90'" aria-hidden="true" />
    </button>

    <div v-if="open" class="border-t border-border px-4 py-3">
      <DeviceDetails
        :kind="kind"
        :role="device.role"
        :entry="entry"
        :live="live"
        :now="now"
        :testing="speedTesting.has(device.id)"
        :can-test="canTest"
        :test-error="testError"
        @speed-test="speedTest"
      />
    </div>
  </li>
</template>
