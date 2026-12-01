<script setup lang="ts">
import { ChevronRight, Folder, FolderGit2, FolderOpen } from '@lucide/vue'
import { computed, ref } from 'vue'
import { isOpen, setOpen } from '../../chats-view'
import { chatsIn, type FolderNode } from '../../lib/session-tree'
import type { Project } from '../../shared/types'
import ChatRow from './ChatRow.vue'
import GroupState from './GroupState.vue'
import NewChatButton from './NewChatButton.vue'

/** A folder in a project that chats work in, with the folders below it and its own chats, as in the app's sidebar. */
const props = defineProps<{ instance: string; project: Project; node: FolderNode; searching: boolean }>()

/** Chats shown at first; the rest behind „weitere“. */
const LIMIT = 5
const showAll = ref(false)
// Folded until opened, as in the app; open while searching, so what was found is in sight.
const open = computed(() => props.searching || isOpen(props.instance, 'folder', props.node.id, false))
const shown = computed(() => (showAll.value || props.searching ? props.node.sessions : props.node.sessions.slice(0, LIMIT)))

function toggle(): void {
  if (!props.searching) setOpen(props.instance, 'folder', props.node.id, !open.value)
}
</script>

<template>
  <div>
    <div class="flex items-center rounded-[0.875rem] transition-colors hover:bg-foreground/5">
      <button
        type="button"
        class="flex h-10 min-w-0 flex-1 items-center gap-2 pl-2.5 text-left text-sm text-muted-foreground hover:text-foreground"
        :aria-expanded="open"
        :title="node.worktree ? `Worktree · ${node.path}` : node.path"
        @click="toggle"
      >
        <ChevronRight class="size-4 shrink-0 transition-transform" :class="open && 'rotate-90'" aria-hidden="true" />
        <component :is="node.worktree ? FolderGit2 : open ? FolderOpen : Folder" class="size-4 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ node.name }}</span>
        <span class="ml-auto flex shrink-0 items-center gap-2 pr-1 pl-1">
          <GroupState v-if="!open" :chats="chatsIn(node)" />
          <span class="text-xs tabular-nums">{{ node.count }}</span>
        </span>
      </button>
      <NewChatButton :project-id="project.id" :cwd="node.path" :name="node.name" />
    </div>
    <div v-if="open" class="pl-3">
      <ProjectFolder v-for="folder in node.folders" :key="folder.id" :instance="instance" :project="project" :node="folder" :searching="searching" />
      <ChatRow v-for="meta in shown" :key="meta.id" :instance="instance" :meta="meta" />
      <button
        v-if="!searching && node.sessions.length > LIMIT"
        type="button"
        class="h-9 w-full rounded-[0.875rem] px-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
        @click="showAll = !showAll"
      >
        {{ showAll ? 'Weniger anzeigen' : `${node.sessions.length - LIMIT} weitere` }}
      </button>
    </div>
  </div>
</template>
