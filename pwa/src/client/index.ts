import { RemoteKind } from '@shared/remote'
import { SelfInfo } from '../device-self'
import { LinkService } from './link-service'
import { RemoteAnswers } from './remote/remote-answers'
import { RemoteClient } from './remote/remote-client'

// Protocol-level only, like the desktop's log: ids, kinds and errors, never content.
const log = (message: string) => console.debug(`[nexa] ${message}`)

/** The pairing of this page; with Vite in development the server is the one the code names. */
export const link = new LinkService({ serverUrl: location.origin, anyServer: import.meta.env.DEV, log })

/** This device as a controller of the computers (`rc.request` out, `rc.response` and `rc.events` back). */
export const remote = new RemoteClient({
  link: { sendToDevice: (to, kind, data) => link.sendToDevice(to, kind, data), online: () => link.online() },
  log,
})

/** What this browser tells the other devices about itself (`device.info`), and this page's settings. */
export const selfInfo = new SelfInfo({
  version: __NEXA_VERSION__,
  ping: () => link.ping(),
  onlineSince: () => link.onlineSince(),
  navigator,
  screen,
})

const answers = new RemoteAnswers({ sendToDevice: (to, kind, data) => link.sendToDevice(to, kind, data), info: () => selfInfo.info(), log })

// The only request a controller answers is what it is (`device.info`); the rest are answers and events.
link.on('deviceMessage', (from, kind, id, data) => {
  if (kind === RemoteKind.request) void answers.answer(from, id, data)
  else remote.onDeviceMessage(from, kind, data)
})
link.on('deviceSendFailed', (id, code) => remote.onSendFailed(id, code))
link.on('connected', () => remote.onConnected())
// Answers would come on the connection that went: what waits for one fails now, not after its timeout.
link.on('disconnected', () => remote.onDisconnected())
link.on('deviceStatus', (id, online) => remote.onDeviceStatus(id, online))
