import type { DeviceInfo, DeviceKind } from './shared/device-info'

/**
 * What this browser tells the other devices about itself (`device.info`, shared/device-info.ts): only what
 * a page may know. No load, memory or uptime, no speed test; the battery where the browser tells it.
 */

/** A browser's `navigator.userAgentData` (Chromium), as far as it is read here. */
interface UserAgentData {
  mobile?: boolean
  platform?: string
  getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: string }>
}

interface BatteryLike {
  level: number
  charging: boolean
  chargingTime: number
}

/** The parts of `navigator` read here; most are in some browsers only. */
export interface NavigatorLike {
  userAgent: string
  maxTouchPoints?: number
  hardwareConcurrency?: number
  userAgentData?: UserAgentData
  connection?: { type?: string; effectiveType?: string }
  getBattery?(): Promise<BatteryLike>
}

/** What decides the kind of device a browser runs on. */
export interface BrowserFacts {
  userAgent: string
  /** `userAgentData.mobile`, where the browser has it. */
  mobile: boolean | null
  maxTouchPoints: number
  /** The screen's shorter side in CSS pixels. */
  shortSide: number
}

/** A touch screen at least this wide on its shorter side is a tablet's, not a phone's. */
const TABLET_SIDE = 600

export function deviceKindOf(facts: BrowserFacts): DeviceKind {
  const ua = facts.userAgent
  // iPadOS asks for desktop pages and calls itself a Mac; only its touch screen gives it away.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && facts.maxTouchPoints > 1)) return 'tablet'
  if (facts.mobile ?? /Mobi|iPhone|iPod/.test(ua)) return facts.shortSide >= TABLET_SIDE ? 'tablet' : 'phone'
  // Android's browsers leave out „Mobile“ on tablets.
  if (/Android/.test(ua) && facts.maxTouchPoints > 0) return 'tablet'
  return 'browser'
}

/** „14.0.0“ → „14“, „15.2.0“ → „15.2“, „17_4_1“ → „17.4“. */
function shortVersion(raw: string): string {
  const parts = raw.split(/[._]/).slice(0, 2)
  if (parts.length > 1 && parts[1] === '0') parts.pop()
  return parts.join('.')
}

const PLATFORMS: Record<string, string> = {
  Windows: 'Windows',
  macOS: 'macOS',
  Android: 'Android',
  Linux: 'Linux',
  'Chrome OS': 'ChromeOS',
  ChromeOS: 'ChromeOS',
  iOS: 'iOS',
}

function platformFromUserAgent(ua: string): string | null {
  if (/Windows/.test(ua)) return 'Windows'
  if (/Android/.test(ua)) return 'Android'
  if (/CrOS/.test(ua)) return 'ChromeOS'
  if (/Macintosh|Mac OS X/.test(ua)) return 'macOS'
  if (/Linux/.test(ua)) return 'Linux'
  return null
}

/**
 * The system, as exact as the browser tells: Chromium names it in `userAgentData` and, asked, its
 * version; the user agent of the others names fewer (Chromium's own is frozen: „Android 10“, „Windows NT 10.0“).
 */
export function osOf(facts: { userAgent: string; maxTouchPoints: number; platform: string | null; platformVersion: string | null }): string | null {
  const ua = facts.userAgent
  const version = facts.platformVersion && /^\d+([._]\d+)*$/.test(facts.platformVersion) ? facts.platformVersion : null
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && facts.maxTouchPoints > 1)) {
    const name = /iPhone|iPod/.test(ua) ? 'iOS' : 'iPadOS'
    // Safari's version is the system's; the user agent's „OS 18_6“ stays put since iOS 26.
    const found = /Version\/(\d+(?:\.\d+)*)/.exec(ua) ?? / OS (\d+(?:_\d+)*)/.exec(ua)
    return found ? `${name} ${shortVersion(found[1]!)}` : name
  }
  const name = (facts.platform ? PLATFORMS[facts.platform] : undefined) ?? platformFromUserAgent(ua)
  if (!name) return null
  if (name === 'Windows') {
    const major = version ? Number(version.split('.')[0]) : 0
    // Chromium's `platformVersion` of Windows: 13 and up is Windows 11, below Windows 10.
    return major >= 13 ? 'Windows 11' : major >= 1 ? 'Windows 10' : 'Windows'
  }
  if (name === 'macOS' && version) return `macOS ${shortVersion(version)}`
  if (name === 'Android') {
    // Without userAgentData the user agent's version is the real one (Firefox), with it a frozen one.
    const raw = version ?? (facts.platform === null ? (/Android (\d+(?:\.\d+)*)/.exec(ua)?.[1] ?? null) : null)
    return raw ? `Android ${shortVersion(raw)}` : 'Android'
  }
  return name
}

export interface SelfInfoDeps {
  /** The web app's version. */
  version: string
  /** Round trip to the server now, in ms; null while not connected. */
  ping(): Promise<number | null>
  /** Since when this page is logged in at the server; null while it isn't. */
  onlineSince(): number | null
  navigator: NavigatorLike
  screen: { width: number; height: number }
  now?: () => number
}

/** What this browser tells about itself; built once per page, the battery and the network read each time. */
export class SelfInfo {
  private platformVersion: Promise<string | null> | null = null
  private battery: Promise<BatteryLike | null> | null = null

  constructor(private readonly deps: SelfInfoDeps) {}

  async info(): Promise<DeviceInfo> {
    const nav = this.deps.navigator
    const maxTouchPoints = nav.maxTouchPoints ?? 0
    const data = nav.userAgentData
    this.platformVersion ??= (data?.getHighEntropyValues?.(['platformVersion']) ?? Promise.resolve(null)).then(
      (values) => values?.platformVersion ?? null,
      () => null,
    )
    this.battery ??= nav.getBattery ? nav.getBattery().catch(() => null) : Promise.resolve(null)
    const [platformVersion, battery, ping] = await Promise.all([this.platformVersion, this.battery, this.deps.ping().catch(() => null)])
    const since = this.deps.onlineSince()
    const now = (this.deps.now ?? Date.now)()
    const cores = nav.hardwareConcurrency
    return {
      kind: deviceKindOf({
        userAgent: nav.userAgent,
        mobile: typeof data?.mobile === 'boolean' ? data.mobile : null,
        maxTouchPoints,
        shortSide: Math.min(this.deps.screen.width, this.deps.screen.height),
      }),
      os: osOf({ userAgent: nav.userAgent, maxTouchPoints, platform: data?.platform || null, platformVersion }),
      version: this.deps.version,
      cpu: typeof cores === 'number' && cores >= 1 ? { model: null, cores, load: null } : null,
      memory: null,
      battery: batteryOf(battery),
      uptime: null,
      online: since === null ? null : Math.max(0, now - since),
      net: { ping, rx: null, tx: null, type: nav.connection?.type ?? nav.connection?.effectiveType ?? null, speed: null },
      speedTest: false,
    }
  }
}

/**
 * The battery as it is now (the browser's object stays up to date). A computer without one tells of a
 * full one that is charging; a full one on the charger says nothing either, so neither shows.
 */
function batteryOf(battery: BatteryLike | null): DeviceInfo['battery'] {
  if (!battery || !Number.isFinite(battery.level)) return null
  if (battery.charging && battery.level >= 1 && battery.chargingTime === 0) return null
  return { level: Math.min(1, Math.max(0, battery.level)), charging: battery.charging }
}
