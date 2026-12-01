import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import type { HostStore } from '../host-store'
import type { AppSettings, Project, SessionMeta } from '../shared/types'
import { chatChoices, chatNameIndex, useChatRefs } from './useChatRefs'

function meta(id: string, title: string, updatedAt: number, extra: Partial<SessionMeta> = {}): SessionMeta {
  return { id, title, updatedAt, projectId: 'p1', provider: 'claude', ...extra } as SessionMeta
}

const metas = [
  meta('a', 'Nexa-Server', 3),
  meta('b', 'Code Review', 5, { projectId: 'p2' }),
  meta('c', 'nexa-server', 9, { archived: true }),
  meta('d', 'Nexa-Server', 1),
  meta('e', '   ', 7),
]
const projects = [{ id: 'p1', name: 'nexa' }, { id: 'p2', name: 'nexa-app' }] as Project[]

describe('chatNameIndex', () => {
  it('names the current and latest first, case and accents folded', () => {
    const index = chatNameIndex(metas)
    expect(index.get('nexa-server')).toEqual(['a', 'd', 'c'])
    expect(index.get('code review')).toEqual(['b'])
    expect(index.has('')).toBe(false)
  })
})

describe('chatChoices', () => {
  it('offers the other current chats with a title, the latest first, with their project', () => {
    expect(chatChoices(metas, projects, 'a')).toEqual([
      { id: 'b', title: 'Code Review', provider: 'claude', project: 'nexa-app' },
      { id: 'd', title: 'Nexa-Server', provider: 'claude', project: 'nexa' },
    ])
  })
})

describe('useChatRefs', () => {
  function store(settings: Partial<AppSettings> | null) {
    return { sessions: shallowRef(metas), projects: shallowRef(projects), limits: { settings } } as unknown as HostStore
  }

  it('resolves a name to another chat than the own one, and knows the chats by id', () => {
    const refs = useChatRefs(store(null), 'a')
    expect(refs.resolve('#nope')).toBeNull()
    expect(refs.resolve('NEXA-server')).toBe('d')
    expect(refs.resolve('„Code Review“')).toBe('b')
    expect(refs.links.resolve('Code Review')).toBe('b')
    expect(refs.links.has('c')).toBe(true)
    expect(refs.links.has('weg')).toBe(false)
    expect(refs.title('b')).toBe('Code Review')
  })

  it('is on only while the computer gives its agents the chat tools', () => {
    expect(useChatRefs(store(null), 'a').enabled.value).toBe(false)
    const tools = (chatTools: boolean) => ({ tools: { chatTools, disabled: [] } }) as unknown as AppSettings
    expect(useChatRefs(store(tools(false)), 'a').enabled.value).toBe(false)
    expect(useChatRefs(store(tools(true)), 'a').enabled.value).toBe(true)
  })
})
