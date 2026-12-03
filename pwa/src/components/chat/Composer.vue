<script lang="ts">
import { reactive } from 'vue'

import type { UserItem } from '../../shared/chat'
import { withRecalled } from '../../lib/prompt-history'

/** A picture for the prompt: shown from this device at once, sent to the computer meanwhile. */
interface Picture {
  id: number
  /**
   * The picture on this device, for its thumbnail; null for one of a prompt taken back from the queue
   * until the computer gave it (`showRecalled`), and for good where it didn't.
   */
  url: string | null
  /** Where the computer keeps it, once it has it (`app:save-image`). */
  path: string | null
  /** Sent or taken out: a thumbnail that comes after that is let go at once. */
  dropped?: boolean
}

/** What was written and attached and not sent, per chat, while the page lives: leaving a chat for a moment keeps it. */
const drafts = new Map<string, { text: string; pictures: Picture[] }>()
let nextPicture = 0

function newPicture(blob: Blob): Picture {
  return reactive({ id: nextPicture++, url: URL.createObjectURL(blob), path: null })
}

/**
 * The draft once prompts taken back from the queue came into it, as the app's ↑ does (`withRecalled`):
 * their texts ahead of what was written, their pictures ahead of those attached, each once. `caret`:
 * the end of what came back.
 */
function recalledDraft(
  draft: { text: string; pictures: Picture[] },
  back: readonly UserItem[],
): { text: string; pictures: Picture[]; caret: number } {
  const next = withRecalled({ text: draft.text, images: [] }, back)
  const attached = new Set(draft.pictures.map((p) => p.path))
  const recalled = next.images.filter((path) => !attached.has(path)).map((path) => reactive<Picture>({ id: nextPicture++, url: null, path }))
  return { text: next.text, pictures: [...recalled, ...draft.pictures], caret: next.caret }
}
</script>

<script setup lang="ts">
import { ArrowUp, ChevronUp, GitPullRequest, GitPullRequestDraft, Image, LoaderCircle, Plus, Square, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useChatRefs, useOpenChat } from '../../composables/useChatRefs'
import { host, projectFiles } from '../../host'
import { applySuggestion, filterChats, findPaths, triggerAt, typedOut, type Suggestion, type SuggestTrigger } from '../../lib/composer-suggest'
import { effortLabel, effortTone } from '../../lib/effort'
import { isOwnPrompt } from '../../lib/prompt-history'
import { pullRequestState, pullRequestToneClass } from '../../lib/pull-requests'
import { usePullRequests } from '../../pull-requests'
import type { ContextUsage, PermissionMode, ProviderId } from '../../shared/chat'
import { findChatRefs } from '../../shared/chat-refs'
import { IpcInvoke } from '../../shared/ipc'
import { PERMISSION_MODES, PROVIDERS } from '../../shared/providers'
import type { ModelDefaults, SessionUpdateInput } from '../../shared/types'
import { pageVisible } from '../../visibility'
import ProviderIcon from '../ProviderIcon.vue'
import UsageRing from '../UsageRing.vue'
import AddMenu from './AddMenu.vue'
import FloatingPane from '../FloatingPane.vue'
import ComposerSettings from './ComposerSettings.vue'
import ComposerSuggest from './ComposerSuggest.vue'
import ContextCard from './ContextCard.vue'
import { base64Of, preparePicture } from './picture'
import PullRequestsCard from './PullRequestsCard.vue'

/**
 * Writes a prompt for the chat, as the app's composer: the text above, below it the „+“ (photos,
 * commands, connectors and plugins, AddMenu.vue), the chat's CLI and model with what differs from the
 * usual (a tap: its settings, ComposerSettings.vue), the open pull requests of its repository (a tap: the
 * list, PullRequestsCard.vue), the context ring (a tap: what fills it), and the send
 * button, which stops the turn while the agent works and nothing is written. The menus come up over the
 * composer, one at a time (FloatingPane.vue). Enter sends where there is a keyboard (Shift+Enter: a new
 * line); on a phone Enter is a new line and the button sends, as in its messengers. As in the app, `@`
 * completes a file of the chat's folder and `#` another chat of the computer (while its agents have the
 * chat tools), marked in the field; the text goes as written, the computer resolves the names. The
 * user's prompts waiting for the agent come back into the field to be changed (`recallQueued`).
 */
