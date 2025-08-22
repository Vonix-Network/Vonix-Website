import React, { useEffect, useRef, useState } from 'react';
import MessengerMobile from './MessengerMobile';
import DefaultLogo from '../../assets/Logo.png';
import {
  apiMsgThreads, apiMsgThread, apiMsgSend, apiMsgTyping, apiAuthMe, apiFriendsList, apiFriendSearch, apiMsgStartDm, apiGetUserPublic, apiPresenceHeartbeat, apiMsgMarkRead
} from '../../api';
import { apiPublicSettings } from '../../api';
import './messenger-discord.css';

export default function Messenger() {
  if (typeof window !== 'undefined' && window.innerWidth < 800) {
    return <MessengerMobile />;
  }
  // State and refs
  const [threads, setThreads] = useState([]);
  const threadsRef = useRef([]);
  const [activeId, setActiveId] = useState(null);
  const [active, setActive] = useState(null);
  const [input, setInput] = useState('');
  const [meId, setMeId] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [friends, setFriends] = useState([]);
  const [searchQ, setSearchQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [typingPeers, setTypingPeers] = useState({});
  const typingTimer = useRef(null);
  const bodyRef = useRef(null);
  const [site, setSite] = useState({ siteName: 'Vonix.Network', siteLogoUrl: '' });
  const sseRef = useRef(null);

  // Helper: avatarUrl
  function avatarUrl(username, size = 40) {
    return `https://minotar.net/avatar/${encodeURIComponent(username)}/${size}`;
  }

  // Helper: PresenceDot
  function PresenceDot({ online }) {
    return <span style={{position:'absolute',bottom:2,right:2,width:10,height:10,borderRadius:'50%',background:online?'#43b581':'#747f8d',border:'2px solid #23272a'}} />;
  }

  // Fetch threads and user info on mount
  useEffect(() => {
    (async () => {
      try {
        const me = await apiAuthMe();
        setMeId(me?.id || null);
        const t = await apiMsgThreads();
        setThreads(Array.isArray(t) ? t : []);
        const f = await apiFriendsList();
        setFriends(Array.isArray(f) ? f : []);
        // Load public site settings for logo/name
        try { const s = await apiPublicSettings(); if (s) setSite(s); } catch {}
      } catch (e) { /* ignore */ }
    })();
  }, []);

  // Keep a ref of threads for SSE handler
  useEffect(() => { threadsRef.current = threads; }, [threads]);

  // Fetch thread when activeId changes
  useEffect(() => {
    if (!activeId) return;
    (async () => {
      try {
        const t = await apiMsgThread(activeId, { limit: 100 });
        const meta = threads.find(x => x.id === activeId);
        const dmUsername = meta?.username || t?.username || null;
        const dmDisplay = (meta?.title || t?.title || dmUsername || 'User');
        const enriched = t.type === 'dm' ? { ...t, username: dmUsername, display: dmDisplay, presence: t.presence || null } : t;
        setActive(enriched);
        try { await apiMsgMarkRead(activeId); } catch { /* no-op if offline */ }
        setThreads(prev => prev.map(x => x.id === activeId ? { ...x, unread: 0 } : x));
        setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
      } catch (e) { setActive(null); }
    })();
  }, [activeId]);

  // Live updates: connect SSE and heartbeat presence
  useEffect(() => {
    // Presence heartbeat
    const hb = setInterval(() => { apiPresenceHeartbeat().catch(()=>{}); }, 25000);

    // SSE stream (authorized via token query param supported by backend)
    try {
      const token = localStorage.getItem('vnx.token');
      const url = token ? `/api/messages/stream?token=${encodeURIComponent(token)}` : '/api/messages/stream';
      const es = new EventSource(url);
      sseRef.current = es;

      const onMessageEvent = (e) => {
        try {
          const evt = JSON.parse(e.data || '{}');
          // Handle events by type
          if (evt.type === 'message') {
            const { threadId, message } = evt;
            // If this is the active thread, append and mark read
            setActive((a) => {
              if (!a || a.id !== threadId) return a;
              if (a.items.some(x => x.id === message.id)) return a;
              const next = { ...a, items: [...a.items, message] };
              // Scroll next tick
              setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
              // Best-effort mark read
              apiMsgMarkRead(threadId).catch(()=>{});
              return next;
            });
            // Update thread list: last/lastTime, unread (only if not active and not authored by me)
            setThreads((prev) => prev.map(t => {
              if (t.id !== threadId) return t;
              const inc = (activeId === threadId || message.authorId === meId) ? 0 : 1;
              return { ...t, last: message.text, lastTime: message.ts, unread: inc ? (Number(t.unread)||0) + 1 : (activeId === threadId ? 0 : t.unread) };
            }));
            // If thread not in list (e.g., DM created by other), refresh threads
            if (!threadsRef.current.some(t => t.id === threadId)) {
              apiMsgThreads().then(ts => { if (Array.isArray(ts)) setThreads(ts); }).catch(()=>{});
            }
          } else if (evt.type === 'typing') {
            const { threadId, user, state } = evt;
            // Show typing for active thread only
            setTypingPeers((prev) => {
              const map = { ...prev };
              const byThread = { ...(map[threadId] || {}) };
              if (state === 'start') {
                byThread[user.username || user.id] = Date.now();
              } else {
                delete byThread[user.username || user.id];
              }
              map[threadId] = byThread;
              return map;
            });
            // Auto-clear after 3s
            setTimeout(() => {
              setTypingPeers((prev) => {
                const map = { ...prev };
                const byThread = { ...(map[threadId] || {}) };
                const name = user.username || user.id;
                if (byThread[name] && Date.now() - byThread[name] > 2500) {
                  delete byThread[name];
                  map[threadId] = byThread;
                }
                return map;
              });
            }, 3000);
          } else if (evt.type === 'presence') {
            const { threadId, presence, online, members } = evt;
            // Update active thread presence/counters
            setActive((a) => {
              if (!a || a.id !== threadId) return a;
              if (a.type === 'dm' && presence) {
                return { ...a, presence: { ...(a.presence||{}), ...presence } };
              }
              if (a.type === 'group' && (typeof online === 'number' || typeof members === 'number')) {
                return { ...a, online: online ?? a.online, members: members ?? a.members };
              }
              return a;
            });
            // Reflect in thread list as well
            setThreads((prev) => prev.map(t => t.id === threadId
              ? { ...t, online: online ?? t.online, members: members ?? t.members }
              : t));
          }
        } catch { /* ignore bad event */ }
      };

      // Default message event carries our event payloads
      es.addEventListener('message', onMessageEvent);
      // Also listen to named events for compatibility
      es.addEventListener('typing', onMessageEvent);
      es.addEventListener('presence', onMessageEvent);

    } catch { /* ignore SSE setup errors */ }

    return () => {
      clearInterval(hb);
      try { sseRef.current?.close(); } catch {}
      sseRef.current = null;
    };
  }, [activeId]);

  // Typing indicator polling (simulate real-time)
  useEffect(() => {
    const int = setInterval(async () => {
      if (!activeId) return;
      // Simulate: fetch typing peers for activeId
      // (Replace with real API if available)
    }, 2000);
    return () => clearInterval(int);
  }, [activeId]);

  // Handler: openThread
  const openThread = async (id) => {
    setActiveId(id);
  };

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
      setThreads(prev => prev.map(t => t.id===active.id ? { ...t, last: m.text, lastTime: m.ts } : t));
      setInput('');
      setTimeout(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, 0);
      try { await apiMsgTyping(active.id, 'stop'); } catch { /* ignore */ }
    } catch (e) { /* ignore */ }
  };




  const onInputChange = (e) => {
    const v = e.target.value;
    setInput(v);
    if (!active?.id) return;
    if (!typingTimer.current) {
      typingTimer.current = setTimeout(() => { typingTimer.current = null; }, 1500);
      apiMsgTyping(active.id, 'start').catch(()=>{});
    }
  };

  const typingLine = () => {
    const map = typingPeers[active?.id] || {};
    const names = Object.keys(map);
    if (names.length === 0) return null;
    return (
      <div className="chat-typing" aria-live="polite" style={{padding:'6px 12px', color:'rgba(245,240,230,0.85)'}}>
        {names.join(', ')} typing…
      </div>
    );
  };

  const doSearch = async () => {
    const q = searchQ.trim(); if (!q) { setResults([]); return; }
    try { setSearching(true); const r = await apiFriendSearch(q); setResults(Array.isArray(r) ? r : []); } finally { setSearching(false); }
  };

  const startDm = async ({ userId, username }) => {
    try {
      const r = await apiMsgStartDm({ userId, username });
      try { const t = await apiMsgThreads(); setThreads(t); } catch { console.debug('threads refresh failed'); }
      setShowNew(false);
      if (r?.id) openThread(r.id);
    } catch (e) { console.error('start dm failed', e); }
  };

  // Discord-style full layout
  return (

    <div className="messenger-discord-root">
      {/* Server bar (left vertical) */}
      <nav className="messenger-serverbar">
        {/* Site logo at the top */}
        <div className="server-logo">
          <a href="/">
            <img src={site.siteLogoUrl || DefaultLogo} alt={(site.siteName || 'Site') + ' Logo'} />
          </a>
        </div>
        <div className="server-divider" />
        {/* Messenger home icon */}
        <button
          className={`server-icon${!activeId ? ' active' : ''}`}
          title="Messenger"
          onClick={() => setActiveId(null)}
        >
          <span role="img" aria-label="Messenger">💬</span>
        </button>
        {/* Group threads as icons */}
        {threads.filter(t => t.type === 'group').map(t => {
          // Get initials from group title (first character of each word)
          const initials = t.title ? t.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G';
          return (
            <button
              key={t.id}
              className={`server-icon${activeId === t.id ? ' active' : ''}`}
              onClick={() => openThread(t.id)}
              style={{ position: 'relative' }}
            >
              {/* Group image or fallback initials */}
              {t.imageUrl ? (
                <img src={t.imageUrl} alt={t.title} style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 18 }}>
                  {initials}
                </span>
              )}
              {/* Tooltip */}
              <span className="server-tooltip">{t.title}</span>
            </button>
          );
        })}
      </nav>

      {/* Channel/DM sidebar */}
      <aside className="messenger-channellist">
        <div className="channel-header">Direct Messages <button className="messenger-new-btn" onClick={()=>setShowNew(true)}>+</button></div>
        <ul className="channel-list">
          {threads.filter(t => t.type === 'dm').map(t => (
            <li key={t.id} className={activeId===t.id?"active":""} onClick={()=>openThread(t.id)}>
              <span className="chat-avatar">
                <img src={avatarUrl(t.username || t.title || 'player', 32)} alt="avatar" />
                {t.type === 'dm' ? <PresenceDot online={!!t.online} /> : null}
              </span>
              <div className="chat-info">
                <strong>{t.title}</strong>
              </div>
              {t.unread > 0 && <span className="chat-unread">{t.unread}</span>}
            </li>
          ))}
        </ul>
      </aside>

      {/* Main chat area */}
      <main className="messenger-chatmain">
        {active?.id ? (
          <>
            <header className="messenger-header">
              <span className="chat-avatar">
                {active.type === 'group' ? (
                  active.imageUrl ? (
                    <img src={active.imageUrl} alt={active.title} style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover' }} />
                  ) : (
                    <span style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 18 }}>
                      {(active.title ? active.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G')}
                    </span>
                  )
                ) : (
                  <>
                    <img src={avatarUrl(active.username || active.title || 'player', 36)} alt="avatar" />
                    <PresenceDot online={!!active.presence?.online || !!active.online} />
                  </>
                )}
              </span>
              <div className="chat-title">
                <strong>{active.display || active.title}</strong>
                {active.type === 'dm' && <span className="chat-username">@{active.username}</span>}
                {active.type === 'group' && typeof active.members === 'number' && typeof active.online === 'number' ? (
                  <span className="chat-group-meta">{active.online} online • {active.members} members</span>
                ) : null}
              </div>
            </header>
            <div className="messenger-messages" ref={bodyRef}>
              {active.items.map(msg => {
                const isMe = meId && msg.authorId === meId;
                return (
                  <div key={msg.id} className={`messenger-message${isMe ? ' self' : ''}`}>
                    <span className="msg-avatar"><img src={avatarUrl(msg.username || 'player', 32)} alt="avatar" /></span>
                    <div className="msg-bubble">
                      <div className="msg-meta">
                        <span className="msg-author">{msg.author}</span>
                        <span className="msg-time">{new Date(msg.ts).toLocaleTimeString('en-US', { timeZone: 'America/New_York' })}</span>
                      </div>
                      <div className="msg-text">{msg.text}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {typingLine()}
            <form className="messenger-input-bar" onSubmit={e=>{e.preventDefault();onSend();}}>
              <input type="text" placeholder="Type a message..." value={input} onChange={onInputChange} />
              <button type="submit">Send</button>
            </form>
          </>
        ) : (
          <div className="messenger-placeholder">Select a conversation to view messages.</div>
        )}
      </main>

      {/* User info panel (right) */}
      <aside className="messenger-userpanel">
        {active?.id && (
          <>
            <div className="userpanel-avatar">
              {active.type === 'group' ? (
                active.imageUrl ? (
                  <img src={active.imageUrl} alt={active.title} style={{ width: 64, height: 64, borderRadius: 12, objectFit: 'cover' }} />
                ) : (
                  <span style={{ width: 64, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: '#36393f', color: '#fff', fontWeight: 700, fontSize: 28 }}>
                    {(active.title ? active.title.split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('') : 'G')}
                  </span>
                )
              ) : (
                <img src={avatarUrl(active.username || active.title || 'player', 64)} alt="avatar" />
              )}
            </div>
            <div className="userpanel-name">{active.display || active.title}</div>
            {active.type === 'dm' && <div className="userpanel-username">@{active.username}</div>}
            {active.type === 'dm' && active.presence?.lastSeen && (
              <div className="userpanel-meta">Last online: {new Date(active.presence.lastSeen).toLocaleString()}</div>
            )}
            {active.type === 'group' && typeof active.members === 'number' && typeof active.online === 'number' && (
              <div className="userpanel-meta">{active.online} online • {active.members} members</div>
            )}
          </>
        )}
      </aside>

      {/* New message modal (unchanged) */}
      {showNew && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{maxWidth:720}}>
            <div className="modal-hd">
              <strong>New Message</strong>
              <button className="btn-ghost" onClick={()=>{ setShowNew(false); setResults([]); setSearchQ(''); }}>Close</button>
            </div>
            <div className="modal-bd">
              <div className="friends-search search-row" style={{display:'flex', gap:8, marginBottom:10}}>
                <input className="text-input" placeholder="Search users by username or display name" value={searchQ} onChange={e=>setSearchQ(e.target.value)} onKeyDown={e=>{ if (e.key==='Enter') doSearch(); }} />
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
  );
}
