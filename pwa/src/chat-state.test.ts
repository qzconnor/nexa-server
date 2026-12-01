import { describe, expect, it } from 'vitest'
import { chatState, groupState } from './chat-state'
import type { SessionMeta } from './shared/types'

function meta(patch: Partial<SessionMeta> = {}): SessionMeta {
  return {
    id: 'a',
    projectId: 'p1',
    title: 'Chat',
    titleSource: 'user',
    provider: 'claude',
    model: 'opus',
    effort: 'high',
    permissionMode: 'ask',
    createdAt: 1,
    updatedAt: 1,
    cli: {},
    ...patch,
  }
}

describe('chat state', () => {
  it('names what a chat does now, its runtime before what is left to read', () => {
    expect(chatState(meta(), { status: 'idle', connected: false })).toBe(null)
    expect(chatState(meta(), { status: 'starting', connected: false })).toBe('running')
    expect(chatState(meta(), { status: 'waiting', connected: true })).toBe('waiting')
    expect(chatState(meta(), { status: 'error', connected: false })).toBe('error')
  })

  it('shows one spinner for a group at work and a dot for the most urgent of the rest', () => {
    expect(groupState([])).toEqual({ running: false, signal: null })
    expect(groupState(['running', null])).toEqual({ running: true, signal: null })
    expect(groupState(['unread', 'error', 'running'])).toEqual({ running: true, signal: 'error' })
    expect(groupState(['unread', 'waiting', 'error'])).toEqual({ running: false, signal: 'waiting' })
  })
})