const props = defineProps<{
  draftKey: string
  placeholder: string
  running: boolean
  disabled?: boolean
  sessionId: string
  provider: ProviderId
  /** The account the chat runs with (chat-limits.ts `chatAccount`). */
  account: string
  model: string
  effort: string
  mode: PermissionMode
  ultracode?: boolean
  /** How full the chat's context is, as its CLI last said. */
  context?: ContextUsage
  /** The CLI compacts the context right now: its ring turns meanwhile. */
  compacting?: boolean
  /** The folder the chat's agent works in on the computer. */
  cwd?: string
  /** The computer allows everything: the switches and the settings act. */
  full: boolean
  /** Changes how the chat's agent runs (`sessions:update`). */
  update: (patch: SessionUpdateInput) => Promise<void>
  send: (text: string, images: string[]) => Promise<void>
  stop: () => Promise<void>
  /** Gives a picture (base64) to the computer; the answer is where it keeps it. */
  attach: (data: string, mime: string) => Promise<string>
}>()

const draft = drafts.get(props.draftKey)
const text = ref(draft?.text ?? '')
const pictures = ref<Picture[]>(draft?.pictures ?? [])
const sending = ref(false)
const stopping = ref(false)
const error = ref<string | null>(null)
/** Says something that went otherwise than asked, but went (a prompt already taken up); gone with the next change. */
const notice = ref<string | null>(null)
/** One of the menus over the composer is open; the page hides what rests on the composer meanwhile. */
const menuOpen = defineModel<boolean>('menu', { default: false })
const field = useTemplateRef<HTMLTextAreaElement>('field')
const photoInput = useTemplateRef<HTMLInputElement>('photoInput')
const cameraInput = useTemplateRef<HTMLInputElement>('cameraInput')
const coarse = window.matchMedia('(pointer: coarse)')

const uploading = computed(() => pictures.value.some((p) => !p.path))
const canSend = computed(() => !props.disabled && !sending.value && !uploading.value && (!!text.value.trim() || pictures.value.length > 0))

function keep(key: string): void {
  if (text.value || pictures.value.length) drafts.set(key, { text: text.value, pictures: pictures.value })
  else drafts.delete(key)
}

watch(
  () => props.draftKey,
  (key, before) => {
    if (before !== undefined) keep(before)
    const next = drafts.get(key)
    text.value = next?.text ?? ''
    pictures.value = next?.pictures ?? []
    error.value = null
    notice.value = null
  },
)
watch(text, () => {
  keep(props.draftKey)
  error.value = null
  notice.value = null
  void nextTick(fit)
})
onMounted(fit)
let unmounted = false
onBeforeUnmount(() => {
  unmounted = true
  keep(props.draftKey)
})

