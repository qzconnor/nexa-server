import type { ChatState } from './components/ChatMark.vue'
import { isUnread, type SessionRuntime } from './shared/chat'
import type { SessionMeta } from './shared/types'

/** What a chat does now, for its mark: at work, waiting for an answer, failed, or with news to read. */
export function chatState(meta: SessionMeta, runtime: SessionRuntime): ChatState {
  const { status } = runtime
  if (status === 'waiting') return 'waiting'
  if (status === 'running' || status === 'starting') return 'running'
  if (status === 'error') return 'error'
  return isUnread(meta) ? 'unread' : null
}

export type GroupSignal = Exclude<ChatState, 'running' | null>

/** The most urgent first: a question to answer before a failure before news. */
const URGENCY: readonly GroupSignal[] = ['waiting', 'error', 'unread']

/**
 * What the chats of a folded project or folder do, as the app's sidebar shows it: a spinner while one
 * works, a dot for the most urgent of what wants a look.
 */
export function groupState(states: Iterable<ChatState>): { running: boolean; signal: GroupSignal | null } {
  let running = false
  let signal: GroupSignal | null = null
  for (const state of states) {
    if (state === 'running') running = true
    else if (state && (signal === null || URGENCY.indexOf(state) < URGENCY.indexOf(signal))) signal = state
  }
  return { running, signal }
}
