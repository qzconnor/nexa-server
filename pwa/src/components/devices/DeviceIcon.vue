<script setup lang="ts">
import { Globe, Laptop, Monitor, Smartphone, Tablet } from '@lucide/vue'
import { computed } from 'vue'
import { DEVICE_KIND_LABELS, type DeviceKind } from '../../shared/device-info'

/** A device by what it is (PC, laptop, phone, tablet, browser), with a dot for whether it is online. */
const props = defineProps<{ kind: DeviceKind; online: boolean }>()

const ICONS = { desktop: Monitor, laptop: Laptop, phone: Smartphone, tablet: Tablet, browser: Globe } as const
const icon = computed(() => ICONS[props.kind])
</script>

<template>
  <span class="relative inline-flex size-5 shrink-0 text-muted-foreground" :aria-label="DEVICE_KIND_LABELS[kind]" role="img">
    <component :is="icon" class="size-full" aria-hidden="true" />
    <span
      class="absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-card"
      :class="online ? 'bg-success' : 'bg-muted-foreground/40'"
      aria-hidden="true"
    />
  </span>
</template>
