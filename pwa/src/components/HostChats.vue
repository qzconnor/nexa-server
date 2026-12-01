<script setup lang="ts">
import { LoaderCircle, Search, SquarePen, X } from '@lucide/vue'
import { computed, provide, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { isLive } from '../chat-state'
import { chatsView, type ChatsView } from '../chats-view'
import { host } from '../host'
import { levelAllows, type RemoteLevel } from '../shared/remote'
import NewChatPane from './chats/NewChatPane.vue'
import ProjectChats from './chats/ProjectChats.vue'
import { NEW_CHAT, newChatKey } from './chats/new-chat'

/**
 * The chats of a computer in the glass of the bars, each with its CLI's mark and what it does now as a
 * badge on it, by projects as in the app's sidebar: all of them, or those that run („Aktiv“). A new chat
 * starts in a project picked beside the search, or by the „+“ of a project.
 */
const props = defineProps<{ instance: string; level: RemoteLevel }>()
const router = useRouter()

watch(
  () => props.instance,
  (id) => void host.show(id),
  { immediate: true },
)

const VIEWS: { id: ChatsView; label: string }[] = [
  { id: 'all', label: 'Alle' },
  { id: 'live', label: 'Aktiv' },
]

const query = ref('')

const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean))
const projectNames = computed(() => new Map(host.projects.value.map((p) => [p.id, p.name])))
const chats = computed(() => {
  if (host.instance.value !== props.instance) return []
  return host.sessions.value
    .filter((m) => !m.archived)
    .filter((m) => {
      if (!words.value.length) return true
      const text = `${m.title} ${projectNames.value.get(m.projectId) ?? ''} ${m.preview ?? ''}`.toLowerCase()
      return words.value.every((word) => text.includes(word))
    })
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
})
const live = computed(() => chats.value.filter((m) => isLive(host.runtime(m.id))))
/** On the switch, how many chats each side shows, as in the app; searching, how many of them were found. */
const counts = computed<Record<ChatsView, number>>(() => ({ all: chats.value.length, live: live.value.length }))

// Starting a chat ---------------------------------------------------------------------------------

const canStart = computed(() => levelAllows(props.level, 'prompt'))
/** The pane of the projects beside the search. */
const picking = ref(false)
const busy = ref<string | null>(null)
const startError = ref<string | null>(null)

/** A new chat with the computer's defaults (its CLI, model, mode), then its page for the first prompt. */
async function start(projectId: string, cwd?: string): Promise<void> {
  if (busy.value) return
  busy.value = newChatKey(projectId, cwd)
  startError.value = null
  try {
    const meta = await host.create(cwd ? { projectId, cwd } : { projectId })
    await router.push(`/chats/${props.instance}/${meta.id}`)
  } catch (error) {
    startError.value = error instanceof Error ? error.message : String(error)
  } finally {
    busy.value = null
    picking.value = false
  }
}

provide(NEW_CHAT, { allowed: canStart, busy, start: (projectId, cwd) => void start(projectId, cwd) })
</script>

<template>
  <section aria-label="Chats" class="space-y-3">
    <!-- The search and the new chat; the pane of the projects drops under both. -->
    <div class="relative">
      <div class="flex items-center gap-2">
        <label
          class="glass bar-round pane-edge flex h-11 min-w-0 flex-1 items-center gap-2.5 border border-foreground/10 px-4 transition-colors focus-within:border-ring/60"
        >
          <Search class="size-4 shrink-0 text-muted-foreground" />
          <input
            v-model="query"
            type="search"
            class="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            placeholder="Chats durchsuchen"
            aria-label="Chats durchsuchen"
          />
        </label>
        <button
          v-if="canStart"
          type="button"
          class="glass pane-edge flex size-11 shrink-0 items-center justify-center rounded-full border border-foreground/10 transition-colors hover:bg-foreground/5 active:bg-foreground/10"
          aria-label="Neuer Chat"
          title="Neuer Chat"
          aria-haspopup="dialog"
          :aria-expanded="picking"
          @click="picking = !picking"
        >
          <LoaderCircle v-if="busy" class="size-5 animate-spin text-muted-foreground" />
          <SquarePen v-else class="size-5" />
        </button>
      </div>
      <NewChatPane v-if="canStart" v-model:open="picking" />
    </div>

    <!-- All chats or those that run: one pane for both that slides, like the dock's. -->
    <div role="radiogroup" aria-label="Welche Chats die Projekte zeigen" class="glass bar-round pane-edge relative grid h-10 grid-cols-2 gap-1 border border-foreground/10 p-1">
      <span
        aria-hidden="true"
        class="absolute inset-y-1 left-1 w-[calc((100%_-_0.75rem)/2)] rounded-full border border-foreground/10 bg-foreground/10 shadow-sm transition-[translate] duration-[400ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
        :style="{ translate: chatsView === 'live' ? 'calc(100% + 0.25rem) 0' : '0 0' }"
      />
      <button
        v-for="view in VIEWS"
        :key="view.id"
        type="button"
        role="radio"
        :aria-checked="chatsView === view.id"
        class="relative rounded-full text-sm font-medium transition-colors duration-300"
        :class="chatsView === view.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'"
        @click="chatsView = view.id"
      >
        {{ view.label }}
        <span class="ml-1 text-xs tabular-nums opacity-60">{{ counts[view.id] }}</span>
      </button>
    </div>

    <div v-if="startError" class="glass card-round pane-edge flex items-start gap-3 border border-foreground/10 px-4 py-3 text-sm" role="alert">
      <p class="min-w-0 flex-1 text-destructive">Der Chat ließ sich nicht anlegen: {{ startError }}</p>
      <button type="button" class="-m-1 shrink-0 rounded-full p-1 text-muted-foreground hover:text-foreground" aria-label="Schließen" @click="startError = null">
        <X class="size-4" />
      </button>
    </div>

    <div v-if="host.list.error" class="glass card-round pane-edge space-y-3 border border-foreground/10 px-4 py-3 text-sm">
      <p class="text-destructive">{{ host.list.error }}</p>
      <button type="button" class="btn btn-outline h-8" @click="host.load()">Erneut versuchen</button>
    </div>
    <div v-else-if="!host.list.loaded" class="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" />
      Lädt die Chats …
    </div>
    <ProjectChats v-else :instance="instance" :chats="chatsView === 'live' ? live : chats" :searching="words.length > 0" :live="chatsView === 'live'" />
  </section>
</template>
