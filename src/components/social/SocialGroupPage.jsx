import React, { useEffect, useMemo, useState } from 'react'
import BBEditor from '../BBEditor'
import PostRenderer from '../PostRenderer'
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom'
import { apiGetGroup, apiGroupJoin, apiGroupLeave, apiGroupPosts, apiCreatePost, apiToggleLike, apiPostComments, apiCreateComment, apiGroupMembers, apiPromoteModerator, apiDemoteModerator, apiUpdateGroupSettings, apiApproveMember, apiDenyMember, apiDeleteGroup, apiBanMember, apiUnbanMember, apiUpdatePost, apiDeletePost, apiAuthMe, apiGroupChatStatus, apiGroupChatJoin, apiGroupChatLeave } from '../../api'
import './social.css'

// Helpers to align post rendering with SocialFeed
const avatarUrl = (mcName, size = 48) => `https://mc-heads.net/avatar/${encodeURIComponent(mcName || 'player')}/${size}`
const timeAgo = (iso) => {
  try {
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
    if (s < 60) return `${s}s`
    const m = Math.floor(s/60); if (m < 60) return `${m}m`
    const h = Math.floor(m/60); if (h < 24) return `${h}h`
    const d = Math.floor(h/24); if (d < 7) return `${d}d`
    const w = Math.floor(d/7); if (w < 4) return `${w}w`
    const mo = Math.floor(d/30); if (mo < 12) return `${mo}mo`
    const y = Math.floor(d/365); return `${y}y`
  } catch { return '' }
}

const escapeHtml = (s) => String(s)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')

const safeUrl = (u) => {
  try {
    const url = new URL(u, window.location.origin)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    return ''
  } catch { return '' }
}

