import { reactive, ref, watch } from 'vue'

export type ChatsView = 'recent' | 'projects'

const VIEW_KEY = 'nexa.chats.view'
const FOLDS_KEY = 'nexa.chats.folds'

/** How the chats tab lists a computer's chats: the latest first, or by projects as in the app's sidebar. A choice per device. */
export const chatsView = ref<ChatsView>(readView())

watch(chatsView, (view) => store(VIEW_KEY, view))

/**
 * Separators, projects and folders opened or folded here, by computer and `kind:id`. What isn't in it
 * shows as the computer's sidebar has it: folding on the phone leaves the computer's sidebar alone.
 */
const folds = reactive<Record<string, Record<string, boolean>>>(readFolds())

watch(folds, (value) => store(FOLDS_KEY, JSON.stringify(value)))

export type FoldKind = 'section' | 'project' | 'folder'

export function isOpen(instance: string, kind: FoldKind, id: string, fallback: boolean): boolean {
  return folds[instance]?.[`${kind}:${id}`] ?? fallback
}

export function setOpen(instance: string, kind: FoldKind, id: string, open: boolean): void {
  const entries = (folds[instance] ??= {})
  entries[`${kind}:${id}`] = open
}

function readView(): ChatsView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'projects' ? 'projects' : 'recent'
  } catch {
    // Private mode may refuse storage; the choice then lasts until the page closes.
    return 'recent'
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
