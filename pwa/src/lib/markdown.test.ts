import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('markdown', () => {
  it('never lets raw HTML through', () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> <script>alert(1)</script>\n\n<b>fett</b>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('opens links in a new tab and drops scripts as links', () => {
    expect(renderMarkdown('[Seite](https://example.com)')).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">Seite</a>')
    expect(renderMarkdown('[x](javascript:alert(1))')).not.toContain('<a')
    // Files on the computer: nothing a page could open.
    expect(renderMarkdown('[Datei](file:///C:/x.txt)')).not.toContain('<a')
  })

  it('shows pictures as links, never loads them', () => {
    const html = renderMarkdown('![Ein Bild](https://example.com/a.png "t")')
    expect(html).not.toContain('<img')
    expect(html).toContain('<a href="https://example.com/a.png" target="_blank" rel="noopener noreferrer">Ein Bild</a>')
    expect(renderMarkdown('![x](data:image/png;base64,AAAA)')).not.toContain('<a')
  })

  const chats = {
    resolve: (name: string) => (name.toLowerCase() === 'nexa-server' ? 'c1' : name === 'Code Review' ? 'c2' : null),
    has: (id: string) => id === 'c1' || id === 'c2',
  }

  it('marks the chats a message names with #, and only those', () => {
    const html = renderMarkdown('Frag #Nexa-Server und #"Code Review", nicht #Sonst.', true, { chats })
    expect(html).toContain('<span class="chat-ref" data-chat="c1" role="link" tabindex="0">#Nexa-Server</span>')
    expect(html).toContain('<span class="chat-ref" data-chat="c2" role="link" tabindex="0">#&quot;Code Review&quot;</span>,')
    expect(html).toContain('nicht #Sonst.')
    // Without chats, in code and in headings: text.
    expect(renderMarkdown('Frag #Nexa-Server', true)).not.toContain('chat-ref')
    expect(renderMarkdown('`#Nexa-Server`', true, { chats })).not.toContain('chat-ref')
    expect(renderMarkdown('# Nexa-Server', true, { chats })).toContain('<h1>Nexa-Server</h1>')
  })

  it("marks an agent's link to a chat by its id, with # in front", () => {
    expect(renderMarkdown('Siehe [Code Review](nexa-chat:c2) und [#Nexa](nexa-chat://c1).', false, { chats })).toBe(
      '<p>Siehe <span class="chat-ref" data-chat="c2" role="link" tabindex="0" data-hash>Code Review</span> und ' +
        '<span class="chat-ref" data-chat="c1" role="link" tabindex="0">#Nexa</span>.</p>\n',
    )
  })

  it('keeps only the text of a link to a chat that is gone, or without chats', () => {
    expect(renderMarkdown('Siehe [Alt](nexa-chat:weg) und [Web](https://example.com).', false, { chats })).toBe(
      '<p>Siehe Alt und <a href="https://example.com" target="_blank" rel="noopener noreferrer">Web</a>.</p>\n',
    )
    expect(renderMarkdown('Siehe [Code Review](nexa-chat:c2).')).toBe('<p>Siehe Code Review.</p>\n')
  })

  it('escapes what a chat reference carries', () => {
    const evil = { resolve: () => '"><script>', has: () => true }
    const html = renderMarkdown('#"<b>x</b>" [<i>y</i>](nexa-chat:%22%3E%3Cscript%3E)', true, { chats: evil })
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<i>')
    expect(html).toContain('data-chat="&quot;&gt;&lt;script&gt;"')
  })

  it('frames tables and keeps line breaks where asked', () => {
    expect(renderMarkdown('| a |\n|---|\n| 1 |')).toContain('<div class="md-table"><table>')
    expect(renderMarkdown('eins\nzwei', true)).toContain('<br>')
    expect(renderMarkdown('eins\nzwei')).not.toContain('<br>')
  })
})
