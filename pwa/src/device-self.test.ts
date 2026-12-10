import { describe, expect, it } from 'vitest'
import { deviceKindOf, osOf, SelfInfo, type NavigatorLike } from './device-self'
import { parseDeviceInfo } from './shared/device-info'

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

describe('deviceKindOf', () => {
  const kind = (userAgent: string, more: { mobile?: boolean | null; maxTouchPoints?: number; shortSide?: number } = {}) =>
    deviceKindOf({ userAgent, mobile: more.mobile ?? null, maxTouchPoints: more.maxTouchPoints ?? 0, shortSide: more.shortSide ?? 1080 })

  it('tells phones, tablets and computers apart', () => {
    expect(kind(UA.iphone, { maxTouchPoints: 5, shortSide: 393 })).toBe('phone')
    expect(kind(UA.androidChrome, { mobile: true, maxTouchPoints: 5, shortSide: 412 })).toBe('phone')
    expect(kind(UA.androidFirefox, { maxTouchPoints: 5, shortSide: 412 })).toBe('phone')
    expect(kind(UA.androidTablet, { mobile: false, maxTouchPoints: 10, shortSide: 800 })).toBe('tablet')
    expect(kind(UA.windowsChrome, { mobile: false })).toBe('browser')
    expect(kind(UA.windowsFirefox, { maxTouchPoints: 10 })).toBe('browser')
    expect(kind(UA.mac)).toBe('browser')
  })

  it('sees an iPad that asks for desktop pages by its touch screen', () => {
    expect(kind(UA.ipadDesktop, { maxTouchPoints: 5, shortSide: 820 })).toBe('tablet')
  })

  it('takes a large mobile screen for a tablet', () => {
    expect(kind(UA.androidChrome, { mobile: true, maxTouchPoints: 5, shortSide: 768 })).toBe('tablet')
  })
})

describe('osOf', () => {
  const os = (userAgent: string, platform: string | null = null, platformVersion: string | null = null, maxTouchPoints = 0) =>
    osOf({ userAgent, maxTouchPoints, platform, platformVersion })

  it('names iOS by Safari’s version, else by the user agent', () => {
    expect(os(UA.iphone)).toBe('iOS 26')
    expect(os(UA.iphoneChrome)).toBe('iOS 17.4')
    expect(os(UA.ipadDesktop, null, null, 5)).toBe('iPadOS 17.4')
  })

  it('takes Chromium’s platform version over its frozen user agent', () => {
    expect(os(UA.windowsChrome, 'Windows', '15.0.0')).toBe('Windows 11')
    expect(os(UA.windowsChrome, 'Windows', '10.0.0')).toBe('Windows 10')
    expect(os(UA.windowsChrome, 'Windows', null)).toBe('Windows')
    expect(os(UA.androidChrome, 'Android', '15.0.0')).toBe('Android 15')
    expect(os(UA.androidChrome, 'Android', null)).toBe('Android')
    expect(os(UA.mac, 'macOS', '15.2.0')).toBe('macOS 15.2')
  })

  it('reads the user agent of browsers without userAgentData', () => {
    expect(os(UA.androidFirefox)).toBe('Android 14')
    expect(os(UA.windowsFirefox)).toBe('Windows')
    expect(os('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Linux')
    expect(os('something else')).toBeNull()
  })
})

describe('SelfInfo', () => {
  function self(nav: Partial<NavigatorLike>, more: { ping?: number | null; since?: number | null } = {}) {
    return new SelfInfo({
      version: '0.2.0',
      ping: async () => more.ping ?? null,
      onlineSince: () => more.since ?? null,
      navigator: { userAgent: UA.androidChrome, ...nav },
      screen: { width: 412, height: 915 },
      now: () => 10_000,
    })
  }

  it('tells what a browser knows, in a shape the others take', async () => {
    const info = await self(
      {
        maxTouchPoints: 5,
        hardwareConcurrency: 8,
        userAgentData: { mobile: true, platform: 'Android', getHighEntropyValues: async () => ({ platformVersion: '15.0.0' }) },
        connection: { type: 'wifi', effectiveType: '4g' },
        getBattery: async () => ({ level: 0.42, charging: false, chargingTime: Infinity }),
      },
      { ping: 38, since: 4_000 },
    ).info()
    expect(info).toEqual({
      kind: 'phone',
      os: 'Android 15',
      version: '0.2.0',
      cpu: { model: null, cores: 8, load: null },
      memory: null,
      battery: { level: 0.42, charging: false },
      uptime: null,
      online: 6_000,
      net: { ping: 38, rx: null, tx: null, type: 'wifi', speed: null },
      speedTest: false,
    })
    expect(parseDeviceInfo(JSON.parse(JSON.stringify(info)))).toEqual(info)
  })

  it('leaves out what the browser doesn’t tell', async () => {
    const info = await self({ userAgent: UA.windowsFirefox, connection: { effectiveType: '4g' } }).info()
    expect(info).toMatchObject({ kind: 'browser', os: 'Windows', cpu: null, battery: null, online: null, net: { ping: null, type: '4g' } })
  })

  it('shows no battery for a computer whose browser makes one up', async () => {
    const info = await self({ userAgent: UA.windowsChrome, getBattery: async () => ({ level: 1, charging: true, chargingTime: 0 }) }).info()
    expect(info.battery).toBeNull()
  })

  it('answers even when the browser refuses its details', async () => {
    const info = await self({
      userAgentData: { mobile: true, platform: 'Android', getHighEntropyValues: () => Promise.reject(new Error('no')) },
      getBattery: () => Promise.reject(new Error('no')),
    }).info()
    expect(info).toMatchObject({ kind: 'phone', os: 'Android', battery: null })
  })
})
