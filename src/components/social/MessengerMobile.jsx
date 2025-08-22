import React, { useState, useEffect, useRef } from 'react';
import Logo from '../../assets/Logo.png';
import {
  apiMsgThreads, apiMsgThread, apiMsgSend, apiMsgTyping, apiAuthMe, apiFriendsList, apiFriendSearch, apiMsgStartDm, apiMsgMarkRead, apiPresenceHeartbeat
} from '../../api';
import './messenger-discord.css';

// Simple mobile detection hook
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 800);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 800);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isMobile;
}

export default function MessengerMobile() {
  // State
  const [threads, setThreads] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [active, setActive] = useState(null);
  const [input, setInput] = useState('');
  const [meId, setMeId] = useState(null);
  const [showThreads, setShowThreads] = useState(true);
  const [showUser, setShowUser] = useState(false);
  const bodyRef = useRef(null);
  const sseRef = useRef(null);

  // Helper: avatarUrl
  function avatarUrl(username, size = 40) {
    return `https://minotar.net/avatar/${encodeURIComponent(username)}/${size}`;
  }

  // Fetch threads and user info on mount
  useEffect(() => {
    (async () => {
      try {
        const me = await apiAuthMe();
        setMeId(me?.id || null);
        const t = await apiMsgThreads();
        setThreads(Array.isArray(t) ? t : []);
      } catch {}
    })();
  }, []);

  // Fetch thread when activeId changes
  useEffect(() => {
    if (!activeId) return;
    (async () => {
      try {
        const t = await apiMsgThread(activeId, { limit: 100 });
        // Enrich DM with username from thread list for correct avatar
        const meta = threads.find(x => x.id === activeId);
        const dmUsername = meta?.username || t?.username || null;
        const enriched = t.type === 'dm' ? { ...t, username: dmUsername } : t;
        setActive(enriched);
        try { await apiMsgMarkRead(activeId); } catch {}
        setThreads(prev => prev.map(x => x.id === activeId ? { ...x, unread: 0 } : x));
        setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
      } catch { setActive(null); }
    })();
  }, [activeId, threads]);

  // Live updates: SSE + presence heartbeat
  useEffect(() => {
    const hb = setInterval(() => { apiPresenceHeartbeat().catch(()=>{}); }, 25000);
    try {
      const token = localStorage.getItem('vnx.token');
      const url = token ? `/api/messages/stream?token=${encodeURIComponent(token)}` : '/api/messages/stream';
      const es = new EventSource(url);
      sseRef.current = es;
      const onEvt = (e) => {
        try {
          const evt = JSON.parse(e.data || '{}');
          if (evt.type === 'message') {
            const { threadId, message } = evt;
            setActive((a) => {
              if (!a || a.id !== threadId) return a;
              if (a.items.some(x => x.id === message.id)) return a;
              const next = { ...a, items: [...a.items, message] };
              setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
              return next;
            });
            setThreads((prev) => prev.map(t => {
              if (t.id !== threadId) return t;
              const inc = (activeId === threadId || message.authorId === meId) ? 0 : 1;
              return { ...t, last: message.text, lastTime: message.ts, unread: inc ? (Number(t.unread)||0) + 1 : (activeId === threadId ? 0 : t.unread) };
            }));
          }
        } catch { /* ignore */ }
      };
      es.addEventListener('message', onEvt);
      es.addEventListener('typing', onEvt);
      es.addEventListener('presence', onEvt);
    } catch { /* ignore */ }
    return () => { clearInterval(hb); try { sseRef.current?.close(); } catch {} sseRef.current = null; };
  }, [activeId]);

  // Handler: onSend
  const onSend = async () => {
    const text = input.trim(); if (!text || !active?.id) return;
    try {
      const m = await apiMsgSend(active.id, text);
      setActive(a => {
        if (!a || !a.id) return a;
        if (a.items.some(x => x.id === m.id)) return a;
        return { ...a, items: [...a.items, { id: m.id, author: m.author, username: m.username, authorId: m.authorId, text: m.text, ts: m.ts }] };
      });
      setInput('');
      setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
      try { await apiMsgTyping(active.id, 'stop'); } catch {}
    } catch {}
  };

  // Layout: bottom nav, full-screen panels
  return (
    <div className="messenger-mobile-root">
      {/* Main view: threads, chat, or user */}
      <main className="messenger-mobile-main" style={{height: '100dvh', minHeight: '100dvh', maxHeight: '100dvh'}}>
        {showThreads ? (
          <div className="mobile-threads">
            <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 18px 8px 18px'}}>
              <h2 style={{margin:0}}>Chats</h2>
              <button
                style={{background:'none',border:'none',color:'var(--messenger-accent2)',fontSize:'1.3rem',fontWeight:700,cursor:'pointer',padding:'4px 10px',borderRadius:'8px'}}
                onClick={()=>window.location.href = '/'}
                aria-label="Back to main site"
              >
                Home
              </button>
            </div>
            <ul className="mobile-thread-list">
              {threads.map(t => {
                // Group initials fallback
                const initials = t.title ? t.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G';
                return (
                  <li key={t.id} onClick={() => { setActiveId(t.id); setShowThreads(false); }}>
                    <span className="mobile-thread-avatar">
                      {t.type === 'group' ? (
                        t.imageUrl ? (
                          <img src={t.imageUrl} alt={t.title} style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover' }} />
                        ) : (
                          <span style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 18 }}>{initials}</span>
                        )
                      ) : (
                        <img src={avatarUrl(t.username || t.title || 'player', 36)} alt="avatar" />
                      )}
                    </span>
                    <div className="mobile-thread-info">
                      <strong>{t.title}</strong>
                      {t.type === 'dm' && <span className="mobile-thread-username">@{t.username}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : active ? (
          <div className="mobile-chat">
            <div className="mobile-chat-header">
              <button className="mobile-back-btn" onClick={() => setShowThreads(true)} aria-label="Back">
                <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" style={{display:'block'}}>
                  <path d="M20.5 26L11 16L20.5 6" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              <span className="mobile-chat-title">{active.title}</span>
              <button className="mobile-user-btn" onClick={() => setShowUser(true)}>
                {active.type === 'group' ? (
                  active.imageUrl ? (
                    <img src={active.imageUrl} alt={active.title} style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }} />
                  ) : (
                    <span style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 16 }}>{active.title ? active.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G'}</span>
                  )
                ) : (
                  <img src={avatarUrl(active.username || 'player', 32)} alt="avatar" />
                )}
              </button>
            </div>
            <div className="mobile-messages" ref={bodyRef}>
              {active.items.map(msg => {
                // For group messages, show group avatar for system messages, else user avatar
                const isGroup = active.type === 'group';
                const initials = active.title ? active.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G';
                return (
                  <div key={msg.id} className={`mobile-message${meId && msg.authorId === meId ? ' self' : ''}`}>
                    <span className="mobile-msg-avatar">
                      {isGroup && msg.system ? (
                        active.imageUrl ? (
                          <img src={active.imageUrl} alt={active.title} style={{ width: 28, height: 28, borderRadius: 8, objectFit: 'cover' }} />
                        ) : (
                          <span style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 12 }}>{initials}</span>
                        )
                      ) : (
                        <img src={avatarUrl(msg.username || 'player', 28)} alt="avatar" />
                      )}
                    </span>
                    <div className="mobile-msg-bubble">
                      <div className="mobile-msg-meta">
                        <span className="mobile-msg-author">{msg.author}</span>
                        <span className="mobile-msg-time">{new Date(msg.ts).toLocaleTimeString()}</span>
                      </div>
                      <div className="mobile-msg-text">{msg.text}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <form className="mobile-input-bar" onSubmit={e=>{e.preventDefault();onSend();}}>
              <input type="text" placeholder="Type a message..." value={input} onChange={e=>setInput(e.target.value)} />
              <button type="submit">Send</button>
            </form>
          </div>
        ) : null}
        {/* User panel */}
        {showUser && active && (
          <div className="mobile-userpanel">
            <button className="mobile-back-btn" onClick={() => setShowUser(false)} aria-label="Back">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" style={{display:'block'}}>
                <path d="M20.5 26L11 16L20.5 6" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            <div className="mobile-user-avatar">
              {active.type === 'group' ? (
                active.imageUrl ? (
                  <img src={active.imageUrl} alt={active.title} style={{ width: 64, height: 64, borderRadius: 12, objectFit: 'cover' }} />
                ) : (
                  <span style={{ width: 64, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 28 }}>{active.title ? active.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G'}</span>
                )
              ) : (
                <img src={avatarUrl(active.username || 'player', 64)} alt="avatar" />
              )}
            </div>
            <div className="mobile-user-name">{active.title}</div>
            {active.type === 'dm' && <div className="mobile-user-username">@{active.username}</div>}
            {active.type === 'dm' && active.presence?.lastSeen && (
              <div className="mobile-user-meta">Last online: {new Date(active.presence.lastSeen).toLocaleString()}</div>
            )}
          </div>
        )}
      </main>
  {/* No bottom nav for mobile version */}
    </div>
  );
}
