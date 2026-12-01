<script setup lang="ts">
import { LoaderCircle, Plus } from '@lucide/vue'
import { computed, inject } from 'vue'
import { NEW_CHAT, newChatKey } from './new-chat'

/** The „+“ of a project or folder in the chats tab: a new chat there. Only where the computer lets this device start one. */
const props = defineProps<{ projectId: string; cwd?: string; name: string }>()
const newChat = inject(NEW_CHAT, null)
const busy = computed(() => newChat?.busy.value === newChatKey(props.projectId, props.cwd))
</script>

<template>
  <button
    v-if="newChat?.allowed.value"
    type="button"
    class="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10 disabled:opacity-50"
    :aria-label="`Neuer Chat in ${name}`"
    :title="`Neuer Chat in ${name}`"
    :disabled="newChat.busy.value !== null"
    @click="newChat.start(projectId, cwd)"
  >
    <LoaderCircle v-if="busy" class="size-4 animate-spin" />
    <Plus v-else class="size-4" />
  </button>
</template>
