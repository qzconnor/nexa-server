<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'
import { computed } from 'vue'
import { chatState, groupState, type GroupSignal } from '../../chat-state'
import { host } from '../../host'
import type { SessionMeta } from '../../shared/types'

/**
 * What the chats of a folded separator, project or folder do, with the marks of a chat's row: the
 * spinner while one works, a dot for what wants a look. Open, the rows show it themselves.
 */
const props = defineProps<{ chats: readonly SessionMeta[] }>()

const state = computed(() => groupState(props.chats.map((meta) => chatState(meta, host.runtime(meta.id)))))

const SIGNALS: Record<GroupSignal, { class: string; label: string }> = {
  waiting: { class: 'bg-warning', label: 'Ein Chat wartet auf eine Antwort' },
  error: { class: 'bg-destructive', label: 'Ein Chat ist fehlgeschlagen' },
  unread: { class: 'bg-primary', label: 'Neue Antworten' },
}
</script>

<template>
  <span v-if="state.running || state.signal" class="flex shrink-0 items-center gap-1.5">
    <LoaderCircle v-if="state.running" class="size-3.5 animate-spin text-primary" aria-label="Ein Chat arbeitet" />
    <span v-if="state.signal" role="img" :aria-label="SIGNALS[state.signal].label" class="size-2 rounded-full" :class="SIGNALS[state.signal].class" />
  </span>
</template>