/** Grows with its text, up to a third of the screen. */
function fit(): void {
  const el = field.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, window.innerHeight / 3)}px`
  // Its scroll bar may have come or gone.
  syncMirror()
}

/**
 * The field's text as typed, also while a word is still being composed (a phone's keyboard composes
 * whole words): v-model would hold it back until the word is done, and the completion needs it at once.
 * The field is only written when the text changes otherwise (a draft, a completion), which doesn't
 * break off a word being composed.
 */
function onInput(event: Event): void {
  text.value = (event.target as HTMLTextAreaElement).value
  // The marks move with the text; the pointer finds them again when it moves.
  if (hoverChat.value) leaveMarks()
  updateSuggest()
}

function forget(list: Picture[]): void {
  for (const picture of list) {
    picture.dropped = true
    if (picture.url) URL.revokeObjectURL(picture.url)
  }
}

async function submit(): Promise<void> {
  if (!canSend.value) return
  const prompt = text.value.trim()
  const sent = pictures.value
  sending.value = true
  error.value = null
  try {
    await props.send(prompt, sent.map((p) => p.path!))
    text.value = ''
    pictures.value = []
    keep(props.draftKey)
    forget(sent)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    sending.value = false
  }
}

async function interrupt(): Promise<void> {
  if (stopping.value) return
  stopping.value = true
  error.value = null
  try {
    await props.stop()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    stopping.value = false
  }
}

// --- Prompts waiting for the agent, back into the field to be changed ------------------------------------

/** The user's own prompts waiting below the chat; those of other chats' agents aren't theirs to change. */
const ownQueued = computed(() => (host.runtime(props.sessionId).queued ?? []).filter(isOwnPrompt))
const recalling = ref(false)

/**
 * All of the user's waiting prompts leave the queue (the CLI lets go of them) and come back ahead of
 * what is written, as with ↑ in the app: from „Ändern“ under them, or ↑ at the very start of the field
 * where there is a keyboard. Another chat open by then, or none: they go into the draft of the one they
 * waited in.
 */
async function recallQueued(): Promise<void> {
  if (recalling.value) return
  recalling.value = true
  const key = props.draftKey
  const sessionId = props.sessionId
  const name = PROVIDERS[props.provider].name
  error.value = null
  notice.value = null
  try {
    const back = await host.withdrawQueued(sessionId)
    const here = !unmounted && key === props.draftKey
    if (!back.length) {
      if (here) notice.value = `${name} hat die Nachricht schon aufgenommen.`
      return
    }
    if (!here) {
      const draft = drafts.get(key) ?? { text: '', pictures: [] }
      const next = recalledDraft(draft, back)
      drafts.set(key, { text: next.text, pictures: next.pictures })
      void showRecalled(next.pictures, sessionId)
      return
    }
    const next = recalledDraft({ text: text.value, pictures: pictures.value }, back)
    void showRecalled(next.pictures, sessionId)
    text.value = next.text
    pictures.value = next.pictures
    keep(key)
    await nextTick()
    const el = field.value
    if (!el) return
    el.focus()
    el.setSelectionRange(next.caret, next.caret)
  } catch (e) {
    if (!unmounted && key === props.draftKey) error.value = `Nicht zurückgeholt: ${e instanceof Error ? e.message : String(e)}`
  } finally {
    recalling.value = false
  }
}

/**
 * Thumbnails of the pictures that came back with prompts: the computer still gives them out after it
 * took the prompts back (`sessions:image`). Where it doesn't (an older Nexa, the file gone), they stay a tile.
 */
async function showRecalled(list: readonly Picture[], sessionId: string): Promise<void> {
  await Promise.all(
    list
      .filter((p) => !p.url && p.path)
      .map(async (picture) => {
        try {
          const image = (await host.call(IpcInvoke.sessionsImage, [sessionId, picture.path])) as { type?: unknown; data?: unknown } | null
          if (typeof image?.type !== 'string' || !image.type.startsWith('image/') || typeof image.data !== 'string') return
          const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0))
          const url = URL.createObjectURL(new Blob([bytes], { type: image.type }))
          if (picture.dropped) URL.revokeObjectURL(url)
          else picture.url = url
        } catch {
          // It stays a tile; the computer still has the picture for the prompt.
        }
      }),
  )
}

/** ↑ at the very start of the field, while prompts of the user wait: they come back to be changed. */
function recallKey(event: KeyboardEvent): boolean {
  if (event.key !== 'ArrowUp' || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
  const el = field.value
  if (!ownQueued.value.length || !el || el.selectionStart !== 0 || el.selectionEnd !== 0) return false
  event.preventDefault()
  void recallQueued()
  return true
}

defineExpose({ recallQueued, recalling })

function onKeydown(event: KeyboardEvent): void {
  if (suggestKey(event)) return
  if (recallKey(event)) return
  if (event.key !== 'Enter' || event.isComposing) return
  if (event.shiftKey || (coarse.matches && !event.ctrlKey && !event.metaKey)) return
  event.preventDefault()
  void submit()
}

// --- Other chats named with `#`, marked behind the field's text ------------------------------------------

const chatRefs = useChatRefs(host, () => props.sessionId)
const mirror = useTemplateRef<HTMLElement>('mirror')

/** The text split where it names another chat (`id`); null while it names none, so there is nothing to draw. */
const marked = computed(() => {
  const value = text.value
  if (!chatRefs.enabled.value || !value.includes('#')) return null
  const spans = findChatRefs(value, chatRefs.resolve)
  if (!spans.length) return null
  const parts: { text: string; id?: string }[] = []
  let at = 0
  for (const span of spans) {
    if (span.start > at) parts.push({ text: value.slice(at, span.start) })
    parts.push({ text: value.slice(span.start, span.end), id: span.target })
    at = span.end
  }
  // A line break at the end is a line of its own in the field, but not in a block without text after it.
  parts.push({ text: `${value.slice(at)}​` })
  return parts
})

/**
 * A click in the field places the cursor; with Strg (⌘) held, one on a mark opens its chat, as a link in
 * an editor (the app does the same). The marks lie under the field: they are found by where they are.
 * Only with a mouse: a finger has no Strg, and the prompt once sent opens the chat with a tap.
 */
