import { computed, type ComputedRef, type MaybeRefOrGetter, toValue } from 'vue'
import { useRouter } from 'vue-router'
import type { HostStore } from '../host-store'
import type { ChatChoice } from '../lib/composer-suggest'
import type { MarkdownChats } from '../lib/markdown'
import { chatsByName, nameKey } from '../shared/chat-refs'
import { nexaCategoryOn } from '../shared/nexa-tools'
import type { Project, SessionMeta } from '../shared/types'

/**
 * The PWA's own counterpart of the app's composables/useChatRefs.ts (not a copy): the same rules, over
 * the host store instead of the app's sessions store.
 */

/** A chat's ids per folded title, the current and latest first: the one `#Name` means, as Nexa resolves it. */
export function chatNameIndex(metas: readonly SessionMeta[]): Map<string, string[]> {
  return new Map([...chatsByName(metas)].map(([key, same]) => [key, same.map((meta) => meta.id)]))
}

/** What `#` offers in the chat `self`: the computer's other current chats, the latest first. */
export function chatChoices(metas: readonly SessionMeta[], projects: readonly Project[], self: string | undefined): ChatChoice[] {
  const names = new Map(projects.map((p) => [p.id, p.name]))
  return metas
    .filter((meta) => meta.id !== self && !meta.archived && meta.title.trim())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((meta) => ({ id: meta.id, title: meta.title, provider: meta.provider, project: names.get(meta.projectId) }))
}

function sameNames(a: Map<string, readonly string[]>, b: Map<string, readonly string[]>): boolean {
  if (a.size !== b.size) return false
  for (const [key, ids] of a) {
    const other = b.get(key)
    if (!other || other.length !== ids.length || other.some((id, i) => id !== ids[i])) return false
  }
  return true
}

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}

/** A chat's ids per folded title, and every chat's id. */
interface ChatIndex {
  byName: ComputedRef<Map<string, readonly string[]>>
  ids: ComputedRef<ReadonlySet<string>>
}
const indexes = new WeakMap<HostStore, ChatIndex>()

/**
 * Shared by every message of a store, and kept the same objects while no title or chat changes: the
 * computer's list changing (a turn ends, a preview grows) doesn't render every message that names a
 * chat again.
 */
function chatIndex(store: HostStore): ChatIndex {
  let index = indexes.get(store)
  if (!index) {
    index = {
      byName: computed((previous) => {
        const next = chatNameIndex(store.sessions.value)
        return previous && sameNames(previous, next) ? previous : next
      }),
      ids: computed((previous) => {
        const next = new Set(store.sessions.value.map((meta) => meta.id))
        return previous && sameIds(previous, next) ? previous : next
      }),
    }
    indexes.set(store, index)
  }
  return index
}

/**
 * The chats a `#` reference (shared/chat-refs.ts) or an agent's `[Titel](nexa-chat:ID)` can name from
 * the chat `self`: the other chats of the computer it runs on, where its agent looks them up. Only while
 * the agents there have the chat tools (the computer's settings, `host.loadLimits`): else `#` means
 * nothing to them.
 */
export function useChatRefs(store: HostStore, self: MaybeRefOrGetter<string | undefined>) {
  const index = chatIndex(store)

  const enabled = computed(() => {
    const settings = store.limits.settings
    return !!settings?.tools && nexaCategoryOn(settings.tools, 'chat')
  })

  /** The id of the chat a name means, or null. */
  function resolve(name: string): string | null {
    const id = toValue(self)
    return index.byName.value.get(nameKey(name))?.find((other) => other !== id) ?? null
  }

  /** For the messages' Markdown: the same object for good, so that passing it renders nothing again. */
  const links: MarkdownChats = { resolve, has: (id) => index.ids.value.has(id) }

  const choices = computed(() => chatChoices(store.sessions.value, store.projects.value, toValue(self)))

  /** A chat's title, for the hint over a mark. */
  const title = (id: string) => store.sessions.value.find((meta) => meta.id === id)?.title

  return { enabled, resolve, links, choices, title }
}

/** Opens a chat of the computer shown, which a message or the composer names; in a component's setup. */
export function useOpenChat(store: HostStore): (id: string) => void {
  const router = useRouter()
  return (id) => {
    const at = store.instance.value
    if (at) void router.push(`/chats/${at}/${id}`)
  }
}
