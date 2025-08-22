import React, { useEffect, useMemo, useRef, useState } from 'react'
import emoji from 'emoji-dictionary'
import './DiscordFeed.css'

/**
 * DiscordFeed
 * - Read-only, styled feed between Hero and Server Status.
 * - Future-ready: if `feedUrl` is provided, it will poll that endpoint for messages.
 * - Optionally shows the official Discord server widget if `guildId` is passed.
 */
export default function DiscordFeed({
  title = 'Community Chat',
  inviteUrl = 'https://discord.gg/2zHpmcssFZ',
  feedUrl = '',
  pollMs = 15000,
  guildId,
  height = 340,
}) {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(false)
  const [text, setText] = useState('')
  const timerRef = useRef(null)
  const esRef = useRef(null)
  const [authed, setAuthed] = useState(() => !!localStorage.getItem('vnx.token'))
  const feedRef = useRef(null)
  const [stickToBottom, setStickToBottom] = useState(true)

  // Lightweight formatter for simple Discord-style content
  const renderContent = (raw) => {
    if (typeof raw !== 'string') return raw
    // Custom overrides for shortcodes not present in emoji-dictionary
    const custom = {
      white_check_mark: '✅',
      octagonal_sign: '🛑',
    }
    // Replace generic :shortcode: with emoji-dictionary where possible; fallback to original text
    let s = raw.replace(/:([a-z0-9_+-]+):/gi, (match, code) => {
      try {
        const key = code.toLowerCase()
        if (custom[key]) return custom[key]
        const uni = emoji.getUnicode(key)
        return uni && uni !== `:${code}:` ? uni : match
      } catch { return match }
    })
    // Split by **bold** and wrap segments; also upper-case the bolded part for emphasis
    const parts = s.split(/(\*\*[^*]+\*\*)/g)
    return parts.map((part, i) => {
      const m = /^\*\*([^*]+)\*\*$/.exec(part)
      if (m) {
        const upper = m[1].toUpperCase()
        return <strong key={i}>{upper}</strong>
      }
      return <React.Fragment key={i}>{part}</React.Fragment>
    })
  }

  useEffect(() => {
    const onStorage = () => setAuthed(!!localStorage.getItem('vnx.token'))
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Demo messages as fallback
  const demo = useMemo(() => ([
    { id: '1', author: 'System', avatar: '', content: 'Welcome to Vonix.Network! This feed will show live chat soon.', ts: Date.now()-1000*60*30 },
    { id: '2', author: 'Alex', avatar: '', content: 'Anyone hopping on Vanilla tonight?', ts: Date.now()-1000*60*24 },
    { id: '3', author: 'Sam', avatar: '', content: 'BMC5 modlist looks clean. See you there!', ts: Date.now()-1000*60*20 },
    { id: '4', author: 'Mia', avatar: '', content: 'Just updated to Purpur 1.21.8 — smooth as butter.', ts: Date.now()-1000*60*16 },
    { id: '5', author: 'Evan', avatar: '', content: 'Looking for a good seed for survival base building.', ts: Date.now()-1000*60*14 },
    { id: '6', author: 'Noah', avatar: '', content: 'Nether hub WIP. Need quartz and blackstone.', ts: Date.now()-1000*60*10 },
    { id: '7', author: 'Riley', avatar: '', content: 'Anyone got a spare Elytra on Vanilla?', ts: Date.now()-1000*60*8 },
    { id: '8', author: 'Zoe', avatar: '', content: 'BMC5 server TPS is solid; loading times improved.', ts: Date.now()-1000*60*5 },
    { id: '9', author: 'Kai', avatar: '', content: 'Dropping into the BMC5 world after dinner. See y’all!', ts: Date.now()-1000*60*2 },
  ]), [])

  const fetchFeed = async () => {
    if (!feedUrl) { setMessages(demo); return }
    try {
      setLoading(true)
      const res = await fetch(feedUrl)
      if (!res.ok) throw new Error('Feed error ' + res.status)
  const json = await res.json()
  // Expect [{id, author, avatar, content, ts}]
  setMessages(Array.isArray(json) ? json.slice(-20) : demo.slice(-20))
    } catch {
      setMessages(demo)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Prefer SSE live stream when no external feedUrl is provided
    if (!feedUrl) {
      let gotFirst = false
      let fallbackTimer = null
      try {
        const es = new EventSource('/api/discord/stream')
        esRef.current = es
        es.addEventListener('message', (ev) => {
          try {
            const data = JSON.parse(ev.data)
            gotFirst = true
            setMessages(prev => [...prev, data].slice(-20))
          } catch { /* ignore */ }
        })
        // If no messages arrive shortly (empty history), fetch a small backlog
        fallbackTimer = setTimeout(async () => {
          if (gotFirst) return
          try {
            const res = await fetch('/api/discord/messages')
            const items = await res.json()
            setMessages(prev => prev.length ? prev : (Array.isArray(items) ? items.slice(-20) : []))
          } catch { /* ignore */ }
        }, 1200)
      } catch { /* ignore */ }
      return () => { try { esRef.current?.close() } catch { /* */ } finally { if (fallbackTimer) clearTimeout(fallbackTimer) } }
    }
    // Fallback polling for custom feeds
    fetchFeed()
    if (feedUrl) {
      timerRef.current = setInterval(fetchFeed, Math.max(5000, pollMs))
      return () => clearInterval(timerRef.current)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedUrl])

  // Track whether the user is at/near the bottom; if yes, keep auto-scrolling when new messages arrive
  const onFeedScroll = () => {
    const el = feedRef.current
    if (!el) return
    const threshold = 40 // px leeway to consider "at bottom"
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - threshold
    setStickToBottom(atBottom)
  }

  // Scroll to bottom when messages update if the user is already at bottom (or on first load)
  useEffect(() => {
    if (!feedRef.current) return
    if (!stickToBottom) return
    // Defer to next frame to ensure DOM has rendered
    const el = feedRef.current
    const raf = requestAnimationFrame(() => {
      try { el.scrollTop = el.scrollHeight } catch { /* noop */ }
    })
    return () => cancelAnimationFrame(raf)
  }, [messages, stickToBottom])

  const send = async (e) => {
    e?.preventDefault?.()
    const t = String(text || '').trim()
    if (!t) return
    try {
      const res = await fetch('/api/discord/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(localStorage.getItem('vnx.token') ? { Authorization: `Bearer ${localStorage.getItem('vnx.token')}` } : {}) },
        body: JSON.stringify({ text: t })
      })
      if (!res.ok) throw new Error('send_failed')
      setText('')
    } catch {
  // do nothing on failure (likely unauthenticated)
    }
  }

  return (
    <section className="discord-feed" aria-labelledby="discord-feed-title">
      <div className="df-inner" style={{ minHeight: height }}>
        <div className="df-header">
          <h2 id="discord-feed-title" className="df-title">{title}</h2>
          <div className="df-actions">
            <a className="df-btn" href={inviteUrl} target="_blank" rel="noreferrer">Open Discord</a>
          </div>
        </div>

        {guildId ? (
          <iframe
            title="Discord"
            className="df-widget"
            src={`https://discord.com/widget?id=${guildId}&theme=dark`}
            width="100%"
            height={height}
            allowTransparency={true}
            frameBorder="0"
            sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
          />
        ) : (
          <>
            <div className="df-feed" role="log" aria-live="polite" ref={feedRef} onScroll={onFeedScroll}>
              {loading && <div className="df-loading">Loading…</div>}
              {messages.map(m => (
                <div key={m.id} className="df-msg">
                  <div className="avatar" aria-hidden>{m.avatar ? <img src={m.avatar} alt=""/> : <span>{(m.author||'?').slice(0,1).toUpperCase()}</span>}</div>
                  <div className="body">
                    <div className="meta"><span className="author">{m.author}</span><span className="dot">•</span><span className="time">{new Date(m.ts).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span></div>
                    <div className="content">{renderContent(m.content)}</div>
                  </div>
                </div>
              ))}
            </div>
            <form className="df-composer" onSubmit={send}>
              <input className="df-input" placeholder={authed ? "Send a message to Discord…" : "Login to chat with Discord…"} value={text} onChange={e=>setText(e.target.value)} disabled={!authed} />
              <button className="df-send" type="submit" disabled={!authed} title={authed?'' :'Login required'}>Send</button>
            </form>
          </>
        )}
      </div>
    </section>
  )
}