const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Strg'
const openChat = useOpenChat(host)
const hoverChat = ref<string | null>(null)
const modHeld = ref(false)
const hotChat = computed(() => (modHeld.value ? hoverChat.value : null))
/** The hint over a mark, as the field's own tooltip: the page has no other for what lies beneath. */
const markHint = computed(() => {
  const title = hoverChat.value ? chatRefs.title(hoverChat.value) : null
  return title ? `${MOD_KEY}+Klick öffnet „${title}“` : undefined
})

function markAt(x: number, y: number): HTMLElement | null {
  for (const mark of mirror.value?.querySelectorAll<HTMLElement>('mark[data-chat]') ?? []) {
    for (const rect of mark.getClientRects()) if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return mark
  }
  return null
}

function onPointer(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return
  modHeld.value = event.ctrlKey || event.metaKey
  hoverChat.value = marked.value ? (markAt(event.clientX, event.clientY)?.dataset.chat ?? null) : null
}

function leaveMarks(): void {
  hoverChat.value = null
}

/** On mousedown, not pointerdown: preventing that one is what keeps the cursor where it was. A finger holds no Strg. */
function onMouseDown(event: MouseEvent): void {
  if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || !marked.value) return
  const chat = markAt(event.clientX, event.clientY)?.dataset.chat
  if (!chat) return
  // Neither the cursor nor a selection: the click is the link's.
  event.preventDefault()
  leaveMarks()
  openChat(chat)
}

/** Strg pressed or let go over a mark, without the pointer moving. */
function onModKey(event: KeyboardEvent): void {
  modHeld.value = event.ctrlKey || event.metaKey
}
const releaseMod = () => (modHeld.value = false)
onMounted(() => {
  window.addEventListener('keydown', onModKey)
  window.addEventListener('keyup', onModKey)
  window.addEventListener('blur', releaseMod)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onModKey)
  window.removeEventListener('keyup', onModKey)
  window.removeEventListener('blur', releaseMod)
})

/**
 * The marks stay under their words: scrolled as the field, and as wide as its text. Where the field shows
 * a scroll bar the mirror gets one of its own (hidden behind the field's), not a padding as wide: the
 * width measured comes in whole pixels, and with the page zoomed a pixel off moves a word to the next line.
 */
function syncMirror(): void {
  const el = field.value
  const back = mirror.value
  if (!el || !back) return
  back.style.overflowY = el.offsetWidth > el.clientWidth ? 'scroll' : 'hidden'
  back.scrollTop = el.scrollTop
}
watch(marked, () => void nextTick(syncMirror))
// A narrower or wider field (the window, the phone turned) may gain or lose its scroll bar.
let fieldSize: ResizeObserver | null = null
onMounted(() => {
  if (!field.value) return
  fieldSize = new ResizeObserver(() => syncMirror())
  fieldSize.observe(field.value)
})
onBeforeUnmount(() => fieldSize?.disconnect())

// --- Completing files (`@`) and chats (`#`) at the cursor ------------------------------------------------

const trigger = ref<SuggestTrigger | null>(null)
const active = ref(0)
const fileList = shallowRef<readonly string[]>([])
/** The folder `fileList` is of: another chat's files don't show while this one's come. */
let fileRoot: string | null = null
const suggestLoading = ref(false)
/** The trigger closed with Esc: it stays closed until another one is typed. */
let dismissed: { kind: SuggestTrigger['kind']; from: number } | null = null
let loadToken = 0

const suggestions = computed<Suggestion[]>(() => {
  const t = trigger.value
  if (t?.kind === 'file') return findPaths(fileList.value, t.query).map((entry) => ({ type: 'file', ...entry }))
  if (t?.kind === 'chat') return filterChats(chatRefs.choices.value, t.query).map((chat) => ({ type: 'chat', chat }))
  return []
})
/** Open while something fits (or is still coming): with nothing to offer, Enter does what it always does. */
const suggesting = computed(() => !!trigger.value && (suggestions.value.length > 0 || suggestLoading.value))
const suggestKind = computed(() => (trigger.value?.kind === 'chat' ? 'chat' : 'file'))

function closeSuggest(): void {
  trigger.value = null
  suggestLoading.value = false
}

function updateSuggest(): void {
  const el = field.value
  if (!el || props.disabled || el.selectionStart !== el.selectionEnd || document.activeElement !== el) return closeSuggest()
  const found = triggerAt(el.value, el.selectionStart, props.provider, { chats: chatRefs.enabled.value })
  // Commands and skills have their own place on the phone, the „+“ menu.
  const next = found?.kind === 'file' || found?.kind === 'chat' ? found : null
  if (next && dismissed?.kind === next.kind && dismissed.from === next.from) return closeSuggest()
  dismissed = null
  if (!next) return closeSuggest()
  const before = trigger.value
  trigger.value = next
  if (!before || before.kind !== next.kind || before.from !== next.from) {
    active.value = 0
    void loadSuggestions(next.kind)
  } else if (before.query !== next.query) {
    active.value = 0
  }
}

