<script setup lang="ts">
import { ChevronRight, FolderX, MessagesSquare, SearchX } from '@lucide/vue'
import { computed } from 'vue'
import { isOpen, setOpen } from '../../chats-view'
import { host } from '../../host'
import { chatsIn, projectTree, type ProjectEntry } from '../../lib/session-tree'
import { DEFAULT_SECTION_ID, DEFAULT_SECTION_NAME, isSectionRoot, sectionIdOf } from '../../shared/sections'
import type { ProjectSection, SessionMeta } from '../../shared/types'
import ChatRow from './ChatRow.vue'
import GroupState from './GroupState.vue'
import NewChatButton from './NewChatButton.vue'
import ProjectNode from './ProjectNode.vue'

/**
 * A computer's chats by projects, as its sidebar shows them: the separators in its order, under each its
 * projects with their chats in the folders they work in. A separator that stands for a folder shows the
 * chats of the folder itself right below its heading. Searching or under „Aktiv“ (`live`: `chats` are
 * those that run), only what has a chat left, as the app's sidebar does with its filter.
 */
const props = defineProps<{ instance: string; chats: readonly SessionMeta[]; searching: boolean; live: boolean }>()

const filtered = computed(() => props.searching || props.live)

interface SectionGroup {
  section: ProjectSection
  /** The project of the separator's own folder: its chats show right below the heading. */
  root: ProjectEntry | null
  projects: ProjectEntry[]
  count: number
  chats: SessionMeta[]
}

/** A computer that sends no separators (an older Nexa) has all its projects under the default one. */
const sections = computed<ProjectSection[]>(() =>
  host.sections.value.length ? host.sections.value : [{ id: DEFAULT_SECTION_ID, name: DEFAULT_SECTION_NAME }],
)

const byProject = computed(() => {
  const map = new Map<string, SessionMeta[]>()
  for (const meta of props.chats) {
    const list = map.get(meta.projectId)
    if (list) list.push(meta)
    else map.set(meta.projectId, [meta])
  }
  return map
})

const groups = computed<SectionGroup[]>(() => {
  const entries = host.projects.value
    .map((project): ProjectEntry => {
      const list = byProject.value.get(project.id) ?? []
      return { project, count: list.length, tree: projectTree(project.id, project.path, list) }
    })
    .filter((entry) => !filtered.value || entry.count)
  return sections.value
    .map((section): SectionGroup => {
      const own = entries.filter((entry) => sectionIdOf(entry.project, sections.value) === section.id)
      const root = own.find((entry) => isSectionRoot(entry.project, section)) ?? null
      return {
        section,
        root,
        projects: own.filter((entry) => entry !== root),
        count: own.reduce((sum, entry) => sum + entry.count, 0),
        chats: own.flatMap((entry) => chatsIn(entry.tree)),
      }
    })
    .filter((group) => group.root || group.projects.length)
})

/** Chats of a project the computer no longer lists: they would be nowhere else. */
const loose = computed(() => {
  const known = new Set(host.projects.value.map((project) => project.id))
  return props.chats.filter((meta) => !known.has(meta.projectId))
})

// Open or folded as in the computer's sidebar, until changed here (under „Aktiv“ open, chats-view.ts); open while searching.
const sectionOpen = (section: ProjectSection) => props.searching || isOpen(props.instance, 'section', section.id, !section.collapsed)

function toggle(section: ProjectSection): void {
  if (!props.searching) setOpen(props.instance, 'section', section.id, !sectionOpen(section))
}
</script>

<template>
  <div v-if="!groups.length && !loose.length" class="flex flex-col items-center gap-2 px-4 py-16 text-center">
    <component :is="searching ? SearchX : live ? MessagesSquare : FolderX" class="size-7 text-muted-foreground" />
    <template v-if="searching">
      <p class="font-medium">{{ live ? 'Kein laufender Chat passt' : 'Kein Chat passt' }}</p>
      <p class="max-w-xs text-sm text-muted-foreground">Gesucht wird in Titel, Projekt und letzter Nachricht.</p>
    </template>
    <template v-else-if="live">
      <p class="font-medium">Gerade läuft kein Chat</p>
      <p class="max-w-xs text-sm text-muted-foreground">Einer läuft ab der Nachricht, die du ihm schickst, bis er beendet wird.</p>
    </template>
    <template v-else>
      <p class="font-medium">Noch keine Projekte</p>
      <p class="max-w-xs text-sm text-muted-foreground">
        Ein Projekt ist ein Ordner, in dem die Agents arbeiten. Du legst es in Nexa auf dem Computer an.
      </p>
    </template>
  </div>
  <template v-else>
    <section v-for="group in groups" :key="group.section.id" :aria-label="group.section.name">
      <!-- Inset on the right like the card's rows (its border and padding): its „+“ stands over theirs. -->
      <div class="flex items-center gap-1 pr-[calc(0.375rem+1px)] pl-1">
        <button
          type="button"
          class="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          :aria-expanded="sectionOpen(group.section)"
          :title="group.section.path"
          @click="toggle(group.section)"
        >
          <span class="truncate">{{ group.section.name }}</span>
          <ChevronRight class="size-3.5 shrink-0 transition-transform" :class="sectionOpen(group.section) && 'rotate-90'" aria-hidden="true" />
          <span class="ml-auto flex shrink-0 items-center gap-2 pr-1 pl-1 font-normal normal-case">
            <GroupState v-if="!sectionOpen(group.section)" :chats="group.chats" />
            <span class="tabular-nums">{{ group.count }}</span>
          </span>
        </button>
        <!-- A chat in the separator's own folder; its project has no row, the heading stands for it. -->
        <NewChatButton v-if="group.root" :project-id="group.root.project.id" :name="group.section.name" />
      </div>
      <div
        v-if="sectionOpen(group.section) && (group.root?.count || group.projects.length)"
        class="glass card-round pane-edge mt-1 border border-foreground/10 p-1.5"
      >
        <ProjectNode v-if="group.root" :instance="instance" :entry="group.root" :searching="searching" bare />
        <template v-for="(entry, i) in group.projects" :key="entry.project.id">
          <div v-if="i > 0 || group.root?.count" class="mx-3 h-px bg-foreground/[0.07]" aria-hidden="true" />
          <ProjectNode :instance="instance" :entry="entry" :searching="searching" />
        </template>
      </div>
    </section>

    <section v-if="loose.length" aria-labelledby="chats-loose">
      <h2 id="chats-loose" class="flex h-9 items-center px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Ohne Projekt</h2>
      <div class="glass card-round pane-edge mt-1 border border-foreground/10 p-1.5">
        <ChatRow v-for="meta in loose" :key="meta.id" :instance="instance" :meta="meta" />
      </div>
    </section>
  </template>
</template>
