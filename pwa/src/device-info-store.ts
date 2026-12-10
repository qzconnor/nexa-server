import { onScopeDispose, reactive, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { remote, selfInfo } from './client'
import type { LinkDevice } from './client/link-service'
import { linkState } from './link'
import { DEVICE_INFO_POLL_MS, isDeviceKind, parseDeviceInfo, parseSpeedTest, type DeviceInfo, type DeviceKind } from './shared/device-info'

/**
 * What the devices of the namespace tell about themselves (`shared/device-info.ts`), asked every few
 * seconds while something on screen shows them (`useDeviceInfo`), and never otherwise: each look at
 * another device is a message over the server. What each device is (PC, laptop, phone) is kept, so the
 * right icon shows while it is offline. As `stores/device-info.ts` of the app.
 */

export interface DeviceInfoEntry {
  info: DeviceInfo | null
  /** When `info` came, by this page's clock: its `online` counts from then. */
  at: number
  error: string | null
}

const KINDS_KEY = 'nexa.deviceKinds'

export const deviceInfos = reactive(new Map<string, DeviceInfoEntry>())
/** The devices whose speed test runs now. */
export const speedTesting = reactive(new Set<string>())
const kinds = ref<Record<string, DeviceKind>>(storedKinds())
/** How many views show each device. */
const shown = new Map<string, number>()
const asking = new Set<string>()
let timer: ReturnType<typeof setInterval> | null = null

function storedKinds(): Record<string, DeviceKind> {
  try {
    const raw = JSON.parse(localStorage.getItem(KINDS_KEY) ?? '{}') as unknown
    if (typeof raw !== 'object' || raw === null) return {}
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, DeviceKind] => isDeviceKind(e[1])))
  } catch {
    return {}
  }
}

function isSelf(id: string): boolean {
  return id === linkState.value.instance
}

/** Can be asked now: this device always, another while both are connected and it proved it's a member. */
export function reachable(id: string): boolean {
  if (isSelf(id)) return true
  const state = linkState.value
  const device = state.devices.find((d) => d.id === id)
  return state.status === 'online' && !!device?.online && device.trusted
}

async function read(id: string): Promise<DeviceInfo> {
  if (isSelf(id)) return selfInfo.info()
  const info = parseDeviceInfo(await remote.request(id, 'device.info', {}))
  if (!info) throw new Error('Das Gerät hat keine lesbare Antwort geschickt.')
  return info
}

async function ask(id: string): Promise<void> {
  if (asking.has(id) || !reachable(id)) return
  asking.add(id)
  try {
    const info = await read(id)
    deviceInfos.set(id, { info, at: Date.now(), error: null })
    if (info.kind && kinds.value[id] !== info.kind) {
      kinds.value = { ...kinds.value, [id]: info.kind }
      try {
        localStorage.setItem(KINDS_KEY, JSON.stringify(kinds.value))
      } catch {
        // Storage off (private mode): only for this page.
      }
    }
  } catch (error) {
    // What came before stays: one lost answer over the server shouldn't empty the card.
    const before = deviceInfos.get(id)
    deviceInfos.set(id, { info: before?.info ?? null, at: before?.at ?? 0, error: error instanceof Error ? error.message : String(error) })
  } finally {
    asking.delete(id)
  }
}

function tick(): void {
  // A page in the background looks at nothing.
  if (document.visibilityState === 'hidden') return
  for (const id of shown.keys()) void ask(id)
}

/** Shows the devices as long as the returned function isn't called; asks at once for those new. */
function show(ids: readonly string[]): () => void {
  for (const id of ids) {
    const count = shown.get(id) ?? 0
    shown.set(id, count + 1)
    if (!count) void ask(id)
  }
  timer ??= setInterval(tick, DEVICE_INFO_POLL_MS)
  return () => {
    for (const id of ids) {
      const count = (shown.get(id) ?? 1) - 1
      if (count > 0) shown.set(id, count)
      else shown.delete(id)
    }
    if (!shown.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** What a device is: as it said last, else as its role suggests. */
export function deviceKind(device: Pick<LinkDevice, 'id' | 'role'>): DeviceKind {
  return deviceInfos.get(device.id)?.info?.kind ?? kinds.value[device.id] ?? (device.role === 'host' ? 'desktop' : 'phone')
}

/** Runs a speed test on a device (about 20 s); its result shows at once. Throws its error for the user. */
export async function runSpeedTest(id: string): Promise<void> {
  if (speedTesting.has(id)) return
  speedTesting.add(id)
  try {
    const speed = parseSpeedTest(await remote.request(id, 'device.speedtest', {}))
    if (!speed) throw new Error('Das Gerät hat keine lesbare Antwort geschickt.')
    // Shown at once: the asking after it can get lost over the server, the result shouldn't.
    const entry = deviceInfos.get(id)
    if (entry?.info) deviceInfos.set(id, { ...entry, info: { ...entry.info, net: { ...entry.info.net, speed } } })
    await ask(id)
  } finally {
    speedTesting.delete(id)
  }
}

/** The info of these devices, asked for while the calling component lives. */
export function useDeviceInfo(ids: MaybeRefOrGetter<readonly string[]>): void {
  let hide: (() => void) | null = null
  watch(
    () => [...toValue(ids)].sort().join(' '),
    () => {
      hide?.()
      hide = show(toValue(ids))
    },
    { immediate: true },
  )
  onScopeDispose(() => hide?.())
}
