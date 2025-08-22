import React, { useEffect, useRef, useState } from 'react'
import { apiMsgThreads, apiMsgThread, apiMsgSend, apiMsgTyping, apiAuthMe, apiFriendsList, apiFriendSearch, apiMsgStartDm, apiGetUserPublic, apiPresenceHeartbeat, apiMsgMarkRead } from '../../api'

export default function SocialMessages() {
  const [threads, setThreads] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [active, setActive] = useState({ id: null, title: '', type: 'dm', items: [] })
  const [input, setInput] = useState('')
  const [typingPeers, setTypingPeers] = useState({}) // threadId -> { username: ts }
  const bodyRef = useRef(null)
  const esRef = useRef(null)
  const typingTimer = useRef(null)
  const activeRef = useRef(null)
  const [meId, setMeId] = useState(null)
  const meIdRef = useRef(null)
  const [meUsername, setMeUsername] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [friends, setFriends] = useState([])
  const [searchQ, setSearchQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState([])

  const avatarUrl = (mcUser, size = 40) => `https://mc-heads.net/avatar/${encodeURIComponent(mcUser)}/${size}`
  const PresenceDot = ({ online }) => (
    <span className="presence-dot" style={{ position:'absolute', right:-2, bottom:-2, width:12, height:12, borderRadius:6, backgroundColor: online ? '#2ecc71' : '#e74c3c', border:'2px solid #1a1a1a' }} />
  )

  // Heartbeat to keep presence fresh
  useEffect(() => {
    let timer = null
    const beat = async () => { try { await apiPresenceHeartbeat() } catch { /* ignore */ } }
    beat()
    timer = setInterval(beat, 30000)
    return () => { if (timer) clearInterval(timer) }
  }, [])

  // Load threads on mount
  useEffect(() => {
    (async () => {
      try {
        const t = await apiMsgThreads()
        // Normalize DM online status based on lastSeen if server included it
        const norm = t.map(th => {
          if (th.type === 'dm') {
            const ls = th.lastSeen
            let online = false
            if (ls) {
              try { online = (Date.now() - new Date(ls).getTime()) <= 30000 } catch { online = false }
            }
            return { ...th, online }
          }
          return th
        })
        setThreads(norm)
      } catch (e) { console.error('load threads failed', e) }
    })()
  }, [])

  // Load friends when opening the new-message modal
  useEffect(() => {
    if (!showNew) return
    let gone = false
    ;(async () => {
      try {
        const f = await apiFriendsList()
        if (!gone) setFriends(Array.isArray(f) ? f : [])
      } catch { if (!gone) setFriends([]) }
    })()
    return () => { gone = true }
  }, [showNew])

  // Load current user id and username
  useEffect(() => {
    apiAuthMe()
      .then(u => { setMeId(u?.id || null); meIdRef.current = u?.id || null; setMeUsername(u?.username || '') })
      .catch(() => { setMeId(null); meIdRef.current = null; setMeUsername('') })
  }, [])

  // Subscribe to SSE
  useEffect(() => {
    try {
      const t = localStorage.getItem('vnx.token')
      const url = t ? `/api/messages/stream?token=${encodeURIComponent(t)}` : '/api/messages/stream'
      const es = new EventSource(url)
      // default 'message' events
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data || '{}')
          if (data?.type === 'message') {
            const { threadId, message } = data
            setThreads(prev => prev.map(t => {
              if (t.id !== threadId) return t
              const isActive = activeRef.current && activeRef.current.id === threadId
              // Increment unread if not active and the message isn't from me
              const incUnread = (!isActive && message.authorId && message.authorId !== meIdRef.current)
              return { ...t, last: message.text, lastTime: message.ts, unread: (t.unread || 0) + (incUnread ? 1 : 0) }
            }))
            setActive(a => {
              if (!a || a.id !== threadId) return a
              if (a.items.some(x => x.id === message.id)) return a
              return { ...a, items: [...a.items, { id: message.id, author: message.author, username: message.username, authorId: message.authorId, text: message.text, ts: message.ts }] }
            })
            // remove typing indicator for sender
            setTypingPeers(tp => ({ ...tp, [threadId]: {} }))
            // scroll to bottom
            setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight }, 0)
          }
        } catch { /* ignore */ }
      }
      es.addEventListener('typing', (ev) => {
        try {
          const data = JSON.parse(ev.data || '{}')
          const { threadId, user, state } = data
          setTypingPeers(tp => {
            const cur = { ...(tp[threadId] || {}) }
            if (state === 'stop') delete cur[user?.username]
            else if (user?.username) cur[user.username] = Date.now()
            return { ...tp, [threadId]: cur }
          })
        } catch { /* ignore */ }
      })
      es.addEventListener('presence', (ev) => {
        try {
          const data = JSON.parse(ev.data || '{}')
          const current = activeRef.current
          // DM presence for peer
          if (data.threadId && data.presence) {
            // Ignore if presence is for me (server shouldn't send, but be safe)
            if (data.presence.userId && data.presence.userId === meIdRef.current) return
            setThreads(prev => prev.map(t => {
              if (t.id !== data.threadId || t.type !== 'dm') return t
              // Only apply if this presence is for the DM peer (if peerId known)
              if (t.peerId && data.presence.userId && data.presence.userId !== t.peerId) return t
              const lastSeen = data.presence.lastSeen || t.lastSeen
              let online = false
              if (lastSeen) {
                try { online = (Date.now() - new Date(lastSeen).getTime()) <= 30000 } catch { online = false }
              }
              return { ...t, lastSeen, online }
            }))
            // Update active DM header if it's the open one
            if (current?.id === data.threadId && current?.type === 'dm') {
              setActive(a => a && a.id === data.threadId ? { ...a, presence: { ...(a.presence || {}), lastSeen: data.presence.lastSeen || a.presence?.lastSeen, online: (data.presence.lastSeen ? ((Date.now() - new Date(data.presence.lastSeen).getTime()) <= 30000) : a.presence?.online) } } : a)
            }
          }
          // Group counts
          if (data.threadId && (typeof data.online === 'number' || typeof data.members === 'number')) {
            setThreads(prev => prev.map(t => t.id===data.threadId ? { ...t, online: (typeof data.online==='number'?data.online:t.online), members: (typeof data.members==='number'?data.members:t.members) } : t))
            if (current?.id === data.threadId) setActive(a => a ? { ...a, online: (typeof data.online==='number'?data.online:a.online), members: (typeof data.members==='number'?data.members:a.members) } : a)
          }
        } catch { /* ignore */ }
      })
      esRef.current = es
  return () => { try { es.close() } catch { /* ignore */ } }
    } catch (e) { console.error('sse connect failed', e) }
  }, [])

  // Track active in a ref to avoid stale closures in SSE handlers
  useEffect(() => { activeRef.current = active }, [active])

  // Prune stale typing indicators
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now()
      setTypingPeers(tp => {
        const next = { ...tp }
        for (const [tid, map] of Object.entries(next)) {
          for (const [u, ts] of Object.entries(map)) {
            if (now - ts > 5000) delete map[u]
          }
          next[tid] = { ...map }
        }
        return next
      })
    }, 2000)
    return () => clearInterval(id)
  }, [])

  // Recompute online flags from lastSeen every 15s for DMs to avoid stale status
  useEffect(() => {
    const id = setInterval(() => {
      setThreads(prev => prev.map(t => {
        if (t.type !== 'dm' || !t.lastSeen) return t
        let online = false
  try { online = (Date.now() - new Date(t.lastSeen).getTime()) <= 30000 } catch { online = false }
        return online === t.online ? t : { ...t, online }
      }))
      setActive(a => {
        if (!a || a.type !== 'dm') return a
        const ls = a.presence?.lastSeen || a.lastSeen
        if (!ls) return a
        let online = false
  try { online = (Date.now() - new Date(ls).getTime()) <= 30000 } catch { online = false }
        const currentOnline = !!(a.presence?.online || a.online)
        if (online === currentOnline) return a
        return { ...a, presence: { ...(a.presence || {}), lastSeen: ls, online } }
      })
    }, 15000)
    return () => clearInterval(id)
  }, [])

  // For DMs, if display is missing or equals username, fetch the public profile to get a distinct display_name
  useEffect(() => {
    if (!active?.id || active?.type !== 'dm' || !active?.username) return
    const disp = String(active.display || '')
    const uname = String(active.username || '')
    if (!disp || disp.toLowerCase() === uname.toLowerCase()) {
      let cancelled = false
      apiGetUserPublic(uname).then(u => {
        const dn = String(u?.display_name || '')
        if (!cancelled && dn && dn.toLowerCase() !== uname.toLowerCase()) {
          setActive(a => (a && a.id === active.id) ? { ...a, display: dn } : a)
        }
      }).catch(() => {})
      return () => { cancelled = true }
    }
  }, [active?.id, active?.type, active?.username, active?.display])

  // Load a thread
  const openThread = async (id) => {
    try {
      setActiveId(id)
      const t = await apiMsgThread(id, { limit: 100 })
  const meta = threads.find(x => x.id === id)
  const dmUsername = meta?.username || t?.username || null
      const dmDisplay = (meta?.title || t?.title || dmUsername || 'User')
      const enriched = t.type === 'dm' ? { ...t, username: dmUsername, display: dmDisplay, presence: t.presence || null } : t
      setActive(enriched)
      // Mark as read on open
  try { await apiMsgMarkRead(id) } catch { /* no-op if offline */ }
      // Reset unread in list for this thread
      setThreads(prev => prev.map(x => x.id === id ? { ...x, unread: 0 } : x))
      setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight }, 0)
    } catch (e) { console.error('open thread failed', e) }
  }

  // Handle send
  const onSend = async () => {
    const text = input.trim(); if (!text || !active?.id) return
    try {
      const m = await apiMsgSend(active.id, text)
      setActive(a => {
        if (!a || !a.id) return a
        if (a.items.some(x => x.id === m.id)) return a
        return { ...a, items: [...a.items, { id: m.id, author: m.author, username: m.username, authorId: m.authorId, text: m.text, ts: m.ts }] }
      })
      setThreads(prev => prev.map(t => t.id===active.id ? { ...t, last: m.text, lastTime: m.ts } : t))
      setInput('')
      setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight }, 0)
      try { await apiMsgTyping(active.id, 'stop') } catch { /* ignore */ }
    } catch (e) { console.error('send failed', e) }
  }

  // Typing debounce
  const onInputChange = (e) => {
    const v = e.target.value
    setInput(v)
    if (!active?.id) return
    if (!typingTimer.current) {
      typingTimer.current = setTimeout(() => { typingTimer.current = null }, 1500)
      apiMsgTyping(active.id, 'start').catch(()=>{})
    }
  }

  const typingLine = () => {
    const map = typingPeers[active?.id] || {}
    const names = Object.keys(map)
    if (names.length === 0) return null
    return (
      <div className="chat-typing" aria-live="polite" style={{padding:'6px 12px', color:'rgba(245,240,230,0.85)'}}>
        {names.join(', ')} typing…
      </div>
    )
  }

  const doSearch = async () => {
    const q = searchQ.trim(); if (!q) { setResults([]); return }
    try { setSearching(true); const r = await apiFriendSearch(q); setResults(Array.isArray(r) ? r : []) } finally { setSearching(false) }
  }

  const startDm = async ({ userId, username }) => {
    try {
      const r = await apiMsgStartDm({ userId, username })
      // Refresh threads then open
  try { const t = await apiMsgThreads(); setThreads(t) } catch { console.debug('threads refresh failed') }
      setShowNew(false)
      if (r?.id) openThread(r.id)
    } catch (e) { console.error('start dm failed', e) }
  }

  return (
    <div className="social-card">
      <div className="card-header">
        <h2>Messages</h2>
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="gold-btn" onClick={() => setShowNew(true)}>New Message</button>
        </div>
      </div>
      <div className="messages-layout">
        <aside className="thread-list">
          <h3>Conversations</h3>
          <ul>
            {threads.map(t => (
              <li key={t.id}>
                <button type="button" className={`thread-btn${activeId===t.id?' active':''}`} onClick={()=>openThread(t.id)}>
                  <span className="avatar-sq" aria-hidden style={{ position:'relative' }}>
                    {t.type === 'group' ? (
                      t.imageUrl ? (
                        <img className="avatar-img" src={t.imageUrl} alt={`${t.title} group`} />
                      ) : (
                        <img className="avatar-img" src={avatarUrl('dirtblock', 48)} alt={`${t.title} group`} />
                      )
                    ) : (
                      <img className="avatar-img" src={avatarUrl(t.username || 'player', 48)} alt={`${t.title} avatar`} />
                    )}
                    {t.type === 'dm' ? <PresenceDot online={!!t.online} /> : null}
                  </span>
                  <div>
                    <strong>{t.title}</strong>
                    <span>{t.last || ''}</span>
                  </div>
                  {t.unread > 0 && (
                    <span className="badge" aria-label={`${t.unread} unread`} style={{ marginLeft: 'auto', background:'#e67e22', color:'#1a1a1a', borderRadius: 12, padding: '2px 8px', fontSize: 12, fontWeight: 700 }}>
                      {t.unread}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <section className={`thread-view ${active?.id ? 'has-active' : ''}`}>
          {!active?.id && (
            <div className="placeholder">Select a conversation to view messages.</div>
          )}
          {active?.id && (
            <div className="conversation" role="log" aria-live="polite">
              <div className="chat-header" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span className="avatar-sq" aria-hidden style={{ position:'relative' }}>
                  {active.type === 'group' ? (
                    active.imageUrl ? (
                      <img className="avatar-img" src={active.imageUrl} alt={`${active.title} group`} />
                    ) : (
                      <img className="avatar-img" src={avatarUrl('dirtblock', 48)} alt={`${active.title} group`} />
                    )
                  ) : (
                    <img className="avatar-img" src={avatarUrl(active.username || 'player', 48)} alt={`${active.display || active.title} avatar`} />
                  )}
                  {active.type === 'dm' ? <PresenceDot online={!!active.presence?.online || !!active.online} /> : null}
                </span>
                {active.type === 'dm' ? (
                  (() => {
                    const disp = String(active.display || active.title || active.username || '')
                    const uname = String(active.username || active.title || '')
                    const showDisp = !!disp && !!uname && disp.toLowerCase() !== uname.toLowerCase()
                    const lastSeen = active.presence?.lastSeen
                    const online = !!(active.presence?.online || active.online)
                    const humanLast = (ts) => {
                      if (!ts) return 'offline'
                      try {
                        const diff = Math.max(0, Date.now() - new Date(ts).getTime())
                        const min = Math.floor(diff/60000)
                        const hrs = Math.floor(min/60)
                        const days = Math.floor(hrs/24)
                        const remH = hrs % 24
                        const remM = min % 60
                        const parts = []
                        if (days) parts.push(`${days}d`)
                        if (remH) parts.push(`${remH}h`)
                        parts.push(`${remM}m`)
                        return parts.join(' ')
                      } catch { return 'offline' }
                    }
                    return (
                      <>
                        <div style={{ display:'flex', alignItems:'baseline', gap:8, marginLeft:10 }}>
                          {showDisp ? <span>{disp}</span> : null}
                          <strong>@{uname}</strong>
                        </div>
                        <div style={{ marginLeft:'auto', marginRight:8, color:'rgba(245,240,230,0.85)' }}>
                          {online ? 'online' : `last online ${humanLast(lastSeen)}`}
                        </div>
                      </>
                    )
                  })()
                ) : (
                  <>
                    <div style={{ display:'flex', alignItems:'baseline', gap:10 }}>
                      <strong style={{ marginLeft: 10 }}>{active.title}</strong>
                    </div>
                    <div style={{ marginLeft:'auto', marginRight:8, color:'rgba(245,240,230,0.85)' }}>
                      {typeof active.members === 'number' && typeof active.online === 'number' ? `${active.online} online • ${active.members} members` : null}
                    </div>
                  </>
                )}
              </div>
              <div className="chat-body" ref={bodyRef}>
                {active.items.map(msg => {
                  const isMe = meId && msg.authorId === meId
                  return (
                    <div key={msg.id} className={`msg ${isMe?'me':'them'}`}>
                      {!isMe && (
                        <span className="avatar-sq" aria-hidden>
                          <img className="avatar-img" src={avatarUrl(msg.username || 'player', 48)} alt={`${msg.author} avatar`} />
                        </span>
                      )}
                      <div className="msg-body">
                        {active.type === 'group' && !isMe && (
                          <div className="meta-row"><span className="user-name">{msg.author}</span></div>
                        )}
                        <div className={`bubble ${isMe?'me':'them'}`}>
                          <p className="text">{msg.text}</p>
                          <span className="time">{new Date(msg.ts).toLocaleTimeString('en-US', { timeZone: 'America/New_York' })}</span>
                        </div>
                      </div>
            {isMe && (
                        <span className="avatar-sq" aria-hidden>
              <img className="avatar-img" src={avatarUrl(meUsername || 'player', 48)} alt="My avatar" />
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              {typingLine()}
              <div className="chat-input">
                <input type="text" placeholder="Type a message" value={input} onChange={onInputChange} onKeyDown={(e)=>{ if (e.key==='Enter') onSend() }} />
                <button type="button" onClick={onSend}>Send</button>
              </div>
            </div>
          )}
        </section>
      </div>

      

      {showNew && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{maxWidth:720}}>
            <div className="modal-hd">
              <strong>New Message</strong>
              <button className="btn-ghost" onClick={()=>{ setShowNew(false); setResults([]); setSearchQ('') }}>Close</button>
            </div>
            <div className="modal-bd">
              <div className="friends-search search-row" style={{display:'flex', gap:8, marginBottom:10}}>
                <input className="text-input" placeholder="Search users by username or display name" value={searchQ} onChange={e=>setSearchQ(e.target.value)} onKeyDown={(e)=>{ if (e.key==='Enter') doSearch() }} />
                <button className="gold-btn" onClick={doSearch} disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
              </div>
              {results.length > 0 && (
                <div className="friend-list" style={{marginBottom:12}}>
                  {results.filter(u=>u.id !== meId).map(u => (
                    <div key={u.id} className="friend-card" style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
                      <div style={{display:'flex', alignItems:'center', gap:10}}>
                        <span className="avatar-sq" aria-hidden>
                          <img className="avatar-img" src={avatarUrl(u.username || 'player', 40)} alt="avatar" />
                        </span>
                        <div>
                          <div><strong>{u.display_name || u.username}</strong></div>
                          <div className="meta">@{u.username}</div>
                        </div>
                      </div>
                      <div>
                        <button className="gold-btn" onClick={()=>startDm({ userId: u.id })}>Message</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <h3 style={{marginTop:0}}>Friends</h3>
              <div className="friend-list">
                {friends.filter(f=>f.friend_id !== meId).map(f => (
                  <div key={f.id} className="friend-card" style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
                    <div style={{display:'flex', alignItems:'center', gap:10}}>
                      <span className="avatar-sq" aria-hidden>
                        <img className="avatar-img" src={avatarUrl(f.username || 'player', 40)} alt="avatar" />
                      </span>
                      <div>
                        <div><strong>{f.display_name || f.username}</strong></div>
                        <div className="meta">@{f.username}</div>
                      </div>
                    </div>
                    <div>
                      <button className="join-btn" onClick={()=>startDm({ userId: f.friend_id })}>Message</button>
                    </div>
                  </div>
                ))}
                {friends.length === 0 && (
                  <div className="empty-state">No friends yet.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