// Minimal BBCode to HTML (bold/italic/underline/url/img + line breaks)
const bbcodeToHtml = (input) => {
  let s = escapeHtml(input || '')
  s = s.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>')
       .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>')
       .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1<\/u>')
  s = s.replace(/\[url\]([^\[]+?)\[\/url\]/gi, (m, href) => {
    const safe = safeUrl(href.trim()); if (!safe) return href
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}<\/a>`
  })
  s = s.replace(/\[url=([^\]]+?)\]([\s\S]*?)\[\/url\]/gi, (m, href, text) => {
    const safe = safeUrl(href.trim()); if (!safe) return text
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${text}<\/a>`
  })
  s = s.replace(/\[img\]([^\[]+?)\[\/img\]/gi, (m, src) => {
    const url = safeUrl(src.trim()); if (!url) return ''
    return `<img src="${url}" alt="image" \/>`
  })
  s = s.replace(/\r?\n/g, '<br/>')
  return s
}

export default function SocialGroupPage() {
  const { slug, id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const groupKey = slug || id
  const [group, setGroup] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [posts, setPosts] = useState([])
  const [composer, setComposer] = useState('')
  const [loadingPosts, setLoadingPosts] = useState(false)
  const [expandedComments, setExpandedComments] = useState(() => new Map()) // postId -> comments array
  const [showSettings, setShowSettings] = useState(false)
  const [editPostId, setEditPostId] = useState(null)
  const [editText, setEditText] = useState('')
  const [menuOpenId, setMenuOpenId] = useState(null)
  const [currentUserId, setCurrentUserId] = useState(null)
  const [chat, setChat] = useState({ exists: false, joined: false, threadId: null })

  useEffect(() => {
    let gone = false
    setLoading(true)
    setError('')
  // Load current user id for author gating
  apiAuthMe().then(u => { if (!gone) setCurrentUserId(u?.id || null) }).catch(() => { if (!gone) setCurrentUserId(null) })
  const invite = new URLSearchParams(location.search).get('invite') || undefined
  apiGetGroup(groupKey, { invite }).then(data => {
      if (gone) return
      setGroup(data)
    }).catch(err => {
      if (gone) return
      setError(err?.message || 'Failed to load group')
    }).finally(() => {
      if (gone) return
      setLoading(false)
    })
    return () => { gone = true }
  }, [groupKey, location.search])

  useEffect(() => {
    if (!group) return
    let gone = false
    setLoadingPosts(true)
  apiGroupPosts(group.id, { limit: 20 }).then(data => {
      if (gone) return
      setPosts(Array.isArray(data) ? data : [])
    }).catch(() => {
      if (gone) return
      setPosts([])
    }).finally(() => { if (!gone) setLoadingPosts(false) })
    return () => { gone = true }
  }, [group])

  useEffect(() => {
    let gone = false
    if (group?.membership?.isMember) {
      apiGroupChatStatus(group.id).then(s => { if (!gone) setChat(s) }).catch(()=>{ if (!gone) setChat({ exists:false, joined:false }) })
    } else {
      setChat({ exists:false, joined:false })
    }
    return () => { gone = true }
  }, [group?.id, group?.membership?.isMember])

  const onJoin = async () => {
    if (!group) return
    try {
      setBusy(true)
  await apiGroupJoin(group.id)
      // Refresh group to get updated counts + membership
  const fresh = await apiGetGroup(group.id)
      setGroup(fresh)
    } catch (e) {
      console.error('join failed', e)
    } finally { setBusy(false) }
  }

  const onLeave = async () => {
    if (!group) return
    try {
      setBusy(true)
  await apiGroupLeave(group.id)
      // If the group is private, non-members cannot view it; go back to groups list.
      if (group.privacy === 'private') {
        navigate('/social/groups', { replace: true })
        return
      }
      // For public groups, refresh to reflect membership and counts.
      try {
  const fresh = await apiGetGroup(group.id)
        setGroup(fresh)
      } catch {
        // If refresh fails (e.g., permissions), fall back to groups list
        navigate('/social/groups', { replace: true })
      }
    } catch (e) {
      console.error('leave failed', e)
    } finally { setBusy(false) }
  }

  const submitPost = async (e) => {
    e.preventDefault()
    if (!group || !composer.trim()) return
    try {
      setBusy(true)
  const created = await apiCreatePost(group.id, { content: composer.trim() })
      setComposer('')
      setPosts(prev => [created, ...prev])
    } catch (e) {
      console.error('post failed', e)
    } finally { setBusy(false) }
  }

  const toggleLike = async (postId) => {
    try {
      const r = await apiToggleLike(postId)
      setPosts(prev => prev.map(p => p.id === postId ? { ...p, likes: r.count } : p))
  } catch { /* ignore */ }
  }

  const toggleComments = async (postId) => {
    setExpandedComments(prev => {
      const next = new Map(prev)
      if (next.has(postId)) { next.delete(postId); return next }
      next.set(postId, null)
      return next
    })
    try {
      const list = await apiPostComments(postId)
      setExpandedComments(prev => {
        const next = new Map(prev)
        next.set(postId, list)
        return next
      })
    } catch {
      setExpandedComments(prev => {
        const next = new Map(prev)
        next.set(postId, [])
        return next
      })
    }
  }

  const addComment = async (postId, text) => {
    try {
      const c = await apiCreateComment(postId, { text })
      setExpandedComments(prev => {
        const next = new Map(prev)
        const arr = Array.isArray(next.get(postId)) ? next.get(postId) : []
        next.set(postId, [...arr, c])
        return next
      })
  } catch { /* ignore */ }
  }

  const crumbs = useMemo(() => ([
    { label: 'Groups', to: '/social/groups' },
    { label: group ? group.name : 'Unknown Group' },
  ]), [group])

  if (loading) {
    return (
      <div className="social-card">
        <h2>Loading…</h2>
      </div>
    )
  }

  if (error || !group) {
    return (
      <div className="social-card">
        <h2>Group Not Found</h2>
        <p>We couldn’t find that group. Return to <Link to="/social/groups">Groups</Link>.</p>
      </div>
    )
  }

  return (
    <div className="social-card group-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        {crumbs.map((c, i) => (
          <span key={i}>
            {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
            {i < crumbs.length - 1 && <span className="sep">/</span>}
          </span>
        ))}
      </nav>

      <header className="group-header">
        {group.imageUrl ? (
          <img className="group-avatar" src={group.imageUrl} alt="Group" />
        ) : (
          <div className="group-avatar" aria-hidden />
        )}
        <div className="group-meta">
          <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:8}}>
            <h1 style={{margin:0}}>{group.name}</h1>
            {(group.membership?.role === 'owner' || group.membership?.role === 'admin') && (
              <div style={{display:'flex', gap:8}}>
                <Link className="btn-ghost" to={`/social/groups/${encodeURIComponent(group.id)}/admin`}>Manage</Link>
                <button className="btn-ghost" type="button" onClick={()=>setShowSettings(true)}>Quick Settings</button>
              </div>
            )}
          </div>
          <p className="blurb">{group.blurb}</p>
          <div className="stats"><span className="chip">{group.members} members</span></div>
          <div className="cta-row">
            {(() => {
              const m = group.membership
              if (m?.isMember) {
                return (
                  <>
                    <button className="join-btn joined" type="button" disabled>Joined</button>
                    <button className="mute-btn" type="button" disabled={busy} onClick={onLeave}>Leave</button>
                    {chat.exists ? (
                      chat.joined ? (
                        <>
                          <a className="gold-btn" href="/social/messages">Open chat</a>
                          {m.role !== 'owner' && (
                            <button className="mute-btn" type="button" onClick={async()=>{ try { await apiGroupChatLeave(group.id); const s = await apiGroupChatStatus(group.id); setChat(s) } catch { /* ignore */ } }}>Leave chat</button>
                          )}
                        </>
                      ) : (
                        <button className="gold-btn" type="button" onClick={async()=>{ try { await apiGroupChatJoin(group.id); const s = await apiGroupChatStatus(group.id); setChat(s) } catch { /* ignore */ } }}>Join chat</button>
                      )
                    ) : null}
                  </>
                )
              }
              if (m?.status === 'pending') {
                return <button className="join-btn" type="button" disabled>Pending approval</button>
              }
              const label = (group.privacy === 'public' && group.joinPolicy === 'open') ? 'Join' : 'Request to join'
              return <button className="join-btn" type="button" disabled={busy} onClick={onJoin}>{label}</button>
            })()}
            <button className="mute-btn" type="button" disabled>Mute</button>
          </div>
        </div>
      </header>

  {/* group-about section removed */}

  {/* group-manage section removed */}

      {showSettings && (group.membership?.role === 'owner' || group.membership?.role === 'admin') && (
        <GroupSettings
          group={group}
          onClose={()=>setShowSettings(false)}
          onUpdated={async ()=>{ const fresh = await apiGetGroup(group.id); setGroup(fresh) }}
        />
      )}

      <section className="group-feed">
        <h2>Recent Posts</h2>
        {group.membership?.isMember && (
          <form onSubmit={submitPost} className="post-composer">
            <BBEditor
              value={composer}
              onChange={setComposer}
              placeholder="Share something with the group…"
              rows={3}
            />
            <div className="row">
              <button className="join-btn" disabled={busy || !composer.trim()} type="submit">Post</button>
            </div>
          </form>
        )}
        <div className="post-list feed">
          {loadingPosts ? (
            <div className="empty-state">Loading posts…</div>
          ) : posts.length === 0 ? (
            <div className="empty-state">No posts yet.</div>
          ) : posts.map(p => (
            <article key={p.id} className="post rich post-card">
              <header className="post-header">
                <span className="avatar-sq" aria-hidden>
                  <img className="avatar-img" src={avatarUrl(p.username || p.author, 48)} alt={`${p.author} avatar`} />
                </span>
                <div className="meta">
                  <div className="meta-line">
                    <strong className="author">{p.author}</strong>
                    <span className="sub"><time>{timeAgo(p.ts)}</time></span>
                  </div>
                </div>
                {(currentUserId && currentUserId === p.authorId) && (
                  <div style={{marginLeft:'auto', position:'relative'}}>
                    <button className="btn-ghost" onClick={()=>setMenuOpenId(menuOpenId===p.id?null:p.id)} aria-haspopup="menu" aria-expanded={menuOpenId===p.id}>⋯</button>
                    {menuOpenId===p.id && (
                      <div className="menu" role="menu" style={{position:'absolute', right:0, top:'100%', background:'rgba(25,20,10,0.95)', border:'1px solid rgba(215,182,108,0.3)', borderRadius:8, padding:6, zIndex:50}}>
                        <button className="btn-link" role="menuitem" onClick={()=>{ setEditPostId(p.id); setEditText(p.content); setMenuOpenId(null) }}>Edit</button>
                        <button className="btn-link" role="menuitem" onClick={async()=>{ if (!window.confirm('Delete this post?')) return; try { await apiDeletePost(p.id); setPosts(prev=>prev.filter(x=>x.id!==p.id)) } catch (e) { console.error('delete failed', e) } finally { setMenuOpenId(null) } }}>Delete</button>
                      </div>
                    )}
                  </div>
                )}
              </header>

              {editPostId === p.id ? (
                <form onSubmit={async (e)=>{ e.preventDefault(); try { const upd = await apiUpdatePost(p.id, { content: editText.trim() }); setPosts(prev=>prev.map(x=>x.id===p.id?{...x, content: upd.content }: x)); setEditPostId(null); setEditText('') } catch (e) { console.error('update failed', e) } }} className="post-composer">
                  <BBEditor rows={3} value={editText} onChange={setEditText} />
                  <div className="row">
                    <button className="join-btn" type="submit" disabled={!editText.trim()}>Save</button>
                    <button className="mute-btn" type="button" onClick={()=>{ setEditPostId(null); setEditText('') }}>Cancel</button>
                  </div>
                </form>
              ) : (
                <div className="content-panel">
                  <PostRenderer content={p.content} />
                </div>
              )}

              <div className="post-footer">
                <div className="actions-right">
                  <button type="button" className="btn-ghost" onClick={() => toggleLike(p.id)}>Like <span className="badge">{p.likes||0}</span></button>
                  <button type="button" className="btn-ghost" onClick={() => toggleComments(p.id)}>Comments</button>
                </div>
              </div>

              {expandedComments.has(p.id) && (
                <div className="comments">
                  {expandedComments.get(p.id) == null ? (
                    <div className="loading">Loading…</div>
                  ) : expandedComments.get(p.id).length === 0 ? (
                    <div className="empty">No comments yet.</div>
                  ) : (
                    expandedComments.get(p.id).map(c => {
                      const name = c.display_name || c.username || c.author || 'User'
                      const mcUser = c.username || name
                      const avatar = avatarUrl(mcUser, 28)
                      const time = c.ts ? new Date(c.ts).toLocaleString('en-US', { timeZone: 'America/New_York' }) : ''
                      return (
                        <div key={c.id} className="comment">
                          <span className="avatar-sq" aria-hidden><img className="avatar-img" src={avatar} alt="avatar" /></span>
                          <div className="bubble them"><p className="text"><strong>{name}:</strong> {c.text}</p>{time && <div className="time" style={{opacity:.8, fontSize:'0.9em'}}>{time}</div>}</div>
                        </div>
                      )
                    })
                  )}
                  {group.membership?.isMember && (
                    <CommentForm onSubmit={(text)=>addComment(p.id, text)} />
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

function CommentForm({ onSubmit }) {
  const [text, setText] = useState('')
  return (
    <form onSubmit={(e)=>{e.preventDefault(); if (!text.trim()) return; onSubmit(text.trim()); setText('')}} className="comment-form">
      <BBEditor value={text} onChange={setText} placeholder="Write a comment…" rows={2} className="text-area" />
      <button className="btn-link" type="submit" disabled={!text.trim()}>Send</button>
    </form>
  )
}

function GroupSettings({ group, onClose, onUpdated }) {
  const [privacy, setPrivacy] = useState(group.privacy)
  const [joinPolicy, setJoinPolicy] = useState(group.joinPolicy)
  const [imageUrl, setImageUrl] = useState(group.imageUrl || '')
  const [tab, setTab] = useState('joined') // joined | pending | banned
  const [joined, setJoined] = useState([])
  const [pending, setPending] = useState([])
  const [banned, setBanned] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)

  const pushToast = (text, tone='ok') => {
    setToast({ text, tone })
    setTimeout(() => setToast(null), 2500)
  }

  const loadTab = React.useCallback(async (which) => {
    try {
  if (which === 'joined') setJoined(await apiGroupMembers(group.id, { status: 'joined' }))
  else if (which === 'pending') setPending(await apiGroupMembers(group.id, { status: 'pending' }))
  else if (which === 'banned') setBanned(await apiGroupMembers(group.id, { status: 'banned' }))
    } catch {
      setError('Failed to load members')
    }
  }, [group.id])

  useEffect(() => { setError(''); loadTab('joined'); }, [group.id, loadTab])

  useEffect(() => { setError(''); loadTab(tab) }, [tab, loadTab])

  const save = async () => {
    try {
      setBusy(true)
      // For private groups, join policy is implicitly approval-only; omit it
  const payload = privacy === 'private' ? { privacy, imageUrl } : { privacy, joinPolicy, imageUrl }
  await apiUpdateGroupSettings(group.id, payload)
  await onUpdated?.()
      pushToast('Saved')
    } catch {
      setError('Failed to save settings')
    } finally { setBusy(false) }
  }

  const approve = async (userId) => {
    try {
  await apiApproveMember(group.id, userId)
      setPending(prev => prev.filter(p => p.user_id !== userId))
      pushToast('Approved')
    } catch { /* ignore */ }
  }
  const deny = async (userId) => {
    try {
  await apiDenyMember(group.id, userId)
      setPending(prev => prev.filter(p => p.user_id !== userId))
      pushToast('Denied')
    } catch { /* ignore */ }
  }

  const ban = async (userId) => {
    if (!window.confirm('Ban this member from the group?')) return
    try {
  await apiBanMember(group.id, userId)
      setJoined(prev => prev.filter(p => p.user_id !== userId))
      if (tab === 'banned') await loadTab('banned')
      pushToast('Banned')
    } catch { /* ignore */ }
  }
  const unban = async (userId) => {
    try {
  await apiUnbanMember(group.id, userId)
      setBanned(prev => prev.filter(p => p.user_id !== userId))
      pushToast('Unbanned')
    } catch { /* ignore */ }
  }

  const promote = async (userId) => {
    try {
  await apiPromoteModerator(group.id, userId)
      setJoined(prev => prev.map(m => m.user_id === userId ? { ...m, role: 'admin' } : m))
      pushToast('Promoted to moderator')
    } catch { /* ignore */ }
  }
  const demote = async (userId) => {
    if (!window.confirm('Remove moderator role from this user?')) return
    try {
  await apiDemoteModerator(group.id, userId)
      setJoined(prev => prev.map(m => m.user_id === userId ? { ...m, role: 'member' } : m))
      pushToast('Demoted to member')
    } catch { /* ignore */ }
  }

  const destroyGroup = async () => {
    const ok = window.confirm('Are you sure you want to permanently delete this group? This cannot be undone.')
    if (!ok) return
    try {
  await apiDeleteGroup(group.id)
      window.location.href = '/social/groups'
    } catch {
      setError('Failed to delete group')
    }
  }

  const TabButton = ({ id, children }) => (
    <button className={`tab${tab===id?' active':''}`} onClick={()=>setTab(id)} type="button">{children}</button>
  )

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-hd">
          <strong>Group Settings</strong>
          <button className="btn-ghost" onClick={onClose}>Close</button>
        </div>
        <div className="modal-bd">
          {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
          {error && <div className="form-error" style={{marginBottom:8}}>{error}</div>}
          <div className="form-grid">
            <label>Group Image (URL)</label>
            <input className="text-input" placeholder="https://…" value={imageUrl} onChange={(e)=>setImageUrl(e.target.value)} />
            <label>Privacy</label>
            <select className="text-input" value={privacy} onChange={(e)=>{
              const v = e.target.value
              setPrivacy(v)
              if (v === 'private') setJoinPolicy('approval')
            }}>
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
          <div className="divider" />
          <div className="tabs">
            <TabButton id="joined">Joined</TabButton>
            <TabButton id="pending">Pending</TabButton>
            <TabButton id="banned">Banned</TabButton>
          </div>
          {tab === 'joined' && (
            joined.length === 0 ? <div className="empty-state">No members yet.</div> : (
              <ul className="list">
                {joined.map(m => (
                  <li key={m.user_id} className="row" style={{justifyContent:'space-between'}}>
                    <span>{m.display_name || m.username} <span className="meta">({m.role})</span></span>
                    <span>
                      {m.role === 'member' && <button className="btn-ghost" onClick={()=>promote(m.user_id)}>Make mod</button>}
                      {m.role === 'admin' && <button className="btn-ghost" onClick={()=>demote(m.user_id)}>Remove mod</button>}
                      {m.role !== 'owner' && <button className="btn-ghost" onClick={()=>ban(m.user_id)}>Ban</button>}
                    </span>
                  </li>
                ))}
              </ul>
            )
          )}
          {tab === 'pending' && (
            pending.length === 0 ? <div className="empty-state">No pending requests.</div> : (
              <ul className="list">
                {pending.map(p => (
                  <li key={p.user_id} className="row" style={{justifyContent:'space-between'}}>
                    <span>{p.display_name || p.username}</span>
                    <span>
                      <button className="btn-ghost" onClick={()=>approve(p.user_id)}>Approve</button>
                      <button className="btn-ghost" onClick={()=>deny(p.user_id)}>Deny</button>
                    </span>
                  </li>
                ))}
              </ul>
            )
          )}
          {tab === 'banned' && (
            banned.length === 0 ? <div className="empty-state">No banned users.</div> : (
              <ul className="list">
                {banned.map(b => (
                  <li key={b.user_id} className="row" style={{justifyContent:'space-between'}}>
                    <span>{b.display_name || b.username}</span>
                    <span>
                      <button className="btn-ghost" onClick={()=>unban(b.user_id)}>Unban</button>
                    </span>
                  </li>
                ))}
              </ul>
            )
          )}
          <div className="divider" />
          <h3>Danger Zone</h3>
          <button className="btn btn-danger" onClick={destroyGroup} disabled={busy}>Delete Group</button>
        </div>
        <div className="modal-ft">
          <button className="join-btn" onClick={save} disabled={busy}>Save</button>
        </div>
      </div>
    </div>
  )
}
