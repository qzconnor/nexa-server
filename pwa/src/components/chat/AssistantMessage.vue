<script setup lang="ts">
import { computed } from 'vue'
import { useChatRefs, useOpenChat } from '../../composables/useChatRefs'
import { host } from '../../host'
import type { AssistantItem } from '../../shared/chat'
import MarkdownText from './MarkdownText.vue'

/**
 * An answer of the agent, a note between its steps (`commentary`) dimmed. Chats it names (`#Name`,
 * `[Titel](nexa-chat:ID)`) are marked and open with a tap, as in the app's AssistantMessage.vue.
 */
const props = defineProps<{ item: AssistantItem }>()

const chatRefs = useChatRefs(host, () => host.activeId.value ?? undefined)
/** Only an answer that may name a chat looks them up: the others don't render again when they change. */
const chats = computed(() => (chatRefs.enabled.value && /#|nexa-chat:/i.test(props.item.text) ? chatRefs.links : undefined))
const openChat = useOpenChat(host)
</script>

<template>
  <MarkdownText
    class="px-1"
    :class="{ 'text-muted-foreground': item.phase === 'commentary' }"
    :text="item.text"
    :streaming="item.streaming"
    :chats="chats"
    @chat="openChat"
  />
</template>
