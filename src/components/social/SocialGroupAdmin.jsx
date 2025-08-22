import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { apiApproveMember, apiBanMember, apiCreateInvite, apiDemoteModerator, apiDeleteGroup, apiDenyMember, apiGetGroup, apiGroupMemberCounts, apiGroupMembers, apiListInvites, apiPromoteModerator, apiRevokeInvite, apiUnbanMember, apiUpdateGroupSettings } from '../../api'
import './social.css'


export default function SocialGroupAdmin() {
  // Hamburger menu state and mobile check (must be before any early return)
  const [menuOpen, setMenuOpen] = useState(false);
  const isMobile = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 600px)').matches;

  const { slug, id } = useParams()
  const groupKey = slug || id
  const navigate = useNavigate()
  const [group, setGroup] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('overview') // overview | members | requests | banned | invites | settings | danger



  // Members data
  const [joined, setJoined] = useState([])
  const [pending, setPending] = useState([])
  const [banned, setBanned] = useState([])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [counts, setCounts] = useState({ joined: 0, pending: 0, banned: 0 })
  const [page, setPage] = useState({ members: 0, requests: 0, banned: 0 })
  const pageSize = 24
  const [invites, setInvites] = useState([])
  const [newInvite, setNewInvite] = useState({ maxUses: '', expiresAt: '' })

  const pushToast = (text, tone = 'ok') => {
    setToast({ text, tone })
    setTimeout(() => setToast(null), 2500)
  }

  useEffect(() => {
    let gone = false
    setLoading(true)
    setError('')
  apiGetGroup(groupKey).then(g => {
      if (gone) return
      // Gate: only owner/admin
      const role = g?.membership?.role
      if (!role || (role !== 'owner' && role !== 'admin')) {
        navigate(`/social/groups/${encodeURIComponent(groupKey)}`, { replace: true })
        return
      }
  setGroup(g)
    }).catch(() => setError('Failed to load group')).finally(() => { if (!gone) setLoading(false) })
    return () => { gone = true }
  }, [groupKey, navigate])

  // Load lists for current tab
  useEffect(() => {
    (async () => {
      if (!group) return
      try {
        // counts
        try {
          setCounts(await apiGroupMemberCounts(group.id))
        } catch {
          /* ignore */
        }
  if (tab === 'members') setJoined(await apiGroupMembers(group.id, { status: 'joined', limit: pageSize, offset: page.members * pageSize }))
  if (tab === 'requests') setPending(await apiGroupMembers(group.id, { status: 'pending', limit: pageSize, offset: page.requests * pageSize }))
  if (tab === 'banned') setBanned(await apiGroupMembers(group.id, { status: 'banned', limit: pageSize, offset: page.banned * pageSize }))
  if (tab === 'invites') setInvites(await apiListInvites(group.id))
      } catch {
        // ignore
      }
    })()
  }, [tab, group, page])

  const filtered = (rows) => {
    const q = filter.trim().toLowerCase()
    if (!q) return rows
  return rows.filter(r => (r.display_name || r.username || '').toLowerCase().includes(q))
  }

  const approve = async (userId) => {
  try { await apiApproveMember(group.id, userId); setPending(p => p.filter(x => x.user_id !== userId)); pushToast('Approved') } catch { /* ignore */ }
  }
  const deny = async (userId) => {
  try { await apiDenyMember(group.id, userId); setPending(p => p.filter(x => x.user_id !== userId)); pushToast('Denied') } catch { /* ignore */ }
  }
  const ban = async (userId) => {
    if (!window.confirm('Ban this member from the group?')) return
  try { await apiBanMember(group.id, userId); setJoined(j => j.filter(x => x.user_id !== userId)); if (tab === 'banned') setBanned(await apiGroupMembers(group.id, { status: 'banned' })); pushToast('Banned') } catch { /* ignore */ }
  }
  const unban = async (userId) => {
  try { await apiUnbanMember(group.id, userId); setBanned(b => b.filter(x => x.user_id !== userId)); pushToast('Unbanned') } catch { /* ignore */ }
  }
  const promote = async (userId) => {
  try { await apiPromoteModerator(group.id, userId); setJoined(j => j.map(m => m.user_id === userId ? { ...m, role: 'admin' } : m)); pushToast('Promoted') } catch { /* ignore */ }
  }
  const demote = async (userId) => {
    if (!window.confirm('Remove moderator role from this user?')) return
  try { await apiDemoteModerator(group.id, userId); setJoined(j => j.map(m => m.user_id === userId ? { ...m, role: 'member' } : m)); pushToast('Demoted') } catch { /* ignore */ }
  }

  const [privacy, setPrivacy] = useState('public')
  const [joinPolicy, setJoinPolicy] = useState('open')
  const [imageUrl, setImageUrl] = useState('')
  useEffect(() => {
    if (!group) return
    setPrivacy(group.privacy)
  setJoinPolicy(group.joinPolicy)
  setImageUrl(group.imageUrl || '')
  }, [group])

  const saveSettings = async () => {
    try {
      setBusy(true)
  const payload = privacy === 'private' ? { privacy, imageUrl } : { privacy, joinPolicy, imageUrl }
  await apiUpdateGroupSettings(group.id, payload)
  const fresh = await apiGetGroup(group.id)
      setGroup(fresh)
      pushToast('Settings saved')
    } catch {
      setError('Failed to save settings')
    } finally { setBusy(false) }
  }

  const destroyGroup = async () => {
    if (!window.confirm('Delete this group permanently?')) return
  try { await apiDeleteGroup(group.id); navigate('/social/groups', { replace: true }) } catch { setError('Failed to delete group') }
  }

  const tabs = useMemo(() => ([
    { id: 'overview', label: 'Overview' },
    { id: 'members', label: `Members${counts.joined?` (${counts.joined})`:''}` },
    { id: 'requests', label: `Requests${counts.pending?` (${counts.pending})`:''}` },
    { id: 'banned', label: `Banned${counts.banned?` (${counts.banned})`:''}` },
  { id: 'invites', label: 'Invites' },
  { id: 'settings', label: 'Settings' },
    { id: 'danger', label: 'Danger Zone' },
  ]), [counts])

  if (loading) return <div className="social-card"><h2>Loading…</h2></div>
  if (error) return <div className="social-card"><h2>Error</h2><p>{error}</p></div>
  if (!group) return null



  return (
    <div className="social-card group-admin">
      <div className="admin-hd">
        <div className="admin-hd-left">
          <div className="group-avatar" aria-hidden>
            {group.imageUrl ? <img src={group.imageUrl} alt="Group" /> : null}
          </div>
          <div>
            <h1 style={{margin:0}}>{group.name}</h1>
            <div className="meta-row"><span className="chip">{group.members} members</span> <span className="chip">{group.privacy}</span></div>
          </div>
        </div>
        <div className="admin-hd-right">
          <Link className="btn-ghost" to={`/social/groups/${encodeURIComponent(group.id)}`}>View Group</Link>
        </div>
      </div>

      {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
      {error && <div className="form-error" style={{marginBottom:8}}>{error}</div>}

      {/* Hamburger menu for mobile */}
      {isMobile ? (
        <div className="admin-tabs-mobile">
          <button className="hamburger" aria-label="Open menu" onClick={()=>setMenuOpen(m=>!m)}>
            <span style={{display:'inline-block',fontSize:'1.7em',lineHeight:1}}>&#9776;</span>
          </button>
          <span style={{marginLeft:12,fontWeight:800}}>{tabs.find(t=>t.id===tab)?.label}</span>
          {menuOpen && (
            <div className="dropdown-menu">
              {tabs.map(t => (
                <button key={t.id} className={`tab${tab===t.id?' active':''}`} onClick={()=>{setTab(t.id);setMenuOpen(false);}}>{t.label}</button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="admin-tabs">
          {tabs.map(t => (
            <button key={t.id} className={`tab${tab===t.id?' active':''}`} onClick={()=>setTab(t.id)}>{t.label}</button>
          ))}
        </div>
      )}

      {/* Overview */}
      {tab === 'overview' && (
        <div className="panel group-admin-overview">
          <div className="overview-header">
            <div className="overview-avatar">
              {group.imageUrl ? <img src={group.imageUrl} alt="Group" /> : <div className="avatar-placeholder" />}
            </div>
            <div className="overview-info">
              <h2>{group.name}</h2>
              <div className="overview-meta">
                <span className="chip"><span role="img" aria-label="members">👥</span> {group.members} members</span>
                <span className="chip"><span role="img" aria-label="privacy">🔒</span> {group.privacy}</span>
              </div>
              <div className="overview-blurb">{group.blurb}</div>
            </div>
          </div>
          <div className="overview-cards">
            <div className="overview-card">
              <div className="card-title"><span role="img" aria-label="settings">⚙️</span> Settings</div>
              <div className="card-detail">Privacy: <strong>{group.privacy}</strong></div>
              <div className="card-detail">Join Policy: <strong>{group.joinPolicy}</strong></div>
              <button className="mini-btn" onClick={()=>setTab('settings')}>Edit Settings</button>
            </div>
            <div className="overview-card">
              <div className="card-title"><span role="img" aria-label="requests">📝</span> Requests</div>
              <div className="card-detail">Pending: <strong>{counts.pending}</strong></div>
              <button className="mini-btn" onClick={()=>setTab('requests')}>Review Requests</button>
            </div>
            <div className="overview-card">
              <div className="card-title"><span role="img" aria-label="banned">🚫</span> Banned</div>
              <div className="card-detail">Banned: <strong>{counts.banned}</strong></div>
              <button className="mini-btn" onClick={()=>setTab('banned')}>Review Bans</button>
            </div>
          </div>
        </div>
      )}

      {/* Members */}
      {tab === 'members' && (
        <div className="panel">
          <div className="panel-hd">
            <h3>Members</h3>
            <input className="text-input" placeholder="Search members…" value={filter} onChange={(e)=>setFilter(e.target.value)} />
          </div>
          <div className="row" style={{justifyContent:'space-between', alignItems:'center', marginBottom:8}}>
            <span className="chip">Page {page.members+1}</span>
            <div className="row" style={{gap:8}}>
              <button className="btn-ghost" disabled={page.members===0} onClick={()=>setPage(p=>({...p, members: Math.max(0, p.members-1)}))}>Prev</button>
              <button className="btn-ghost" onClick={()=>setPage(p=>({...p, members: p.members+1}))}>Next</button>
            </div>
          </div>
          {filtered(joined).length === 0 ? <div className="empty-state">No members found.</div> : (
            <div className="pill-list">
              {filtered(joined).map(m => {
                const name = m.display_name || m.username
                const avatar = `https://minotar.net/avatar/${encodeURIComponent(m.username || name)}/32`
                return (
                  <div key={m.user_id} className="pill">
                    <img className="pill-avatar" src={avatar} alt="avatar" />
                    <span className="pill-name">{name}</span>
                    <span className={`pill-role role-${m.role}`}>{m.role}</span>
                    <span className="pill-actions">
                      {m.role === 'member' && <button className="btn-ghost" onClick={()=>promote(m.user_id)}>Make mod</button>}
                      {m.role === 'admin' && <button className="btn-ghost" onClick={()=>demote(m.user_id)}>Remove mod</button>}
                      {m.role !== 'owner' && <button className="btn-ghost" onClick={()=>ban(m.user_id)}>Ban</button>}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Requests */}
      {tab === 'requests' && (
        <div className="panel">
          <div className="panel-hd">
            <h3>Join Requests</h3>
            <input className="text-input" placeholder="Search…" value={filter} onChange={(e)=>setFilter(e.target.value)} />
          </div>
          <div className="row" style={{justifyContent:'space-between', alignItems:'center', marginBottom:8}}>
            <span className="chip">Page {page.requests+1}</span>
            <div className="row" style={{gap:8}}>
              <button className="btn-ghost" disabled={page.requests===0} onClick={()=>setPage(p=>({...p, requests: Math.max(0, p.requests-1)}))}>Prev</button>
              <button className="btn-ghost" onClick={()=>setPage(p=>({...p, requests: p.requests+1}))}>Next</button>
            </div>
          </div>
          {filtered(pending).length === 0 ? <div className="empty-state">No pending requests.</div> : (
            <div className="pill-list">
              {filtered(pending).map(p => {
                const name = p.display_name || p.username
                const avatar = `https://minotar.net/avatar/${encodeURIComponent(p.username || name)}/32`
                return (
                  <div key={p.user_id} className="pill">
                    <img className="pill-avatar" src={avatar} alt="avatar" />
                    <span className="pill-name">{name}</span>
                    <span className="pill-role role-pending">pending</span>
                    <span className="pill-actions">
                      <button className="btn-ghost" onClick={()=>approve(p.user_id)}>Approve</button>
                      <button className="btn-ghost" onClick={()=>deny(p.user_id)}>Deny</button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Banned */}
      {tab === 'banned' && (
        <div className="panel">
          <div className="panel-hd"><h3>Banned Users</h3></div>
          <div className="row" style={{justifyContent:'space-between', alignItems:'center', marginBottom:8}}>
            <span className="chip">Page {page.banned+1}</span>
            <div className="row" style={{gap:8}}>
              <button className="btn-ghost" disabled={page.banned===0} onClick={()=>setPage(p=>({...p, banned: Math.max(0, p.banned-1)}))}>Prev</button>
              <button className="btn-ghost" onClick={()=>setPage(p=>({...p, banned: p.banned+1}))}>Next</button>
            </div>
          </div>
          {filtered(banned).length === 0 ? <div className="empty-state">No banned users.</div> : (
            <div className="pill-list">
              {filtered(banned).map(b => {
                const name = b.display_name || b.username
                const avatar = `https://minotar.net/avatar/${encodeURIComponent(b.username || name)}/32`
                return (
                  <div key={b.user_id} className="pill">
                    <img className="pill-avatar" src={avatar} alt="avatar" />
                    <span className="pill-name">{name}</span>
                    <span className="pill-role role-banned">banned</span>
                    <span className="pill-actions">
                      <button className="btn-ghost" onClick={()=>unban(b.user_id)}>Unban</button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Settings */}
      {tab === 'invites' && (
        <div className="panel">
          <h3>Invite Links</h3>
          <div className="form-grid">
            <label>Max Uses</label>
            <input className="text-input" type="number" min="1" placeholder="unlimited" value={newInvite.maxUses} onChange={(e)=>setNewInvite(v=>({...v, maxUses:e.target.value}))} />
            <label>Expires At</label>
            <input className="text-input" type="datetime-local" value={newInvite.expiresAt} onChange={(e)=>setNewInvite(v=>({...v, expiresAt:e.target.value}))} />
          </div>
          <div className="row" style={{marginTop:8, gap:8}}>
            <button className="btn-ghost" onClick={async()=>{
              try {
                const payload = {
                  maxUses: newInvite.maxUses ? Number(newInvite.maxUses) : undefined,
                  expiresAt: newInvite.expiresAt || undefined,
                }
                await apiCreateInvite(group.id, payload)
                setInvites(await apiListInvites(group.id))
                setNewInvite({ maxUses:'', expiresAt:'' })
                pushToast('Invite created')
              } catch { pushToast('Failed to create invite','err') }
            }}>Create Invite</button>
          </div>
          <div className="divider" />
          {invites.length === 0 ? <div className="empty-state">No invites yet.</div> : (
            <div className="post-list">
              {invites.map(iv => {
                const url = `${window.location.origin}/social/groups/${encodeURIComponent(group.id)}?invite=${encodeURIComponent(iv.code)}`
                const info = []
                if (iv.max_uses != null) {
                  info.push(`${iv.uses}/${iv.max_uses} used`)
                } else {
                  info.push(`${iv.uses} used`)
                }
                if (iv.expires_at) info.push(`expires ${new Date(iv.expires_at).toLocaleString()}`)
                if (iv.revoked) info.push('revoked')
                return (
                  <div key={iv.id} className="post">
                    <div className="post-body">
                      <div style={{display:'flex', justifyContent:'space-between', gap:8, alignItems:'center'}}>
                        <div style={{minWidth:0}}>
                          <div style={{fontWeight:800, color:'var(--ink)'}}>{iv.code}</div>
                          <div style={{color:'rgba(245,240,230,0.8)', wordBreak:'break-all'}}>{url}</div>
                          <div style={{color:'rgba(245,240,230,0.75)'}}>{info.join(' • ')}</div>
                        </div>
                        <div className="row" style={{gap:8}}>
                          <button className="btn-ghost" onClick={()=>navigator.clipboard?.writeText(url)}>Copy</button>
                          {!iv.revoked && <button className="btn-ghost" onClick={async()=>{ try { await apiRevokeInvite(group.id, iv.id); setInvites(await apiListInvites(group.id)); pushToast('Revoked') } catch { /* ignore */ } }}>Revoke</button>}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Settings */}
      {tab === 'settings' && (
        <div className="panel">
          <h3>Group Settings</h3>
          <div className="form-grid">
            <label>Group Image (URL)</label>
            <div className="row" style={{gap:8, alignItems:'center'}}>
              <input className="text-input" style={{flex:1}} placeholder="https://…" value={imageUrl} onChange={(e)=>setImageUrl(e.target.value)} />
              {imageUrl ? <img src={imageUrl} alt="preview" className="pill-avatar" /> : null}
            </div>
            <label>Privacy</label>
            <select className="text-input" value={privacy} onChange={(e)=>{ const v=e.target.value; setPrivacy(v); if (v==='private') setJoinPolicy('approval') }}>
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>
            {privacy !== 'private' && (
              <>
                <label>Join Policy</label>
                <select className="text-input" value={joinPolicy} onChange={(e)=>setJoinPolicy(e.target.value)}>
                  <option value="open">Open (no approval)</option>
                  <option value="approval">Approval required</option>
                </select>
              </>
            )}
          </div>
          <div className="row" style={{marginTop:12}}>
            <button className="join-btn" disabled={busy} onClick={saveSettings}>Save Settings</button>
          </div>
        </div>
      )}

      {/* Danger */}
      {tab === 'danger' && (
        <div className="panel danger">
          <h3>Danger Zone</h3>
          <p>Deleting a group will remove all its posts, comments, and membership data.</p>
          <button className="btn btn-danger" disabled={busy} onClick={destroyGroup}>Delete Group</button>
        </div>
      )}
    </div>
  )
}
