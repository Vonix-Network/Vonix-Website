import React, { useEffect, useMemo, useRef, useState } from 'react'
import ServerCard from './ServerCard'
import './AdminDashboard.css'
import './social/social.css'
import { apiAddServer, apiDeleteServer, apiGetServers, apiAdminHealth, apiAdminMetrics, apiAdminSocialGroups, apiAdminDeleteGroup, apiAdminSocialPosts, apiAdminDeletePost, apiGetGroup, apiPostComments, apiUpdateServer, apiPublicSettings, apiAdminUpdateSettings } from '../api'
import AdminUsers from './AdminUsers'

export default function AdminDashboard() {
  // tabs: console | servers | users | settings | social
  const [tab, setTab] = useState('console')
  const [menuOpen, setMenuOpen] = useState(false)
  const [servers, setServers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [host, setHost] = useState('')
  const [mapUrl, setMapUrl] = useState('')
  const [bedrockPort, setBedrockPort] = useState('')
  const [adminOk, setAdminOk] = useState(false)
  const [metrics, setMetrics] = useState(null)
  const [logs, setLogs] = useState([])
  const logRef = useRef(null)
  const esRef = useRef(null)
  const [socialGroups, setSocialGroups] = useState([])
  const [socialPosts, setSocialPosts] = useState([])
  const [selectedGroup, setSelectedGroup] = useState('')
  // pending members panel removed
  const [groupDetails, setGroupDetails] = useState(null)
  const [selectedPost, setSelectedPost] = useState(null)
  const [postComments, setPostComments] = useState([])
  const [postModalOpen, setPostModalOpen] = useState(false)
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [siteSettings, setSiteSettings] = useState({ siteName: '', siteLogoUrl: '', siteFaviconUrl: '', discordEnabled: true })
  const [homepageHtml, setHomepageHtml] = useState('')
  // Admin/Discord settings (not fetched publicly)
  const [discordBotToken, setDiscordBotToken] = useState('')
  const [discordChannelId, setDiscordChannelId] = useState('')
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('')

  const discordMissingRequired = useMemo(() => {
    if (!siteSettings.discordEnabled) return false
    return !discordBotToken || !discordChannelId || !discordWebhookUrl
  }, [siteSettings.discordEnabled, discordBotToken, discordChannelId, discordWebhookUrl])

  const canAdd = useMemo(() => host.trim().length > 0, [host])

  useEffect(() => {
    if (!adminOk) return
    const run = async () => {
      try {
        setLoading(true)
        setError('')
        const rows = await apiGetServers()
        setServers(rows)
  // load metrics in parallel (ignore errors)
  try { setMetrics(await apiAdminMetrics()) } catch { /* no-op */ }
      } catch {
        setError('Failed to load servers')
      } finally {
        setLoading(false)
      }
    }
    run()
  }, [adminOk])

  // Load site settings when opening settings tab
  useEffect(() => {
    if (tab !== 'settings') return
    (async () => {
      try {
        const s = await apiPublicSettings()
        setSiteSettings(s)
        setHomepageHtml(s?.homepageHtml || '')
      } catch { /* ignore */ }
    })()
  }, [tab])

  useEffect(() => {
    (async () => {
      const ok = await apiAdminHealth()
      setAdminOk(ok)
    })()
  }, [])

  // Load Social data when opening the Social tab
  useEffect(() => {
    if (!adminOk || tab !== 'social') return
    (async () => {
      try {
        const [groups, posts] = await Promise.all([
          apiAdminSocialGroups(),
          apiAdminSocialPosts(selectedGroup || undefined),
        ])
        setSocialGroups(groups)
        setSocialPosts(posts)
  // pending members panel removed
      } catch {
        // ignore load errors in initial render; UI has manual refresh too
      }
    })()
  }, [adminOk, tab, selectedGroup])

  // When selectedGroup changes while on Social tab, refresh posts/pending
  useEffect(() => {
    if (!adminOk || tab !== 'social') return
    (async () => {
      try {
        setSocialPosts(await apiAdminSocialPosts(selectedGroup || undefined))
  // pending members panel removed
      } catch {
        // ignore
      }
    })()
  }, [selectedGroup, adminOk, tab])

  // Fetch group details when a group is selected
  useEffect(() => {
    if (!adminOk || tab !== 'social' || !selectedGroup) { setGroupDetails(null); return }
    (async () => {
      try { setGroupDetails(await apiGetGroup(selectedGroup)) } catch { setGroupDetails(null) }
    })()
  }, [selectedGroup, adminOk, tab])

  // Load comments when a post is opened
  useEffect(() => {
    if (!postModalOpen || !selectedPost) { setPostComments([]); return }
    (async () => {
      try {
        setCommentsLoading(true)
        setPostComments(await apiPostComments(selectedPost.id))
      } catch { setPostComments([]) }
      finally { setCommentsLoading(false) }
    })()
  }, [postModalOpen, selectedPost])

  // Allow closing the modal with Escape
  useEffect(() => {
    if (!postModalOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setPostModalOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [postModalOpen])

  // Subscribe to server logs via SSE when adminOk and console tab is active
  useEffect(() => {
    if (!adminOk || tab !== 'console') {
      if (esRef.current) { esRef.current.close(); esRef.current = null }
      return
    }
    const es = new EventSource('/api/admin/logs')
    esRef.current = es
    es.addEventListener('log', (ev) => {
      try {
        const data = JSON.parse(ev.data)
        setLogs(prev => [...prev.slice(-299), data])
      } catch { /* ignore */ }
    })
    es.onerror = () => {
      // auto-close on error; browser will reconnect but we keep it simple
      try { es.close() } catch { /* */ }
    }
    return () => { try { es.close() } catch { /* */ } esRef.current = null }
  }, [adminOk, tab])

  // Auto-scroll console to bottom when new logs arrive
  useEffect(() => {
    const el = logRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [logs])

  const onSubmit = async (e) => {
    e.preventDefault()
    if (!canAdd) return
    try {
      if (!adminOk) throw new Error('Admin access required')
  const created = await apiAddServer({ name: name.trim(), host: host.trim(), mapUrl: mapUrl.trim() || undefined, bedrockPort: bedrockPort.trim() ? Number(bedrockPort.trim()) : undefined })
      setServers(prev => [created, ...prev])
      setName('')
      setHost('')
  setMapUrl('')
      setBedrockPort('')
    } catch (e) {
      setError(String(e?.message || 'Failed to add server'))
    }
  }

  const removeServer = async (id) => {
    try {
      if (!adminOk) throw new Error('Admin access required')
      await apiDeleteServer(id)
      setServers(prev => prev.filter(s => s.id !== id))
    } catch (e) {
      setError(String(e?.message || 'Failed to delete server'))
    }
  }

  return (
    <section className="admin-shell">
      <div className="admin-grid">
      <aside className={`admin-sidebar${menuOpen ? ' open' : ''}`} aria-label="Admin navigation">
        <div className="admin-brand">
          <div className="brand-row" style={{justifyContent:'space-between', width:'100%'}}>
            <div style={{display:'flex', alignItems:'center', gap:10}}>
              <img src="/vite.svg" alt="" width="22" height="22" />
              <div className="brand-col">
                <strong>vonix</strong>
                <div className="brand-status"><span className="dot live" />Running</div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost admin-menu-btn"
              aria-label="Toggle admin navigation"
              aria-controls="admin-nav"
              aria-expanded={menuOpen ? 'true' : 'false'}
              onClick={()=>setMenuOpen(o=>!o)}
            >☰</button>
          </div>
        </div>
  <nav id="admin-nav" className="nav-group">
          <div className="nav-section">
            <button className={`nav-item${tab==='console'?' active':''}`} onClick={()=>{ setTab('console'); setMenuOpen(false) }}>
              <span className="ico">›_</span>
              <span>Console/Chat</span>
            </button>
            <button className={`nav-item${tab==='users'?' active':''}`} onClick={()=>{ setTab('users'); setMenuOpen(false) }}>
              <span className="ico">👥</span>
              <span>Sub Users</span>
            </button>
            <button className={`nav-item${tab==='settings'?' active':''}`} onClick={()=>{ setTab('settings'); setMenuOpen(false) }}>
              <span className="ico">⚙️</span>
              <span>Settings</span>
            </button>
            <button className={`nav-item${tab==='servers'?' active':''}`} onClick={()=>{ setTab('servers'); setMenuOpen(false) }}>
              <span className="ico">🧭</span>
              <span>Server List</span>
            </button>
              <button className={`nav-item${tab==='social'?' active':''}`} onClick={()=>{ setTab('social'); setMenuOpen(false) }}>
                <span className="ico">💬</span>
                <span>Social</span>
              </button>
          </div>
          {!adminOk && (
            <div className="banner" style={{marginTop:10}}>
              Admin access required.
            </div>
          )}
        </nav>
        <div className="sidebar-footer">
          <span className="ico">🖥️</span>
          <span className="foot-text">panel-game-04</span>
        </div>
      </aside>
      <div className="admin-content">
        <div className="admin-topbar">
          <div>
            <h2>Dashboard</h2>
            <div className="meta">Manage servers, users, and settings.</div>
          </div>
          {!adminOk && (
            <div className="meta" style={{marginTop:6, maxWidth:420}}>
              You must be logged in as an admin or owner to manage this page.
            </div>
          )}
        </div>

  {/* status ribbon removed per request */}
        {tab === 'console' && (
          <div className="console">
            <div className="console-head"><strong>Console</strong><span className="meta">Live Node.js logs</span></div>
            <div className="console-body" role="log" aria-live="polite" ref={logRef}>
              {logs.length === 0 ? (
                <div className="console-line">[info] Waiting for log events…</div>
              ) : (
                logs.map(l => {
                  const t = new Date(l.ts).toLocaleTimeString()
                  const cls = `console-line ${l.level === 'request' ? 'req' : (l.level||'info')}`
                  return (
                    <div key={l.id} className={cls}>[{l.level}] {t} — {l.message}</div>
                  )
                })
              )}
            </div>
            <div className="console-foot">
              <input className="input" placeholder="Enter a command… (disabled in demo)" disabled style={{flex:1}} />
              <button className="btn btn-ghost" disabled>Send</button>
            </div>
          </div>
        )}

        {tab === 'servers' && (
          <div className="panel">
            <div className="panel-hd">
              <strong>Servers</strong>
              <form className="form-grid" onSubmit={onSubmit} style={{maxWidth:980}}>
                <input className="input" type="text" placeholder="Display name (optional)" value={name} onChange={(e)=>setName(e.target.value)} />
                <input className="input" type="text" placeholder="Hostname (required) e.g. play.example.com" value={host} onChange={(e)=>setHost(e.target.value)} required />
                <input className="input" type="url" placeholder="Map URL (optional) e.g. https://map.example.com" value={mapUrl} onChange={(e)=>setMapUrl(e.target.value)} />
                <input className="input" type="number" min="1" max="65535" placeholder="Bedrock Port (optional) e.g. 19132" value={bedrockPort} onChange={(e)=>setBedrockPort(e.target.value)} />
                <button className="btn btn-primary" type="submit" disabled={!canAdd || !adminOk}>Add</button>
              </form>
            </div>
            <div className="panel-bd">
              {error && <div className="srv-error" style={{marginBottom:8}}>{error}</div>}
              {loading ? (
                <div className="empty">Loading…</div>
              ) : (
                <div className="srv-grid">
                  {servers.length === 0 && (
                    <div className="empty">No servers yet. Add one above.</div>
                  )}
                  {servers.map(s => (
                    <ServerCard
                      key={s.id}
                      server={s}
                      onRemove={adminOk ? removeServer : undefined}
                      onUpdate={adminOk ? async (id, patch) => {
                        try {
                          const upd = await apiUpdateServer(id, patch)
                          setServers(prev => prev.map(x => x.id === id ? upd : x))
                        } catch (e) {
                          setError(String(e?.message || 'Failed to update server'))
                        }
                      } : undefined}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="panel">
            <div className="panel-hd"><strong>Users</strong></div>
            <div className="panel-bd">
              {adminOk ? <AdminUsers /> : <div className="empty">Admin access required.</div>}
            </div>
          </div>
        )}

        {tab === 'social' && (
          <div className="panel">
            <div className="panel-hd">
              <strong>Social Moderation</strong>
              <div style={{display:'flex', gap:8, alignItems:'center'}}>
                <select className="input" value={selectedGroup} onChange={async (e)=>{
                  const gid = e.target.value
                  setSelectedGroup(gid)
                  if (!adminOk) return
                  try {
                    const posts = await apiAdminSocialPosts(gid || undefined)
                    setSocialPosts(posts)
                  } catch { /* ignore */ }
                }}>
                  <option value="">All groups</option>
                  {socialGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <button className="btn btn-ghost" type="button" onClick={async ()=>{
                  if (!adminOk) return
                  try {
                    const [groups, posts] = await Promise.all([
                      apiAdminSocialGroups(),
                      apiAdminSocialPosts(selectedGroup || undefined),
                    ])
                    setSocialGroups(groups)
                    setSocialPosts(posts)
                    // pending members panel removed
                  } catch { /* ignore */ }
                }}>Refresh</button>
              </div>
            </div>
            <div className="panel-bd social-grid">
              {selectedGroup && (
                <div className="card span-all">
                  <div className="card-hd">
                    <strong>{groupDetails?.name || socialGroups.find(g=>String(g.id)===String(selectedGroup))?.name || 'Group'}</strong>
                    <div style={{display:'flex', gap:8, alignItems:'center'}}>
                      <button
                        className="btn btn-danger"
                        type="button"
                        onClick={async ()=>{
                          if (!adminOk || !selectedGroup) return
                          const name = groupDetails?.name || socialGroups.find(g=>String(g.id)===String(selectedGroup))?.name || 'this group'
                          const yes = window.confirm(`Delete ${name}? This cannot be undone.`)
                          if (!yes) return
                          try {
                            await apiAdminDeleteGroup(selectedGroup)
                            setSocialGroups(prev => prev.filter(g => String(g.id) !== String(selectedGroup)))
                            setSelectedGroup('')
                            setGroupDetails(null)
                            // Refresh posts for all groups
                            try { setSocialPosts(await apiAdminSocialPosts(undefined)) } catch { /* ignore */ }
                            // pending members panel removed
                          } catch (e) { console.error(e) }
                        }}
                      >Delete Group</button>
                      <a className="btn btn-ghost" href={`/social/groups/${encodeURIComponent(selectedGroup)}`} target="_blank" rel="noreferrer">Open Group ↗</a>
                    </div>
                  </div>
                  <div className="card-bd">
                    <div className="list">
                      <div className="row">
                        <span className="meta">ID</span>
                        <strong>{selectedGroup}</strong>
                      </div>
                      {groupDetails?.privacy && (
                        <div className="row"><span className="meta">Privacy</span><strong>{groupDetails.privacy}</strong></div>
                      )}
                      {groupDetails?.joinPolicy && (
                        <div className="row"><span className="meta">Join Policy</span><strong>{groupDetails.joinPolicy}</strong></div>
                      )}
                      {groupDetails?.blurb && (
                        <div className="row" style={{display:'block'}}>
                          <div className="meta">About</div>
                          <div style={{whiteSpace:'pre-wrap', opacity:.95}}>{groupDetails.blurb}</div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div className="card span-all">
                <div className="card-hd"><strong>Posts</strong></div>
                <div className="card-bd">
                  {!adminOk ? <div className="empty">Admin access required.</div> : (
                    <div className="post-list feed">
                      {socialPosts.map(p => {
                        const initial = (p.author?.[0] || '?').toUpperCase()
                        const when = p.created_at ? new Date(p.created_at).toLocaleString() : ''
                        return (
                          <div key={p.id} className="post rich">
                            <div className="post-header">
                              <div className="avatar-sq lg" aria-hidden>{initial}</div>
                              <div className="meta">
                                <div className="meta-line">
                                  <strong className="author">{p.author}</strong>
                                  <span className="sub">in <em>{p.group_name}</em></span>
                                  {when && <span className="sub">• {when}</span>}
                                </div>
                              </div>
                            </div>
                            <div className="post-body" style={{whiteSpace:'pre-wrap'}}>
                              {p.content}
                            </div>
                            <div className="post-actions">
                              <button className="btn btn-ghost" type="button" onClick={()=>{ setSelectedPost(p); setPostModalOpen(true) }}>View</button>
                              <button className="btn btn-danger" type="button" onClick={async ()=>{ if (!adminOk) return; try { await apiAdminDeletePost(p.id); setSocialPosts(prev => prev.filter(x => x.id !== p.id)) } catch (e) { console.error(e) } }}>Delete</button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
              {/* Pending Members card removed per request */}
            </div>
          </div>
        )}

        {/* Post Modal */}
        {postModalOpen && selectedPost && (
          <div className="modal-backdrop" onClick={(e)=>{ if (e.target === e.currentTarget) setPostModalOpen(false) }}>
            <div className="modal">
              <div className="modal-hd">
                <strong>Post by {selectedPost.author}</strong>
                <button className="btn btn-ghost" onClick={()=>setPostModalOpen(false)}>Close</button>
              </div>
              <div className="modal-bd">
                <div className="meta" style={{marginBottom:8}}>Group: {selectedPost.group_name} • ID: {selectedPost.id}</div>
                <div style={{whiteSpace:'pre-wrap'}}>{selectedPost.content}</div>
                <div style={{marginTop:12}}>
                  <div className="meta" style={{marginBottom:6}}>Comments</div>
                  {commentsLoading ? (
                    <div className="empty">Loading…</div>
                  ) : postComments.length === 0 ? (
                    <div className="empty">No comments.</div>
                  ) : (
                    <ul className="list">
                      {postComments.map(c => (
                        <li key={c.id} className="row"><strong>{c.author || c.username}</strong>: {c.text}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="modal-ft">
                <button className="btn btn-danger" onClick={async ()=>{ try { await apiAdminDeletePost(selectedPost.id); setSocialPosts(prev => prev.filter(x => x.id !== selectedPost.id)); setPostModalOpen(false); } catch (e) { console.error(e) } }}>Delete Post</button>
              </div>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="panel">
            <div className="panel-hd"><strong>Settings</strong></div>
            <div className="panel-bd">
              <div className="card">
                <div className="card-hd"><strong>Site Personalization</strong><span className="meta">Name, logo, and favicon</span></div>
                <form className="card-bd form-grid" onSubmit={async (e)=>{
                  e.preventDefault()
                  if (!adminOk) return
                  setSavingSettings(true)
                  try {
                    await apiAdminUpdateSettings({
                      site_name: siteSettings.siteName || '',
                      site_logo_url: siteSettings.siteLogoUrl || '',
                      site_favicon_url: siteSettings.siteFaviconUrl || '',
                    })
                    // refresh public settings to reflect saved
                    try {
                      const s = await apiPublicSettings()
                      setSiteSettings(s)
                      setHomepageHtml(s?.homepageHtml || '')
                    } catch { /* ignore */ }
                  } catch (e) {
                    alert(String(e?.message || 'Failed to save settings'))
                  } finally { setSavingSettings(false) }
                }}>
                  <label className="row">
                    <span className="meta">Site Name</span>
                    <input className="input" value={siteSettings.siteName || ''} onChange={(e)=>setSiteSettings(s=>({ ...s, siteName: e.target.value }))} placeholder="My Network" />
                  </label>
                  <label className="row">
                    <span className="meta">Logo URL</span>
                    <input className="input" type="url" value={siteSettings.siteLogoUrl || ''} onChange={(e)=>setSiteSettings(s=>({ ...s, siteLogoUrl: e.target.value }))} placeholder="https://example.com/logo.png" />
                  </label>
                  <label className="row">
                    <span className="meta">Favicon URL</span>
                    <input className="input" type="url" value={siteSettings.siteFaviconUrl || ''} onChange={(e)=>setSiteSettings(s=>({ ...s, siteFaviconUrl: e.target.value }))} placeholder="https://example.com/favicon.ico" />
                  </label>
                  <span></span>
                  <button className="btn btn-primary" type="submit" disabled={!adminOk || savingSettings}>{savingSettings ? 'Saving…' : 'Save'}</button>
                </form>
              </div>
              <div className="card" style={{marginTop:12}}>
                <div className="card-hd"><strong>Homepage Content</strong><span className="meta">Full HTML shown at the top of the home page</span></div>
                <form className="card-bd" onSubmit={async (e)=>{
                  e.preventDefault()
                  if (!adminOk) return
                  setSavingSettings(true)
                  try {
                    await apiAdminUpdateSettings({ homepage_html: String(homepageHtml || '') })
                    alert('Homepage content saved.')
                  } catch (e) {
                    alert(String(e?.message || 'Failed to save homepage content'))
                  } finally { setSavingSettings(false) }
                }}>
                  <div className="row" style={{display:'block'}}>
                    <div className="meta" style={{marginBottom:6}}>Editor (HTML)</div>
                    <textarea
                      className="input"
                      style={{ minHeight: 180, fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }}
                      value={homepageHtml}
                      onChange={(e)=>setHomepageHtml(e.target.value)}
                      placeholder="<section>\n  <small>Since 2023</small>\n  <h1>Vonix.Network</h1>\n  <p>Active since 2023, we’ve progressed through multiple stages—from early community tests to a stable, polished experience.</p>\n</section>"
                    />
                  </div>
                  <div className="row" style={{display:'block', marginTop:12}}>
                    <div className="meta" style={{marginBottom:6}}>Live Preview</div>
                    <div className="card" style={{padding:12}}>
                      <div dangerouslySetInnerHTML={{ __html: homepageHtml }} />
                    </div>
                  </div>
                  <div className="row" style={{marginTop:12}}>
                    <span />
                    <button className="btn btn-primary" type="submit" disabled={!adminOk || savingSettings}>{savingSettings ? 'Saving…' : 'Save Homepage'}</button>
                  </div>
                  <div className="meta" style={{marginTop:8}}>Note: This HTML is rendered as-is on the public homepage. Only include content you trust.</div>
                </form>
              </div>
              <div className="card" style={{marginTop:12}}>
                <div className="card-hd"><strong>Discord</strong><span className="meta">Configure without editing .env</span></div>
                <form className="card-bd form-grid" onSubmit={async (e)=>{
                  e.preventDefault()
                  if (!adminOk) return
                  setSavingSettings(true)
                  try {
                    if (siteSettings.discordEnabled && (!discordBotToken || !discordChannelId || !discordWebhookUrl)) {
                      alert('When Discord is enabled, Bot Token, Channel ID, and Webhook URL are required.')
                      setSavingSettings(false)
                      return
                    }
                    const payload = { discord_enabled: String(!!siteSettings.discordEnabled) }
                    if (discordBotToken) payload.DISCORD_BOT_TOKEN = discordBotToken
                    if (discordChannelId) payload.DISCORD_CHANNEL_ID = discordChannelId
                    if (discordWebhookUrl) payload.DISCORD_WEBHOOK_URL = discordWebhookUrl
                    await apiAdminUpdateSettings(payload)
                    alert('Saved. Note: a server restart may be required for Discord changes to fully apply.')
                    // clear sensitive inputs after save
                    setDiscordBotToken('')
                    setDiscordChannelId('')
                    setDiscordWebhookUrl('')
                    // refresh public settings so UI reflects toggle
                    try { setSiteSettings(await apiPublicSettings()) } catch { /* ignore */ }
                  } catch (e) {
                    alert(String(e?.message || 'Failed to save'))
                  } finally { setSavingSettings(false) }
                }}>
                  <label className="row">
                    <span className="meta">Enable Discord Feed</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={siteSettings.discordEnabled ? 'true' : 'false'}
                      onClick={()=>setSiteSettings(s=>({ ...s, discordEnabled: !s.discordEnabled }))}
                      className="btn btn-ghost"
                      style={{
                        display:'inline-flex',
                        alignItems:'center',
                        gap:10,
                        border:'1px solid #444',
                        padding:'6px 10px',
                        borderRadius:20,
                        background: siteSettings.discordEnabled ? 'linear-gradient(90deg,#4caf50,#66bb6a)' : 'transparent',
                        color: siteSettings.discordEnabled ? '#fff' : 'inherit'
                      }}
                    >
                      <span
                        aria-hidden
                        style={{
                          width:32,
                          height:18,
                          borderRadius:12,
                          background:'#222',
                          position:'relative',
                          display:'inline-block'
                        }}
                      >
                        <span style={{
                          position:'absolute',
                          top:2,
                          left: siteSettings.discordEnabled ? 16 : 2,
                          width:14,
                          height:14,
                          borderRadius:'50%',
                          background: siteSettings.discordEnabled ? '#8bc34a' : '#888',
                          transition:'left .15s ease'
                        }} />
                      </span>
                      {siteSettings.discordEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </label>
                  {siteSettings.discordEnabled && (
                  <label className="row">
                    <span className="meta">Discord Bot Token</span>
                    <input className="input" type="password" value={discordBotToken} onChange={(e)=>setDiscordBotToken(e.target.value)} placeholder="Bot token" required={siteSettings.discordEnabled} />
                  </label>
                  )}
                  {siteSettings.discordEnabled && (
                  <label className="row">
                    <span className="meta">Discord Channel ID</span>
                    <input className="input" value={discordChannelId} onChange={(e)=>setDiscordChannelId(e.target.value)} placeholder="123456789012345678" required={siteSettings.discordEnabled} />
                  </label>
                  )}
                  {siteSettings.discordEnabled && (
                  <label className="row">
                    <span className="meta">Discord Webhook URL</span>
                    <input className="input" type="url" value={discordWebhookUrl} onChange={(e)=>setDiscordWebhookUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/..." required={siteSettings.discordEnabled} />
                  </label>
                  )}
                  <span></span>
                  <button className="btn btn-primary" type="submit" disabled={!adminOk || savingSettings || discordMissingRequired}>{savingSettings ? 'Saving…' : 'Save'}</button>
                </form>
              </div>
              {!adminOk && <div className="empty" style={{marginTop:12}}>Admin access required to modify settings.</div>}
            </div>
          </div>
        )}
      </div>
      <aside className="rail" aria-label="Status">
        <div className="rail-card">
          <h4>Instance</h4>
          <div className="kv"><span>Uptime</span><strong>{metrics ? `${Math.floor((metrics.uptimeSeconds||0)/3600)}h` : '—'}</strong></div>
          <div className="kv"><span>UTC</span><strong>{metrics ? new Date(metrics.timeUTC).toLocaleTimeString('en-GB',{hour12:false}) : '—'}</strong></div>
          <div className="kv"><span>Node</span><strong>{metrics?.nodeVersion ?? '—'}</strong></div>
        </div>
        <div className="rail-card">
          <h4>Counts</h4>
          <div className="kv"><span>Servers</span><strong>{servers.length}</strong></div>
          <div className="kv"><span>Users</span><strong>{metrics?.usersCount ?? '—'}</strong></div>
          <div className="kv"><span>Admins</span><strong>{metrics?.adminsCount ?? '—'}</strong></div>
        </div>
        <div className="rail-card">
          <h4>Resources</h4>
          <div className="kv"><span>Memory</span><strong>{metrics ? `${Math.floor((metrics.memoryMB||0)/1024*10)/10} GB` : '—'}</strong></div>
        </div>
      </aside>
      </div>
    </section>
  )
}
