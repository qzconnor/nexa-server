import { reactive, ref, shallowReactive, shallowRef } from 'vue'
import type { BrowserActivity, BrowserControlState, BrowserFrame, BrowserFrameUpdate, BrowserPage, BrowserTabInfo } from './shared/browser'
import { BrowserEvent, BrowserInvoke } from './shared/browser-ipc'
import type { RemoteBroadcast } from './shared/remote'

/** The part of the Remote Control client the store needs (client/remote/remote-client.ts). */
export interface BrowserRemote {
  invoke(instance: string, ch: string, args: unknown[]): Promise<unknown>
}

/** Lines of a tab's log kept from its events: only the action that runs shows. */
const LOG_KEPT = 50
/** Pictures (and pages) cards keep of the page as it was when their part of the chat was over. */
const STILLS_KEPT = 16
/**
 * A null that comes quicker than this didn't wait at the computer (a newer ask took its place, or an
 * early version answers at once while the chat isn't watched there yet): the next ask waits a moment
 * instead of following at once.
 */
const QUICK_NULL_MS = 1000
const QUICK_NULL_WAIT_MS = 2000
/** After a failure (timeout, offline …) the next ask waits, longer each time, up to the last. */
const RETRY_MS = [2000, 4000, 8000, 15_000] as const

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function isTab(value: unknown): value is BrowserTabInfo {
  return isRecord(value) && typeof value.id === 'string' && typeof value.sessionId === 'string'
}

function isControl(value: unknown): value is BrowserControlState {
  return isRecord(value) && typeof value.sessionId === 'string' && typeof value.busy === 'boolean'
}

function isActivity(value: unknown): value is BrowserActivity {
  return isRecord(value) && Number.isInteger(value.id) && typeof value.label === 'string' && typeof value.status === 'string'
}

function isFrameUpdate(value: unknown): value is BrowserFrameUpdate {
  if (!isRecord(value) || typeof value.seq !== 'number' || !isRecord(value.frame)) return false
  const { url, width, height } = value.frame
  return typeof url === 'string' && url.startsWith('data:image/') && typeof width === 'number' && typeof height === 'number'
}

/** The computer refuses the call: Remote Control off, too low a level, or a version without the channel. */
function isRefusal(error: unknown): boolean {
  const code = (error as { body?: { code?: unknown } } | null)?.body?.code
  return code === 'forbidden' || code === 'disabled'
}

interface FrameLoop {
  /** Cards that watch the tab's page. */
  watchers: number
  /** It asks; false once the computer refused, until it may again (`resync`). */
  running: boolean
  /** Ends the loop's wait between two asks; the ask out still comes back. */
  wake: (() => void) | null
}

/**
 * The browser beside the chats of the computer shown, to watch what an agent does there, as the app's
 * `stores/browsers.ts`: its tabs, who drives which, what the agent does right now, and pictures of a
 * page while a card on screen asks for them. Seeing only: the page stays the computer's to use.
 * Pictures come one per ask (`browser:next-frame`), the next ask once the last came, so the server
 * never queues them in front of the chat's events. A computer without these channels answers
 * `forbidden`: then the cards show the steps without a picture.
 */
