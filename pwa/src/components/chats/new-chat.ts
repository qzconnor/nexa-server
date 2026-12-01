import type { InjectionKey, Ref } from 'vue'

/** Starting a chat from the chats tab, for the „+“ of its projects and folders (HostChats provides it). */
export interface NewChat {
  /** The computer lets this device start chats (level `prompt`). */
  allowed: Readonly<Ref<boolean>>
  /** Where a chat is being started (`newChatKey`), while the computer answers; one at a time. */
  busy: Readonly<Ref<string | null>>
  /** A new chat in the project (in `cwd`, a folder of it), then its page. */
  start(projectId: string, cwd?: string): void
}

export const NEW_CHAT: InjectionKey<NewChat> = Symbol('new-chat')

export function newChatKey(projectId: string, cwd?: string): string {
  return cwd ? `${projectId}\n${cwd}` : projectId
}
