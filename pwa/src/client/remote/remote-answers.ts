import type { DeviceInfo } from '@shared/device-info'
import { parseRemoteRequest, RemoteKind, type RemoteResponse } from '@shared/remote'

export interface RemoteAnswersDeps {
  sendToDevice(to: string, kind: string, data: unknown): Promise<string | null>
  /** What this device tells about itself. */
  info(): Promise<DeviceInfo>
  log?: (message: string) => void
}

/**
 * The requests this browser answers as a controller: only what it is and how it is doing (`device.info`),
 * which every member may ask. Everything else is for a device with chats, the speed test included; the
 * asking device hears so at once, not only when its request times out.
 */
export class RemoteAnswers {
  constructor(private readonly deps: RemoteAnswersDeps) {}

  /** An `rc.request` of the member `from`; `id` is its message's id, which the answer names. */
  async answer(from: string, id: string, data: unknown): Promise<void> {
    const request = parseRemoteRequest(data)
    let response: RemoteResponse
    if (!request) response = { re: id, e: { code: 'bad-request', message: 'not a request this device knows' } }
    else if (request.m !== 'device.info') response = { re: id, e: { code: 'not-found', message: `a browser does not answer ${request.m}` } }
    else {
      try {
        response = { re: id, r: await this.deps.info() }
      } catch (error) {
        response = { re: id, e: { code: 'failed', message: error instanceof Error ? error.message : String(error) } }
      }
    }
    try {
      await this.deps.sendToDevice(from, RemoteKind.response, response)
    } catch (error) {
      this.deps.log?.(`remote: answer to ${from} not sent: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}
