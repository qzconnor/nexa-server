<script setup lang="ts">
import { Folder, LoaderCircle } from '@lucide/vue'
import { computed, inject } from 'vue'
import { host } from '../../host'
import FloatingPane from '../FloatingPane.vue'
import { NEW_CHAT } from './new-chat'

/**
 * Where a new chat goes, in a pane under the search: the computer's projects, the one used last on top.
 * New projects come about on the computer (its folder dialog), not from here.
 */
const open = defineModel<boolean>('open', { required: true })
const newChat = inject(NEW_CHAT)!

const projects = computed(() => [...host.projects.value].sort((a, b) => b.updatedAt - a.updatedAt))
</script>

<template>
  <FloatingPane v-model:open="open" label="Neuer Chat" side="below">
    <div class="flex min-h-0 flex-col overflow-y-auto overscroll-contain">
      <p class="px-2.5 pt-1.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Neuer Chat in</p>
      <button
        v-for="project in projects"
        :key="project.id"
        type="button"
        class="menu-row h-auto py-2 disabled:opacity-50"
        :disabled="newChat.busy.value !== null"
        @click="newChat.start(project.id)"
      >
        <LoaderCircle v-if="newChat.busy.value === project.id" class="menu-icon animate-spin" />
        <Folder v-else class="menu-icon" />
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">{{ project.name }}</span>
          <!-- Cut at the start: the end of a path tells it apart. -->
          <span class="block truncate text-[0.8rem] text-muted-foreground" dir="rtl"><bdi dir="ltr">{{ project.path }}</bdi></span>
        </span>
      </button>
      <p v-if="!projects.length" class="px-2.5 py-2 text-sm text-muted-foreground">
        Auf dem Computer gibt es noch kein Projekt. Du legst es in Nexa auf dem Computer an.
      </p>
    </div>
  </FloatingPane>
</template>