export function createBrowserStore(remote: BrowserRemote) {
  const instance = ref<string | null>(null)
  const tabs = shallowRef<BrowserTabInfo[]>([])
  /** The tab each chat's browser shows, by session id. */
  const shown = shallowRef<Record<string, string>>({})
  /** Who drives which tab, by tab id; a tab missing here no agent drives. */
  const controls = shallowReactive(new Map<string, BrowserControlState>())
  /** The tab a chat's agent drove last, by session id. */
  const lastDriven = shallowReactive(new Map<string, string>())
  /** The newest lines of each tab's log since this page watches, from the computer's events. */
  const logs = shallowReactive(new Map<string, BrowserActivity[]>())
  /** The newest picture of each tab's page. */
  const frames = shallowReactive(new Map<string, BrowserFrame>())
  /** Pictures cards keep of the page, by block, while this page is open. */
  const stills = shallowReactive(new Map<string, BrowserFrame>())
  /** The page a card last showed, by block: agents close their tabs when done, the card still names it. */
  const places = shallowReactive(new Map<string, BrowserPage>())
  const state = reactive({
    loaded: false,
    loading: false,
    /** The computer gives pictures of its pages; false: it refused (an older version). */
    pictures: true,
  })
  /** The newest picture's number per tab, for the next ask. */
  const seqs = new Map<string, number>()
  const loops = new Map<string, FrameLoop>()
  /** Changes with every other computer: answers for the one before don't count any more. */
  let generation = 0
  /** A card asked for the tabs of this computer: read anew after a gap (`resync`). */
  let wanted = false

  /** Shows `id`'s browser: anew for another computer. */
  function show(id: string | null): void {
    if (instance.value === id) return
    reset()
    instance.value = id
  }

  function reset(): void {
    generation++
    instance.value = null
    tabs.value = []
    shown.value = {}
    controls.clear()
    lastDriven.clear()
    logs.clear()
    frames.clear()
    stills.clear()
    places.clear()
    seqs.clear()
    for (const loop of loops.values()) loop.wake?.()
    loops.clear()
    wanted = false
    Object.assign(state, { loaded: false, loading: false, pictures: true })
  }

  /** The tabs and who drives them, once per computer; quietly none where the computer refuses. */
  async function load(): Promise<void> {
    const at = instance.value
    if (!at || state.loaded || state.loading) return
    wanted = true
    const gen = generation
    state.loading = true
    try {
      const [tabState, controlState] = await Promise.all([remote.invoke(at, BrowserInvoke.tabs, []), remote.invoke(at, BrowserInvoke.controls, [])])
      if (gen !== generation) return
      setTabs(tabState)
      controls.clear()
      if (isRecord(controlState)) for (const [id, control] of Object.entries(controlState)) setControl(id, control)
      state.loaded = true
    } catch (error) {
      // An older computer has no browser for other devices: its cards stay without a picture.
      if (gen === generation && isRefusal(error)) {
        state.loaded = true
        state.pictures = false
      }
    } finally {
      if (gen === generation) state.loading = false
    }
  }

  function setTabs(value: unknown): void {
    if (!isRecord(value) || !Array.isArray(value.tabs)) return
    tabs.value = value.tabs.filter(isTab)
    const map: Record<string, string> = {}
    if (isRecord(value.shown)) for (const [session, tab] of Object.entries(value.shown)) if (typeof tab === 'string') map[session] = tab
    shown.value = map
    const ids = new Set(tabs.value.map((t) => t.id))
    for (const id of [...frames.keys()]) if (!ids.has(id)) frames.delete(id)
    for (const id of [...logs.keys()]) if (!ids.has(id)) logs.delete(id)
  }

  function setControl(id: string, control: unknown): void {
    if (!isControl(control)) {
      controls.delete(id)
      return
    }
    controls.set(id, control)
    if (control.busy) lastDriven.set(control.sessionId, id)
  }

  /** A line of a tab's log: the update of a running action (same `id`) takes its place. */
  function addActivity(id: string, activity: BrowserActivity): void {
    const log = [...(logs.get(id) ?? [])]
    const at = log.findIndex((line) => line.id === activity.id)
    if (at === -1) log.push(activity)
    else log[at] = activity
    logs.set(id, log.slice(-LOG_KEPT))
  }

  /** The window events of the computer shown (`rc.events`). */
  function onEvents(from: string, events: readonly RemoteBroadcast[]): void {
    if (from !== instance.value) return
    for (const { ch, args } of events) {
      if (ch === BrowserEvent.tabs) setTabs(args[0])
      else if (ch === BrowserEvent.control && typeof args[0] === 'string') setControl(args[0], args[1])
      else if (ch === BrowserEvent.activity && typeof args[0] === 'string' && isActivity(args[1])) addActivity(args[0], args[1])
    }
  }

  /**
   * The computer lost track of this device (a restart, perhaps a newer version, or this device was
   * offline): tabs and controls anew, and pictures asked for again.
   */
  async function resync(from: string): Promise<void> {
    if (from !== instance.value) return
    Object.assign(state, { loaded: false, pictures: true })
    logs.clear()
    for (const [id, loop] of loops) {
      loop.wake?.()
      start(id, loop)
    }
    if (wanted) await load()
  }

  function tabsOf(sessionId: string): BrowserTabInfo[] {
    return tabs.value.filter((t) => t.sessionId === sessionId)
  }

  function tab(id: string | null): BrowserTabInfo | null {
    return id ? (tabs.value.find((t) => t.id === id) ?? null) : null
  }

  /** The tab a chat's browser shows: the one it names, else its first. */
  function shownOf(sessionId: string): string | null {
    const id = shown.value[sessionId]
    if (id && tabs.value.some((t) => t.id === id && t.sessionId === sessionId)) return id
    return tabsOf(sessionId)[0]?.id ?? null
  }

  /** The tab the chat's agent works in, as `agentTab` of the app: the one it drives, else the one it drove last, else the shown one. */
  function agentTab(sessionId: string): string | null {
    const own = tabsOf(sessionId)
    const driving = own.find((t) => controls.get(t.id)?.busy) ?? own.find((t) => controls.get(t.id)?.active)
    if (driving) return driving.id
    const last = lastDriven.get(sessionId)
    if (last && own.some((t) => t.id === last)) return last
    return shownOf(sessionId)
  }

  /** What the agent does in the tab right now, in words of its log („Klickt auf „Anmelden““). */
  function activity(id: string): string | null {
    return logs.get(id)?.findLast((line) => line.status === 'running')?.label ?? null
  }

  /** A card keeps the picture of the page as it last saw it; the oldest go beyond a few. */
  function keepStill(blockId: string, frame: BrowserFrame): void {
    keepFew(stills, blockId, frame)
  }

  /** A card keeps the page it last showed (title, address), for when its tab is gone. */
  function keepPlace(blockId: string, page: BrowserPage): void {
    const before = places.get(blockId)
    if (before?.url !== page.url || before.title !== page.title) keepFew(places, blockId, { url: page.url, title: page.title })
  }

  function keepFew<T>(map: Map<string, T>, key: string, value: T): void {
    map.delete(key)
    map.set(key, value)
    for (const id of map.keys()) {
      if (map.size <= STILLS_KEPT) break
      map.delete(id)
    }
  }

  /**
   * Pictures of the tab's page come while a card watches it; returns the end of watching. One ask at a
   * time per tab, however many cards watch: the computer answers a newer ask of the same tab in place
   * of the one before.
   */
  function watchFrames(id: string): () => void {
    let loop = loops.get(id)
    if (loop) loop.watchers++
    else {
      loop = { watchers: 1, running: false, wake: null }
      loops.set(id, loop)
    }
    start(id, loop)
    const own = loop
    let done = false
    return () => {
      if (done) return
      done = true
      own.watchers--
      if (own.watchers > 0) return
      if (loops.get(id) === own) loops.delete(id)
      own.wake?.()
    }
  }

  function pause(loop: FrameLoop, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        loop.wake = null
        resolve()
      }, ms)
      loop.wake = () => {
        clearTimeout(timer)
        loop.wake = null
        resolve()
      }
    })
  }

  function start(id: string, loop: FrameLoop): void {
    if (loop.running || !state.pictures || !instance.value) return
    loop.running = true
    void run(id, loop).finally(() => (loop.running = false))
  }

  async function run(id: string, loop: FrameLoop): Promise<void> {
    const gen = generation
    let failures = 0
    const going = () => loops.get(id) === loop && gen === generation && state.pictures
    while (going()) {
      const at = instance.value
      if (!at) return
      const asked = Date.now()
      try {
        const answer = await remote.invoke(at, BrowserInvoke.nextFrame, [id, seqs.get(id) ?? null])
        if (gen !== generation) return
        failures = 0
        if (isFrameUpdate(answer)) {
          seqs.set(id, answer.seq)
          frames.set(id, answer.frame)
        } else if (Date.now() - asked < QUICK_NULL_MS && going()) {
          await pause(loop, QUICK_NULL_WAIT_MS)
        }
      } catch (error) {
        if (gen !== generation) return
        if (isRefusal(error)) {
          state.pictures = false
          return
        }
        if (going()) await pause(loop, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!)
      }
    }
  }

  return {
    instance,
    tabs,
    shown,
    controls,
    logs,
    frames,
    stills,
    places,
    state,
    show,
    reset,
    load,
    onEvents,
    resync,
    tab,
    agentTab,
    activity,
    keepStill,
    keepPlace,
    watchFrames,
  }
}

export type BrowserStore = ReturnType<typeof createBrowserStore>
