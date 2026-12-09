import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBrowserStore, type BrowserRemote } from './browser-store'
import type { BrowserActivity, BrowserControlState, BrowserFrame, BrowserTabInfo, BrowserTabsState } from './shared/browser'
import { BrowserEvent, BrowserInvoke } from './shared/browser-ipc'
import { parseRemoteEvents, type RemoteBroadcast } from './shared/remote'

const PC = 'PC0000000000000000000A'

function tab(id: string, sessionId: string): BrowserTabInfo {
  return { id, sessionId, url: `https://example.com/${id}`, title: `Tab ${id}`, openedByAgent: true }
}

function control(sessionId: string, patch: Partial<BrowserControlState> = {}): BrowserControlState {
  return { sessionId, sessionTitle: 'Chat', agent: 'Claude', busy: false, active: false, takenOver: false, viewport: null, emulation: null, routes: [], ...patch }
}

function activity(id: number, label: string, status: BrowserActivity['status']): BrowserActivity {
  return { id, at: '2026-12-09T10:00:00.000Z', kind: 'click', label, status, sensitive: false, detail: null, durationMs: null, image: null }
}

function frame(n: number): BrowserFrame {
  return { url: `data:image/jpeg;base64,${n}`, width: 1280, height: 800 }
}

class Refused extends Error {
  readonly body = { code: 'forbidden', message: 'browser:next-frame is not for other devices' }
}

interface Ask {
  args: unknown[]
  resolve(value: unknown): void
  reject(error: Error): void
}

/** A computer that answers tabs and controls at once and holds each ask for a picture until the test answers it. */
class FakeRemote implements BrowserRemote {
  calls: { instance: string; ch: string; args: unknown[] }[] = []
  tabs: BrowserTabsState = { tabs: [tab('t1', 's1'), tab('t2', 's1'), tab('t3', 's2')], shown: { s1: 't2' } }
  controls: Record<string, BrowserControlState> = {}
  refuse = false
  asks: Ask[] = []

  async invoke(instance: string, ch: string, args: unknown[]): Promise<unknown> {
    this.calls.push({ instance, ch, args })
    if (this.refuse) throw new Refused()
    if (ch === BrowserInvoke.tabs) return this.tabs
    if (ch === BrowserInvoke.controls) return this.controls
    if (ch === BrowserInvoke.nextFrame) return new Promise((resolve, reject) => this.asks.push({ args, resolve, reject }))
    throw new Error(`no handler for ${ch}`)
  }

  /** The asks for pictures so far, as their arguments. */
  get asked(): unknown[][] {
    return this.calls.filter((c) => c.ch === BrowserInvoke.nextFrame).map((c) => c.args)
  }
}

async function setup(remote = new FakeRemote()) {
  const store = createBrowserStore(remote)
  store.show(PC)
  await store.load()
  return { remote, store }
}

