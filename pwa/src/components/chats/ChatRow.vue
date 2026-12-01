<script setup lang="ts">
import { Pin } from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { chatState } from '../../chat-state'
import { shortTime } from '../../format'
import { host } from '../../host'
import type { SessionMeta } from '../../shared/types'
import ChatMark from '../ChatMark.vue'

/**
 * A chat in the chats tab, like a messenger's row: its CLI's mark with what it does now, its title and
 * time, below where it works and its last words.
 */
const props = defineProps<{
  instance: string
  meta: SessionMeta
  /** Before its last words, e.g. its project; under its project the row needs none. */
  place?: string
}>()

const state = computed(() => chatState(props.meta, host.runtime(props.meta.id)))
const line = computed(() => [props.place, props.meta.preview].filter(Boolean).join(' · '))
</script>

<template>
  <RouterLink
    :to="`/chats/${instance}/${meta.id}`"
    class="flex items-center gap-3 rounded-[0.875rem] px-2.5 py-2.5 transition-colors hover:bg-foreground/5 active:bg-foreground/10"
  >
    <ChatMark :provider="meta.provider" :state="state" />
    <span class="min-w-0 flex-1">
      <span class="flex items-baseline gap-2">
        <span class="min-w-0 flex-1 truncate" :class="state === 'unread' ? 'font-semibold' : 'font-medium'">{{ meta.title }}</span>
        <Pin v-if="meta.pinned" class="size-3 shrink-0 self-center text-muted-foreground" aria-label="Angeheftet" />
        <span class="shrink-0 text-xs tabular-nums" :class="state === 'unread' ? 'text-primary' : 'text-muted-foreground'">
          {{ shortTime(meta.updatedAt) }}
        </span>
      </span>
      <span class="mt-0.5 flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-sm text-muted-foreground">{{ line || 'Noch keine Nachrichten' }}</span>
        <span v-if="state === 'unread'" class="size-2.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
      </span>
    </span>
  </RouterLink>
</template>
