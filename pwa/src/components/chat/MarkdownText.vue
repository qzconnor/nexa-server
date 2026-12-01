<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { renderMarkdown, type MarkdownChats } from '../../lib/markdown'

/**
 * Markdown of an answer (raw HTML off, so it is safe for v-html); while it streams, a caret at its end.
 * With `chats` (a message of the chat) the chats it names (`#Name`, an agent's `nexa-chat:ID` link) are
 * marked, and a tap on one asks to open it (`chat`), as in the app's Markdown.vue.
 */
const props = defineProps<{ text: string; streaming?: boolean; breaks?: boolean; chats?: MarkdownChats }>()
const emit = defineEmits<{ chat: [id: string] }>()

/**
 * While the text streams it is parsed at most this often: each parse takes the whole text, so
 * rendering every piece grew with the square of a long answer's length (as in the app's Markdown.vue).
 */
const STREAM_RENDER_MS = 120
const shown = ref(props.text)
let renderedAt = 0
let timer: ReturnType<typeof setTimeout> | undefined

function catchUp(): void {
  clearTimeout(timer)
  timer = undefined
  renderedAt = performance.now()
  shown.value = props.text
}

watch(
  () => props.text,
  () => {
    if (!props.streaming) return catchUp()
    if (timer) return
    const wait = STREAM_RENDER_MS - (performance.now() - renderedAt)
    if (wait <= 0) catchUp()
    else timer = setTimeout(catchUp, wait)
  },
)
watch(
  () => props.streaming,
  () => catchUp(),
)
onBeforeUnmount(() => clearTimeout(timer))

const html = computed(() => renderMarkdown(shown.value, props.breaks, props.chats ? { chats: props.chats } : undefined))

/** The chat a mark names, where the event happened on one. */
function chatOf(event: Event): string | undefined {
  return (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-chat]')?.dataset.chat
}

function onClick(event: MouseEvent): void {
  const chat = chatOf(event)
  if (chat) emit('chat', chat)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const chat = chatOf(event)
  if (!chat) return
  event.preventDefault()
  emit('chat', chat)
}
</script>

<template>
  <div class="markdown" :class="{ streaming }" @click="onClick" @keydown="onKeydown" v-html="html" />
</template>