/** Lets the store's promises run (and timers up to `ms`). */
async function settle(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('browser store', () => {
  it('finds the tab a chat’s agent works in: the one it drives, the one it drove last, the shown one', async () => {
    const { store } = await setup()
    expect(store.state.loaded).toBe(true)
    expect(store.agentTab('s1')).toBe('t2')
    expect(store.agentTab('s2')).toBe('t3')
    expect(store.agentTab('nobody')).toBeNull()

    store.onEvents(PC, [{ ch: BrowserEvent.control, args: ['t1', control('s1', { active: true })] }])
    expect(store.agentTab('s1')).toBe('t1')
    store.onEvents(PC, [{ ch: BrowserEvent.control, args: ['t2', control('s1', { busy: true })] }])
    expect(store.agentTab('s1')).toBe('t2')
    // Done with t2, still active in t1: t1. Neither drives: the one driven last.
    store.onEvents(PC, [{ ch: BrowserEvent.control, args: ['t2', control('s1')] }])
    expect(store.agentTab('s1')).toBe('t1')
    store.onEvents(PC, [
      { ch: BrowserEvent.control, args: ['t1', null] },
      { ch: BrowserEvent.tabs, args: [{ tabs: [tab('t1', 's1'), tab('t2', 's1')], shown: { s1: 't1' } }] },
    ])
    expect(store.controls.has('t1')).toBe(false)
    expect(store.agentTab('s1')).toBe('t2')
  })

  it('takes the controls the computer has at first, and who drove last among them', async () => {
    const remote = new FakeRemote()
    remote.controls = { t1: control('s1', { busy: true }) }
    const { store } = await setup(remote)
    expect(store.controls.get('t1')?.busy).toBe(true)
    store.onEvents(PC, [{ ch: BrowserEvent.control, args: ['t1', control('s1')] }])
    expect(store.agentTab('s1')).toBe('t1')
  })

  it('shows what the agent does right now; the end of an action replaces its line', async () => {
    const { store } = await setup()
    store.onEvents(PC, [
      { ch: BrowserEvent.activity, args: ['t1', activity(1, 'Öffnet example.com', 'done')] },
      { ch: BrowserEvent.activity, args: ['t1', activity(2, 'Klickt auf „Anmelden“', 'running')] },
      { ch: BrowserEvent.activity, args: ['t1', { ...activity(3, 'Konsole', 'warning'), kind: 'console' }] },
    ])
    expect(store.activity('t1')).toBe('Klickt auf „Anmelden“')
    store.onEvents(PC, [{ ch: BrowserEvent.activity, args: ['t1', activity(2, 'Klickt auf „Anmelden“', 'done')] }])
    expect(store.activity('t1')).toBeNull()
    expect(store.logs.get('t1')?.map((line) => line.id)).toEqual([1, 2, 3])
  })

  it('gets the computer’s browser events as the client lets them through', async () => {
    const { store } = await setup()
    const events = parseRemoteEvents({
      events: [
        { ch: BrowserEvent.tabs, args: [{ tabs: [{ ...tab('t1', 's1'), url: 'https://koch.example/', title: 'Was koch ich?' }], shown: { s1: 't1' } }] },
        { ch: BrowserEvent.control, args: ['t1', control('s1', { busy: true })] },
        { ch: BrowserEvent.activity, args: ['t1', activity(1, 'Öffnet koch.example', 'running')] },
      ],
    })
    store.onEvents(PC, (events ?? []) as RemoteBroadcast[])
    expect(store.tab('t1')?.title).toBe('Was koch ich?')
    expect(store.controls.get('t1')?.busy).toBe(true)
    expect(store.activity('t1')).toBe('Öffnet koch.example')
  })

  it('ignores the events of another computer and broken ones', async () => {
    const { store } = await setup()
    store.onEvents('OTHER', [{ ch: BrowserEvent.control, args: ['t1', control('s1', { busy: true })] }])
    store.onEvents(PC, [
      { ch: BrowserEvent.control, args: ['t1', { busy: true }] },
      { ch: BrowserEvent.activity, args: ['t1', { id: '1', label: 'x', status: 'running' }] },
      { ch: BrowserEvent.tabs, args: ['nonsense'] },
    ])
    expect(store.controls.size).toBe(0)
    expect(store.logs.size).toBe(0)
    expect(store.tabs.value).toHaveLength(3)
  })

  it('stays without the browser at a computer that refuses it (an older version)', async () => {
    const remote = new FakeRemote()
    remote.refuse = true
    const { store } = await setup(remote)
    expect(store.state).toMatchObject({ loaded: true, pictures: false })
    expect(store.agentTab('s1')).toBeNull()
  })

  it('asks for one picture at a time, the next after the last one’s number', async () => {
    const { remote, store } = await setup()
    const stop = store.watchFrames('t1')
    const second = store.watchFrames('t1')
    await settle()
    expect(remote.asked).toEqual([['t1', null]])

    remote.asks.shift()!.resolve({ seq: 41, frame: frame(1) })
    await settle()
    expect(store.frames.get('t1')).toEqual(frame(1))
    expect(remote.asked).toEqual([['t1', null], ['t1', 41]])

    // Held at the computer for a while, then none: it asks again at once.
    await settle(20_000)
    remote.asks.shift()!.resolve(null)
    await settle()
    expect(remote.asked).toHaveLength(3)
    expect(remote.asked[2]).toEqual(['t1', 41])

    // Watched by two cards, it stops with the last of them.
    stop()
    remote.asks.shift()!.resolve({ seq: 42, frame: frame(2) })
    await settle()
    expect(remote.asked).toHaveLength(4)
    second()
    remote.asks.shift()!.resolve({ seq: 43, frame: frame(3) })
    await settle(60_000)
    expect(remote.asked).toHaveLength(4)
    // The picture that was on its way still counts.
    expect(store.frames.get('t1')).toEqual(frame(3))
  })

  it('waits a moment after a null that came at once, and after failures', async () => {
    const { remote, store } = await setup()
    const stop = store.watchFrames('t1')
    await settle()
    // The chat isn't watched at the computer yet: null at once.
    remote.asks.shift()!.resolve(null)
    await settle(1999)
    expect(remote.asked).toHaveLength(1)
    await settle(1)
    expect(remote.asked).toHaveLength(2)

    remote.asks.shift()!.reject(new Error('timeout'))
    await settle(1999)
    expect(remote.asked).toHaveLength(2)
    await settle(1)
    expect(remote.asked).toHaveLength(3)
    remote.asks.shift()!.reject(new Error('offline'))
    await settle(3999)
    expect(remote.asked).toHaveLength(3)
    await settle(1)
    expect(remote.asked).toHaveLength(4)

    // Stopped while it waits: no ask after.
    remote.asks.shift()!.reject(new Error('offline'))
    await settle()
    stop()
    await settle(60_000)
    expect(remote.asked).toHaveLength(4)
  })

  it('stops asking at a computer without pictures, and asks again after it came back', async () => {
    const { remote, store } = await setup()
    const stop = store.watchFrames('t1')
    await settle()
    remote.asks.shift()!.reject(new Refused())
    await settle(60_000)
    expect(store.state.pictures).toBe(false)
    expect(remote.asked).toHaveLength(1)

    // Restarted, perhaps as a newer version.
    await store.resync(PC)
    await settle()
    expect(store.state.pictures).toBe(true)
    expect(remote.asked).toHaveLength(2)
    stop()
  })

  it('reads the tabs anew after a gap, also when the first read failed', async () => {
    const remote = new FakeRemote()
    const store = createBrowserStore(remote)
    store.show(PC)
    // Before a card asked, a gap reads nothing.
    await store.resync(PC)
    expect(remote.calls).toHaveLength(0)

    const invoke = remote.invoke.bind(remote)
    remote.invoke = () => Promise.reject(new Error('offline'))
    await store.load()
    expect(store.state.loaded).toBe(false)
    remote.invoke = invoke
    await store.resync(PC)
    expect(store.state.loaded).toBe(true)
    expect(store.tabs.value).toHaveLength(3)
  })

  it('forgets the computer before, its asks too', async () => {
    const { remote, store } = await setup()
    store.watchFrames('t1')
    await settle()
    store.onEvents(PC, [{ ch: BrowserEvent.control, args: ['t1', control('s1', { busy: true })] }])
    store.show('OTHER')
    remote.asks.shift()!.resolve({ seq: 1, frame: frame(1) })
    await settle(60_000)
    expect(store.frames.size).toBe(0)
    expect(store.controls.size).toBe(0)
    expect(store.state.loaded).toBe(false)
    expect(remote.asked).toHaveLength(1)
  })

  it('keeps the page a card showed, for when the agent closed its tab', async () => {
    const { store } = await setup()
    store.keepPlace('b1', tab('t1', 's1'))
    store.onEvents(PC, [{ ch: BrowserEvent.tabs, args: [{ tabs: [], shown: {} }] }])
    expect(store.agentTab('s1')).toBeNull()
    expect(store.places.get('b1')).toEqual({ url: 'https://example.com/t1', title: 'Tab t1' })
    store.show('OTHER')
    expect(store.places.size).toBe(0)
  })

  it('keeps the pictures of a few cards, the newest', async () => {
    const { store } = await setup()
    for (let i = 0; i < 20; i++) store.keepStill(`b${i}`, frame(i))
    expect(store.stills.size).toBe(16)
    expect(store.stills.has('b3')).toBe(false)
    expect(store.stills.get('b19')).toEqual(frame(19))
  })
})
