<script setup lang="ts">
import { ChevronDown, Image, LoaderCircle, MessageSquareShare, Pencil } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useChatRefs, useOpenChat } from '../../composables/useChatRefs'
import { host } from '../../host'
import type { UserItem } from '../../shared/chat'
import MarkdownText from './MarkdownText.vue'

/**
 * A prompt: the user's, or one another chat's agent sent (`from`). In Markdown with each line break as
 * typed, like the app's. Queued: sent, not taken up yet. A long one shows its beginning, fading out
 * above „Mehr anzeigen“: on a phone it would push all that came after it off the screen. Other chats of
 * the computer it names with `#` are marked and open with a tap, as in the app.
 */
const props = defineProps<{
  item: UserItem
  queued?: boolean
  /**
   * The label of the button that takes the user's waiting prompts back into the composer (`recall`); the
   * page gives it to the last of them only, since all of them come back.
   */
  recall?: string
  recalling?: boolean
}>()
const emit = defineEmits<{ recall: [] }>()

const chatRefs = useChatRefs(host, () => host.activeId.value ?? undefined)
/** Only a prompt that may name a chat looks them up: the others don't render again when they change. */
const chats = computed(() => (chatRefs.enabled.value && /#|nexa-chat:/i.test(props.item.text) ? chatRefs.links : undefined))
const openChat = useOpenChat(host)

/**
 * Folded from this height (rem) on, to `max-h-64` (16rem): only when that hides a few lines at least,
 * else the tap would cost more than the lines.
 */
const FOLD_FROM_REM = 22

const body = useTemplateRef<HTMLElement>('body')
const long = ref(false)
const expanded = ref(false)
const folded = computed(() => long.value && !expanded.value)

/** The text's full height, unclipped: it changes with the width of the screen and the text's fonts loading. */
function measure(): void {
  const el = body.value
  if (!el) return
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  long.value = el.offsetHeight > FOLD_FROM_REM * rem
}

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!body.value) return
  observer = new ResizeObserver(measure)
  observer.observe(body.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div class="flex flex-col items-end gap-1">
    <p v-if="item.from" class="flex items-center gap-1 px-1 text-xs text-muted-foreground" :class="{ 'opacity-60': queued }">
      <MessageSquareShare class="size-3.5" />
      Von „{{ item.from.title }}“<template v-if="item.from.device"> auf {{ item.from.device.name }}</template>
    </p>
    <div class="max-w-[85%] min-w-0 rounded-2xl rounded-br-md border border-border bg-secondary px-3.5 py-2" :class="{ 'opacity-60': queued }">
      <!-- Clipped only while folded; the text inside keeps its full height, which is what is measured. -->
      <div v-if="item.text" :class="folded && 'fade-end max-h-64 overflow-hidden'">
        <div ref="body">
          <MarkdownText :text="item.text" breaks :chats="chats" class="text-[0.95rem]" @chat="openChat" />
        </div>
      </div>
      <button
        v-if="long"
        type="button"
        class="-mx-1 mt-1 flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronDown class="size-3.5 transition-transform" :class="{ 'rotate-180': expanded }" />
        {{ expanded ? 'Weniger anzeigen' : 'Mehr anzeigen' }}
      </button>
      <p v-if="item.images?.length" class="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
        <Image class="size-3.5" />
        {{ item.images.length === 1 ? '1 Bild' : `${item.images.length} Bilder` }}
      </p>
    </div>
    <div v-if="queued" class="flex flex-wrap items-center justify-end gap-x-2 px-1 text-xs text-muted-foreground">
      <span class="opacity-60">Wartet, bis der Agent es aufnimmt</span>
      <!-- Faded like the prompt it would look switched off; a tap target of a finger's size, not of the text's. -->
      <button
        v-if="recall"
        type="button"
        class="-my-1 flex items-center gap-1 rounded-md px-2 py-1.5 font-medium text-foreground hover:bg-accent disabled:opacity-50"
        :disabled="recalling"
        title="Holt deine wartenden Nachrichten ins Eingabefeld zurück, damit du sie ändern kannst. Der Agent bekommt sie dann nicht."
        @click="emit('recall')"
      >
        <LoaderCircle v-if="recalling" class="size-3.5 animate-spin" />
        <Pencil v-else class="size-3.5" />
        {{ recall }}
      </button>
    </div>
    <p v-else-if="item.steer" class="px-1 text-xs text-muted-foreground">Während der Arbeit gesendet</p>
  </div>
</template>