async function loadSuggestions(kind: SuggestTrigger['kind']): Promise<void> {
  const token = ++loadToken
  const root = props.cwd
  const at = host.instance.value
  // The chats are in the host store already.
  if (kind !== 'file' || !root || !at) {
    suggestLoading.value = false
    if (kind === 'file') fileList.value = []
    return
  }
  if (fileRoot !== `${at}\0${root}`) fileList.value = []
  suggestLoading.value = true
  try {
    const list = await projectFiles(at, root)
    if (token === loadToken) {
      fileList.value = list
      fileRoot = `${at}\0${root}`
    }
  } finally {
    if (token === loadToken) suggestLoading.value = false
  }
}

function pickSuggestion(index: number): void {
  const t = trigger.value
  const item = suggestions.value[index]
  const el = field.value
  if (!t || !item || !el) return
  const next = applySuggestion(el.value, t, item)
  text.value = next.text
  closeSuggest()
  void nextTick(() => {
    el.focus()
    el.setSelectionRange(next.cursor, next.cursor)
    // A folder goes on with its entries.
    updateSuggest()
  })
}

/** The keys of the open list; true when the key was its. */
function suggestKey(event: KeyboardEvent): boolean {
  if (!suggesting.value || event.isComposing) return false
  const count = suggestions.value.length
  const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
  if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && plain) {
    if (count) active.value = (active.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
  } else if ((event.key === 'Enter' || event.key === 'Tab') && plain) {
    if (!count) return false
    // The cursor in a `#Chat` or `@file` written out already (a tap put it there): Enter does what it
    // does without the list, instead of putting the same in once more. Tab only completes.
    if (event.key === 'Enter' && trigger.value && typedOut(field.value?.value ?? text.value, trigger.value, suggestions.value[active.value])) {
      closeSuggest()
      return false
    }
    pickSuggestion(active.value)
  } else if (event.key === 'Escape') {
    event.stopPropagation()
    if (trigger.value) dismissed = { kind: trigger.value.kind, from: trigger.value.from }
    closeSuggest()
  } else {
    return false
  }
  event.preventDefault()
  return true
}

// Another chat's draft: what was being completed belongs to the one before.
watch(() => props.draftKey, closeSuggest)
watch(
  () => props.disabled,
  (disabled) => disabled && closeSuggest(),
)

// --- Pictures ------------------------------------------------------------------------------------------

/** Each picture shows at once and goes to the computer meanwhile; one that can't go is taken out again. */
async function addPictures(files: readonly File[]): Promise<void> {
  const list = pictures.value
  const key = props.draftKey
  await Promise.all(
    files
      .filter((file) => file.type.startsWith('image/'))
      .map(async (file) => {
        const picture = newPicture(file)
        list.push(picture)
        if (key === props.draftKey) keep(key)
        try {
          const blob = await preparePicture(file)
          picture.path = await props.attach(await base64Of(blob), blob.type || 'image/png')
        } catch (e) {
          remove(list, picture)
          if (key === props.draftKey) error.value = `Bild nicht angehängt: ${e instanceof Error ? e.message : String(e)}`
        }
      }),
  )
}

function remove(list: Picture[], picture: Picture): void {
  const at = list.findIndex((p) => p.id === picture.id)
  if (at >= 0) list.splice(at, 1)
  forget([picture])
  // The list of another chat (left while its picture went) stays in its draft as it is.
  if (list === pictures.value) keep(props.draftKey)
}

function onPicked(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // The same picture again is a change as well.
  input.value = ''
  if (files.length) void addPictures(files)
}

function onPaste(event: ClipboardEvent): void {
  const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
  if (!files.length) return
  event.preventDefault()
  void addPictures(files)
}

// --- The menus over the composer and the chat's settings ------------------------------------------------

