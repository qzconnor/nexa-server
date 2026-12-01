<script setup lang="ts">
import { File, Folder, LoaderCircle } from '@lucide/vue'
import { nextTick, useTemplateRef, watch } from 'vue'
import type { Suggestion } from '../../lib/composer-suggest'
import { baseName, parentPath } from '../../lib/file-tree'
import ProviderIcon from '../ProviderIcon.vue'

/**
 * The list over the composer that completes a file (`@`) or another chat (`#`) at the cursor, as the
 * app's ComposerSuggest.vue, in the glass of the panes over the composer (FloatingPane.vue). A tap takes
 * an entry without taking the focus from the field: the phone's keyboard stays up.
 */
const props = defineProps<{ kind: 'file' | 'chat'; items: Suggestion[]; active: number; loading?: boolean }>()
const emit = defineEmits<{ pick: [index: number]; hover: [index: number] }>()

const list = useTemplateRef<HTMLElement>('list')
/** The keys are only worth naming where there is a keyboard. */
const keys = !window.matchMedia('(pointer: coarse)').matches

watch(
  () => props.active,
  (index) => {
    void nextTick(() => list.value?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' }))
  },
)

const TITLES = { file: 'Dateien', chat: 'Chats' } as const
const EMPTY = { file: 'Keine passende Datei', chat: 'Kein passender Chat' } as const

function keyOf(item: Suggestion): string {
  if (item.type === 'chat') return `chat:${item.chat.id}`
  return item.type === 'file' ? item.path : item.option.name
}
</script>

<template>
  <!-- The shadow on a wrapper: the pane's clip (bar-round) would cut it off. -->
  <div class="floating" @mousedown.prevent>
    <div class="suggest-pane glass bar-round pane-edge flex max-h-[min(20rem,40dvh)] flex-col border border-foreground/10 p-1.5">
      <div class="flex items-center gap-2 px-2.5 pt-1 pb-1.5 text-xs text-muted-foreground">
        <span class="font-medium">{{ TITLES[kind] }}</span>
        <LoaderCircle v-if="loading" class="size-3 animate-spin" />
        <span v-if="keys" class="ml-auto">↑↓ wählen · Tab übernehmen · Esc schließen</span>
      </div>
      <div ref="list" role="listbox" :aria-label="TITLES[kind]" class="min-h-0 overflow-y-auto overscroll-contain">
        <p v-if="!items.length" class="px-2.5 py-2 text-[0.85rem] text-muted-foreground">
          {{ loading ? 'Wird geladen …' : EMPTY[kind] }}
        </p>
        <div
          v-for="(item, index) in items"
          :key="keyOf(item)"
          role="option"
          :aria-selected="index === active"
          :data-index="index"
          class="menu-row cursor-pointer"
          :class="index === active && 'bg-foreground/10'"
          @mousemove="index !== active && emit('hover', index)"
          @click="emit('pick', index)"
        >
          <template v-if="item.type === 'chat'">
            <ProviderIcon :provider="item.chat.provider" />
            <span class="min-w-0 flex-1 truncate">
              <span class="font-medium">{{ item.chat.title }}</span>
              <span v-if="item.chat.project" class="ml-2 text-[0.8rem] text-muted-foreground">{{ item.chat.project }}</span>
            </span>
          </template>
          <template v-else-if="item.type === 'file'">
            <component :is="item.dir ? Folder : File" class="menu-icon" />
            <span class="min-w-0 flex-1 truncate">
              <span class="font-medium">{{ baseName(item.path) }}{{ item.dir ? '/' : '' }}</span>
              <span v-if="parentPath(item.path)" class="ml-2 text-[0.8rem] text-muted-foreground">{{ parentPath(item.path) }}</span>
            </span>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* As frosted as the panes over the composer: the chat beneath mustn't read through. */
.suggest-pane {
  -webkit-backdrop-filter: blur(20px) saturate(160%);
  backdrop-filter: blur(20px) saturate(160%);
}
</style>
