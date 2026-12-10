import { describe, expect, it } from 'vitest'
import type { DeviceInfo } from '@shared/device-info'
import { RemoteKind } from '@shared/remote'
import { RemoteAnswers } from './remote-answers'

const INFO: DeviceInfo = {
  kind: 'phone',
  os: 'Android 15',
  version: '0.2.0',
  cpu: null,
  memory: null,
  battery: null,
  uptime: null,
  online: 1_000,
  net: { ping: 20, rx: null, tx: null, type: null, speed: null },
  speedTest: false,
}

function setup(info: () => Promise<DeviceInfo> = async () => INFO) {
  const sent: { to: string; kind: string; data: unknown }[] = []
  const answers = new RemoteAnswers({
    sendToDevice: async (to, kind, data) => {
      sent.push({ to, kind, data })
      return 'm1'
    },
    info,
  })
  return { answers, sent }
}

describe('RemoteAnswers', () => {
  it('answers device.info with what this device tells', async () => {
    const { answers, sent } = setup()
    await answers.answer('pc', 'r1', { m: 'device.info', p: {} })
    expect(sent).toEqual([{ to: 'pc', kind: RemoteKind.response, data: { re: 'r1', r: INFO } }])
  })

  it('refuses the speed test and what only a device with chats answers', async () => {
    const { answers, sent } = setup()
    await answers.answer('pc', 'r1', { m: 'device.speedtest', p: {} })
    await answers.answer('pc', 'r2', { m: 'hello', p: {} })
    expect(sent.map((s) => s.data)).toEqual([
      { re: 'r1', e: { code: 'not-found', message: expect.any(String) } },
      { re: 'r2', e: { code: 'not-found', message: expect.any(String) } },
    ])
  })

  it('says what it can’t read and what went wrong', async () => {
    const { answers, sent } = setup(() => Promise.reject(new Error('broken')))
    await answers.answer('pc', 'r1', { m: 'nope' })
    await answers.answer('pc', 'r2', { m: 'device.info', p: {} })
    expect(sent.map((s) => s.data)).toEqual([
      { re: 'r1', e: { code: 'bad-request', message: expect.any(String) } },
      { re: 'r2', e: { code: 'failed', message: 'broken' } },
    ])
  })
})
