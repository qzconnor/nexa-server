import { reactive, ref, watch } from 'vue'

/** `all`: every chat; `live`: those that run (`isLive`), as „Alle“ and „Aktiv“ in the app's sidebar. */
export type ChatsView = 'all' | 'live'

const VIEW_KEY = 'nexa.chats.view'
const FOLDS_KEY = 'nexa.chats.folds'

/** Which chats the projects of the chats tab show. A choice per device. */
export const chatsView = ref<ChatsView>(readView())

/**
 * Separators, projects and folders opened or folded here under „Alle“, by computer and `kind:id`. What
 * isn't in it shows as the computer's sidebar has it: folding on the phone leaves the computer's sidebar alone.
 */
const folds = reactive<Record<string, Record<string, boolean>>>(readFolds())

/**
 * Under „Aktiv“ everything shows open, as in the app, so the few chats that run are in sight without a
 * tap. What is folded there (`instance` and `kind:id`) stays so only until the view changes.
 */
const liveFolded = reactive(new Set<string>())

watch(chatsView, (view) => {
  store(VIEW_KEY, view)
  liveFolded.clear()
})
watch(folds, (value) => store(FOLDS_KEY, JSON.stringify(value)))

export type FoldKind = 'section' | 'project' | 'folder'

/** `fallback`: open under „Alle“ until folded here, as on the computer. */
export function isOpen(instance: string, kind: FoldKind, id: string, fallback: boolean): boolean {
  if (chatsView.value === 'live') return !liveFolded.has(`${instance}\n${kind}:${id}`)
  return folds[instance]?.[`${kind}:${id}`] ?? fallback
}

export function setOpen(instance: string, kind: FoldKind, id: string, open: boolean): void {
  if (chatsView.value === 'live') {
    const key = `${instance}\n${kind}:${id}`
    if (open) liveFolded.delete(key)
    else liveFolded.add(key)
    return
  }
  const entries = (folds[instance] ??= {})
  entries[`${kind}:${id}`] = open
}

function readView(): ChatsView {
  try {
    // Before „Alle“/„Aktiv“ it was „Neueste“/„Projekte“: either now starts under „Alle“.
    return localStorage.getItem(VIEW_KEY) === 'live' ? 'live' : 'all'
  } catch {
    // Private mode may refuse storage; the choice then lasts until the page closes.
    return 'all'
  }
}

function readFolds(): Record<string, Record<string, boolean>> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}')
    const folds: Record<string, Record<string, boolean>> = {}
    if (typeof value !== 'object' || value === null) return folds
    for (const [instance, entries] of Object.entries(value)) {
      if (typeof entries !== 'object' || entries === null) continue
      folds[instance] = Object.fromEntries(Object.entries(entries).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'))
    }
    return folds
  } catch {
    return {}
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // See readView.
  }
}
