import MarkdownIt from 'markdown-it'
import { chatRefAt } from '../shared/chat-refs'

/**
 * Markdown of the chats, as the app renders it (its useMarkdown.ts): raw HTML off, so the output is
 * safe for v-html even though an agent's answer may hold anything. What differs is what a page can't do:
 * pictures from other hosts (the CSP allows none, and fetching them would tell those hosts who reads),
 * and links to files on the computer.
 */
function createRenderer(breaks: boolean) {
  const md = new MarkdownIt({ html: false, linkify: true, breaks, typographer: false })
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    // An agent's link to another chat (`[Titel](nexa-chat:ID)`), as in the app: the same mark as `#Name`
    // while the chat is there; else only its text, as nothing would open.
    const chat = CHAT_LINK.exec(String(tokens[idx]!.attrGet('href') ?? ''))?.[1]
    if (chat !== undefined) {
      const known = !!(env as MarkdownEnv | undefined)?.chats?.has(chat)
      const close = closingLink(tokens, idx)
      if (close) close.meta = { chatLink: known }
      if (!known) return ''
      const label = tokens[idx + 1]
      const hash = label?.type === 'text' && label.content.startsWith('#') ? '' : ' data-hash'
      return `<span class="chat-ref" data-chat="${md.utils.escapeHtml(chat)}" role="link" tabindex="0"${hash}>`
    }
    tokens[idx]!.attrSet('target', '_blank')
    tokens[idx]!.attrSet('rel', 'noopener noreferrer')
    return self.renderToken(tokens, idx, options)
  }
  md.renderer.rules.link_close = (tokens, idx, options, _env, self) => {
    const meta = tokens[idx]!.meta as { chatLink?: boolean } | null
    if (meta && 'chatLink' in meta) return meta.chatLink ? '</span>' : ''
    return self.renderToken(tokens, idx, options)
  }
  // A picture as a link to it, named by its alt text: tapping it opens the picture in the browser.
  md.renderer.rules.image = (tokens, idx) => {
    const token = tokens[idx]!
    const src = String(token.attrGet('src') ?? '')
    const alt = token.children?.length ? md.renderer.renderInlineAsText(token.children, md.options, {}) : token.content
    const label = md.utils.escapeHtml(alt || src)
    if (!/^https?:\/\//i.test(src)) return label
    return `<a href="${md.utils.escapeHtml(src)}" target="_blank" rel="noopener noreferrer">${label}</a>`
  }
  // Tables in a frame of their own that scrolls sideways: a phone is narrower than most.
  md.renderer.rules.table_open = () => '<div class="md-table"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'
  // `#Name` of another chat (shared/chat-refs.ts), as in the app: only where the text comes with chats to
  // name (a message of the chat) and the name is one of them, a mark that opens the chat
  // (MarkdownText.vue). Others stay text, and code spans are taken by their own rule before this one
  // sees their `#`.
  md.inline.ruler.before('emphasis', 'chat_ref', (state, silent) => {
    const chats = (state.env as MarkdownEnv | undefined)?.chats
    if (!chats) return false
    const found = chatRefAt(state.src, state.pos, chats.resolve)
    if (!found) return false
    if (!silent) {
      const token = state.push('chat_ref', '', 0)
      token.content = state.src.slice(state.pos, found.end)
      token.meta = { chat: found.target }
    }
    state.pos = found.end
    return true
  })
  md.renderer.rules.chat_ref = (tokens, idx) => {
    const token = tokens[idx]!
    const chat = md.utils.escapeHtml(String((token.meta as { chat: string }).chat))
    return `<span class="chat-ref" data-chat="${chat}" role="link" tabindex="0">${md.utils.escapeHtml(token.content)}</span>`
  }
  return md
}

/** `nexa-chat:ID`, also written as a URL (`nexa-chat://ID`). */
const CHAT_LINK = /^nexa-chat:(?:\/\/)?([^\s/?#]+)\/?$/i

/** The `link_close` of the link that opens at `idx`. */
function closingLink(tokens: { type: string }[], idx: number): { meta: unknown } | null {
  for (let i = idx + 1; i < tokens.length; i++) if (tokens[i]!.type === 'link_close') return tokens[i] as { type: string; meta: unknown }
  return null
}

/** The chats a message may name (`useChatRefs`): `#Name` by its title, an agent's `nexa-chat:ID` link by its id. */
export interface MarkdownChats {
  /** The id of the chat a `#` reference names, or null. */
  resolve(name: string): string | null
  /** Whether there is a chat with this id. */
  has(id: string): boolean
}

/** What a text brings to its rendering. */
export interface MarkdownEnv {
  /** Only messages of the chat have them. */
  chats?: MarkdownChats
}

const renderers = new Map<boolean, ReturnType<typeof createRenderer>>()

/** HTML of `source`; `breaks`: every line break counts, as in what a user typed. */
export function renderMarkdown(source: string, breaks = false, env?: MarkdownEnv): string {
  let md = renderers.get(breaks)
  if (!md) renderers.set(breaks, (md = createRenderer(breaks)))
  // A fresh env each time: markdown-it keeps link references in it.
  return md.render(source, { ...env })
}
