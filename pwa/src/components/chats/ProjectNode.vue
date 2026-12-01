<script setup lang="ts">
import { ChevronRight, Folder, FolderOpen } from '@lucide/vue'
import { computed, ref } from 'vue'
import { isOpen, setOpen } from '../../chats-view'
import { chatsIn, type ProjectEntry } from '../../lib/session-tree'
import ChatRow from './ChatRow.vue'
import GroupState from './GroupState.vue'
import NewChatButton from './NewChatButton.vue'
import ProjectFolder from './ProjectFolder.vue'

/**
 * A project with its chats, in the folders they work in, as in the app's sidebar. `bare`: the chats
 * only, for the project of a separator's own folder, which the separator's heading stands for.
 */
const props = defineProps<{ instance: string; entry: ProjectEntry; searching: boolean; bare?: boolean }>()

/** Chats shown at first; the rest behind „weitere“. */
const LIMIT = 5
const showAll = ref(false)
const project = computed(() => props.entry.project)
// Open or folded as in the computer's sidebar, until changed here; open while searching.
const open = computed(() => props.bare || props.searching || isOpen(props.instance, 'project', project.value.id, !project.value.collapsed))
const sessions = computed(() => props.entry.tree.sessions)
const shown = computed(() => (showAll.value || props.searching ? sessions.value : sessions.value.slice(0, LIMIT)))

function toggle(): void {
  if (!props.searching) setOpen(props.instance, 'project', project.value.id, !open.value)
}
</script>

<template>
  <div>
    <div v-if="!bare" class="flex items-center rounded-[0.875rem] transition-colors hover:bg-foreground/5">
      <button
        type="button"
        class="flex h-11 min-w-0 flex-1 items-center gap-2 pl-2.5 text-left"
        :aria-expanded="open"
        :title="project.path"
        @click="toggle"
      >
        <ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform" :class="open && 'rotate-90'" aria-hidden="true" />
        <component :is="open ? FolderOpen : Folder" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate font-medium">{{ project.name }}</span>
        <span class="ml-auto flex shrink-0 items-center gap-2 pr-1 pl-1 text-muted-foreground">
          <GroupState v-if="!open" :chats="chatsIn(entry.tree)" />
          <span class="text-xs tabular-nums">{{ entry.count }}</span>
        </span>
      </button>
      <NewChatButton :project-id="project.id" :name="project.name" />
    </div>
    <div v-if="open" :class="!bare && 'pl-3'">
      <ProjectFolder
        v-for="folder in entry.tree.folders"
        :key="folder.id"
        :instance="instance"
        :project="project"
        :node="folder"
        :searching="searching"
      />
      <ChatRow v-for="meta in shown" :key="meta.id" :instance="instance" :meta="meta" />
      <button
        v-if="!searching && sessions.length > LIMIT"
        type="button"
        class="h-9 w-full rounded-[0.875rem] px-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
        @click="showAll = !showAll"
      >
        {{ showAll ? 'Weniger anzeigen' : `${sessions.length - LIMIT} weitere` }}
      </button>
      <p v-if="!bare && !entry.count" class="px-2.5 pb-2 text-sm text-muted-foreground">Noch keine Chats.</p>
    </div>
  </div>
</template>