type Pane = 'add' | 'settings' | 'pulls' | 'context'
const pane = ref<Pane | null>(null)
// The list of files or chats is a pane over the composer as well: what rests on it steps aside meanwhile.
watch(
  () => pane.value !== null || suggesting.value,
  (open) => (menuOpen.value = open),
)
watch(menuOpen, (value) => {
  if (value) return
  pane.value = null
  closeSuggest()
})
/** A v-model for one of the panes: opening one closes the others. */
function paneModel(which: Pane) {
  return computed({ get: () => pane.value === which, set: (open: boolean) => (pane.value = open ? which : pane.value === which ? null : pane.value) })
}
const addOpen = paneModel('add')
const settingsOpen = paneModel('settings')
const pullsOpen = paneModel('pulls')
const contextOpen = paneModel('context')
const settingsPane = useTemplateRef<InstanceType<typeof ComposerSettings>>('settingsPane')

// --- The open pull requests of the chat's repository ----------------------------------------------------

const pulls = usePullRequests({ dir: () => props.cwd, call: (ch, args) => host.call(ch, args), visible: pageVisible })
// The agent may have opened one in its turn: the computer reads anew instead of its last minute's answer.
watch(
  () => props.running,
  (now, before) => {
    if (before && !now) void pulls.refresh(true)
  },
)
const pullOwn = computed(() => pulls.own.value)
const pullOwnTone = computed(() => (pullOwn.value ? pullRequestToneClass[pullRequestState(pullOwn.value).tone] : ''))
const pullOthers = computed(() => pulls.pullRequests.value.length - (pullOwn.value ? 1 : 0))
const pullsLabel = computed(() => {
  const count = pulls.pullRequests.value.length
  const all = count === 1 ? '1 offener Pull Request' : `${count} offene Pull Requests`
  const own = pullOwn.value
  if (!own) return `${all} im Repository`
  const rest = pullOthers.value ? `, dazu ${pullOthers.value === 1 ? '1 weiterer' : `${pullOthers.value} weitere`} offen` : ''
  return `Pull Request #${own.number} dieses Branches: ${pullRequestState(own).label}${rest}`
})

const defaults = ref<ModelDefaults | null>(null)
/** Asked once the composer is used, as in the app: Claude Code answers from a short start of its own. */
const warm = ref(false)
watch(
  () => [warm.value || pane.value === 'settings', props.provider, props.account, props.model] as const,
  async ([wanted, provider, account, model]) => {
    if (!wanted) return
    try {
      const answer = (await host.call(IpcInvoke.providersModelDefaults, [provider, account, model])) as ModelDefaults | null
      if (provider === props.provider && account === props.account && model === props.model) defaults.value = answer
    } catch {
      // The chips and the slider make do with the model's own default.
    }
  },
  { immediate: true },
)

/** The chosen model by name; the CLI's when the chat follows its default. */
const modelText = computed(() => {
  if (!props.model) return PROVIDERS[props.provider].short
  return host.limits.models[props.provider]?.find((m) => m.id === props.model)?.label ?? props.model
})

/**
 * What differs from the usual stays in sight with the settings closed, as in the app; the permissions
 * first, since a narrow row drops the last ones.
 */
const chips = computed(() => {
  const list: { label: string; class: string }[] = []
  if (props.mode === 'full') list.push({ label: PERMISSION_MODES.full.label, class: 'text-destructive' })
  if (props.mode === 'plan') list.push({ label: PERMISSION_MODES.plan.label, class: 'text-primary' })
  if (props.effort && props.effort !== defaults.value?.effort) list.push({ label: effortLabel(props.effort), class: effortTone(props.effort).text })
  if (props.provider === 'claude' && defaults.value?.ultracode?.available && (props.ultracode ?? defaults.value.ultracode.on)) {
    list.push({ label: 'Ultracode', class: 'text-foreground' })
  }
  return list
})

const contextPercent = computed(() => (props.context?.window ? (props.context.used / props.context.window) * 100 : 0))

/** A command from the menu: at the start of the prompt, what was written after it. */
function insertCommand(insert: string): void {
  const rest = text.value.replace(/^\/\S*\s*/, '')
  text.value = `${insert} ${rest}`
  void nextTick(() => {
    const el = field.value
    if (!el) return
    el.focus()
    el.setSelectionRange(insert.length + 1, insert.length + 1)
  })
}
</script>

<template>
  <!-- relative: the „+“ menu opens above it, as wide as it. -->
  <form class="relative" @submit.prevent="submit">
    <ComposerSuggest
      v-if="suggesting && trigger"
      class="absolute inset-x-0 bottom-full z-30 mb-2"
      :kind="suggestKind"
      :items="suggestions"
      :active="active"
      :loading="suggestLoading"
      @hover="active = $event"
      @pick="pickSuggestion"
    />
    <!-- The shadow on a wrapper: the pane's clip (bar-round) would cut it off. -->
    <div class="floating">
      <div class="glass bar-round pane-edge border border-foreground/10 transition-colors focus-within:border-ring/60">
        <p v-if="error" class="px-4 pt-3 text-xs text-destructive" role="alert">{{ error }}</p>
        <p v-else-if="notice" class="px-4 pt-3 text-xs text-muted-foreground" role="status">{{ notice }}</p>
        <div v-if="pictures.length" class="flex gap-2 overflow-x-auto px-3 pt-3">
          <div v-for="picture in pictures" :key="picture.id" class="relative shrink-0 p-1.5">
            <img
              v-if="picture.url"
              :src="picture.url"
              alt=""
              class="size-16 rounded-xl border border-foreground/10 object-cover"
              :class="{ 'opacity-50': !picture.path }"
            />
            <!-- Taken back from the queue: a tile until its thumbnail comes from the computer, or if none comes. -->
            <div
              v-else
              class="flex size-16 items-center justify-center rounded-xl border border-foreground/10 bg-secondary text-muted-foreground"
              role="img"
              aria-label="Bild der zurückgeholten Nachricht"
            >
              <Image class="size-5" />
            </div>
            <LoaderCircle v-if="!picture.path" class="absolute inset-0 m-auto size-5 animate-spin" aria-label="Wird angehängt" />
            <button
              type="button"
              class="absolute top-0 right-0 flex size-6 items-center justify-center rounded-full border border-foreground/10 bg-popover text-foreground"
              aria-label="Bild entfernen"
              @click="remove(pictures, picture)"
            >
              <X class="size-3.5" />
            </button>
          </div>
        </div>
        <div class="relative">
          <!--
            The same text, transparent, behind the field: only the marks of the chats named with `#` show. Both
            space their words a little wider, so that a mark's tint has room around its name.
          -->
          <div
            v-if="marked"
            ref="mirror"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 overflow-hidden px-4 pt-3.5 pb-1.5 text-base leading-relaxed [word-spacing:0.15em] [overflow-wrap:break-word] whitespace-pre-wrap text-transparent select-none"
          >
            <template v-for="(part, i) in marked" :key="i"><mark v-if="part.id" class="chat-ref-mark" :data-chat="part.id" :data-hot="part.id === hotChat || undefined">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template>
          </div>
          <textarea
            ref="field"
            :value="text"
            rows="1"
            class="relative block max-h-[33vh] min-h-12 w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-base leading-relaxed [word-spacing:0.15em] outline-none placeholder:text-muted-foreground/70"
            :class="hotChat && 'cursor-pointer'"
            :title="markHint"
            :placeholder="placeholder"
            :disabled="disabled"
            aria-label="Prompt"
            aria-autocomplete="list"
            @input="onInput"
            @keydown="onKeydown"
            @keyup="updateSuggest"
            @click="updateSuggest"
            @paste="onPaste"
            @focus="warm = true"
            @blur="closeSuggest"
            @scroll="syncMirror"
            @pointermove="onPointer"
            @pointerleave="leaveMarks"
            @mousedown="onMouseDown"
          />
        </div>
        <!-- A container: what fits beside the buttons depends on the composer's width, not the window's. -->
        <div class="@container flex min-w-0 items-center gap-1 px-2 pb-2">
          <button
            type="button"
            class="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            :class="{ 'bg-foreground/10 text-foreground': addOpen }"
            :disabled="disabled"
            aria-label="Hinzufügen"
            aria-haspopup="dialog"
            :aria-expanded="addOpen"
            @click="addOpen = true"
          >
            <Plus class="size-5" />
          </button>
          <!-- The chat's CLI and model, and what differs from the usual: everything shrinks before it leaves the row. -->
          <button
            type="button"
            class="flex h-9 min-w-0 items-center gap-1.5 rounded-full px-2.5 text-sm transition-colors hover:bg-foreground/5"
            :class="{ 'bg-foreground/10': settingsOpen }"
            aria-label="Modell, Denkaufwand und Freigaben"
            aria-haspopup="dialog"
            :aria-expanded="settingsOpen"
            @click="settingsOpen = true"
          >
            <ProviderIcon :provider="provider" />
            <span class="min-w-[2.5rem] truncate">{{ modelText }}</span>
            <!-- Chips that don't fit drop out whole instead of turning into „Maxi…“: they wrap into a line that is cut off. -->
            <span v-if="chips.length" class="flex h-5 min-w-0 shrink-[10] flex-wrap items-center gap-x-1.5 overflow-hidden text-[0.8rem] leading-5">
              <span v-for="chip in chips" :key="chip.label" class="max-w-full truncate" :class="chip.class">{{ chip.label }}</span>
            </span>
            <ChevronUp class="size-3.5 shrink-0 opacity-60 transition-transform" :class="{ 'rotate-180': settingsOpen }" />
          </button>
          <!--
            The open pull requests, as in the app: the branch's by its number, coloured by how it stands, else
            how many are open. Narrow, only the icon and the number stay.
          -->
          <button
            v-if="pulls.pullRequests.value.length"
            type="button"
            class="flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/5"
            :class="{ 'bg-foreground/10': pullsOpen }"
            :aria-label="pullsLabel"
            :title="pullsLabel"
            aria-haspopup="dialog"
            :aria-expanded="pullsOpen"
            @click="pullsOpen = true"
          >
            <template v-if="pullOwn">
              <component :is="pullOwn.draft ? GitPullRequestDraft : GitPullRequest" class="size-4 shrink-0" :class="pullOwnTone" />
              <span class="text-foreground tabular-nums">#{{ pullOwn.number }}</span>
              <span v-if="pullOthers" class="hidden text-xs tabular-nums @xs:inline">+{{ pullOthers }}</span>
            </template>
            <template v-else>
              <GitPullRequest class="size-4 shrink-0" />
              <span class="text-foreground tabular-nums">{{ pulls.pullRequests.value.length }}</span>
              <span class="hidden @sm:inline">offen</span>
            </template>
          </button>
          <div class="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              v-if="context?.window"
              type="button"
              class="flex size-9 items-center justify-center rounded-full transition-colors hover:bg-foreground/5"
              :class="{ 'bg-foreground/10': contextOpen }"
              :aria-label="compacting ? 'Kontext wird zusammengefasst' : `Kontext: ${Math.round(contextPercent)} % genutzt`"
              aria-haspopup="dialog"
              :aria-expanded="contextOpen"
              @click="contextOpen = true"
            >
              <UsageRing :percent="contextPercent" :size="18" :spinning="compacting" />
            </button>
            <button
              v-if="running && !text.trim() && !pictures.length"
              type="button"
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground transition-colors hover:bg-foreground/15 disabled:opacity-50"
              :disabled="stopping"
              aria-label="Anhalten"
              title="Anhalten"
              @click="interrupt"
            >
              <LoaderCircle v-if="stopping" class="size-4 animate-spin" />
              <Square v-else class="size-3.5 fill-current" />
            </button>
            <!-- Also while the agent works: the prompt waits in the chat until the agent takes it up. -->
            <button
              v-else
              type="submit"
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
              :disabled="!canSend"
              aria-label="Senden"
              title="Senden"
            >
              <LoaderCircle v-if="sending" class="size-4 animate-spin" />
              <ArrowUp v-else class="size-4" :stroke-width="2.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
    <input ref="photoInput" type="file" accept="image/*" multiple class="hidden" @change="onPicked" />
    <input ref="cameraInput" type="file" accept="image/*" capture="environment" class="hidden" @change="onPicked" />
    <AddMenu
      v-model:open="addOpen"
      :session-id="sessionId"
      :provider="provider"
      :account="account"
      :cwd="cwd"
      :full="full"
      @photos="photoInput?.click()"
      @camera="cameraInput?.click()"
      @command="insertCommand"
    />
    <FloatingPane v-model:open="settingsOpen" label="Modell, Denkaufwand und Freigaben" :back="() => settingsPane?.back() ?? false">
      <ComposerSettings
        ref="settingsPane"
        :provider="provider"
        :account="account"
        :model="model"
        :effort="effort"
        :mode="mode"
        :ultracode="ultracode"
        :defaults="defaults"
        :full="full"
        :update="update"
      />
    </FloatingPane>
    <FloatingPane v-if="pulls.pullRequests.value.length" v-model:open="pullsOpen" label="Offene Pull Requests">
      <PullRequestsCard
        :pull-requests="pulls.pullRequests.value"
        :branch="pulls.branch.value"
        :web-url="pulls.webUrl.value"
        :loading="pulls.loading.value"
        @refresh="pulls.refresh(true)"
        @done="pullsOpen = false"
      />
    </FloatingPane>
    <FloatingPane v-if="context?.window" v-model:open="contextOpen" label="Kontext">
      <ContextCard :session-id="sessionId" :provider="provider" :context="context" :busy="running" :compacting="compacting" />
    </FloatingPane>
  </form>
</template>
