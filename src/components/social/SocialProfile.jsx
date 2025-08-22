import React, { useEffect, useMemo, useState } from 'react'
import BBEditor from '../BBEditor'
import PostRenderer from '../PostRenderer'

import { apiGetProfile, apiUpdateProfile, apiMyPosts, apiCreateMyPost, apiPostComments, apiCreateComment, apiToggleLike, apiGetUserPublic, apiUserPosts, apiUpdatePost, apiDeletePost, apiFriendStatus, apiFriendSend, apiFriendCancel, apiFriendRespond, apiFriendRemove, apiMyFriendsPosts, apiUpdateEmail, apiChangePassword } from '../../api'
import { useParams, useNavigate } from 'react-router-dom'
import { apiMsgStartDm } from '../../api'

function ProfileCommentForm({ onSubmit }) {
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  return (
    <form className="comment-form" onSubmit={async(e)=>{ e.preventDefault(); if (!text.trim()) return; try { setSubmitting(true); await onSubmit(text.trim()); setText('') } finally { setSubmitting(false) } }}>
      <BBEditor rows={2} value={text} onChange={setText} placeholder="Write a comment" />
      <div style={{display:'flex', justifyContent:'flex-end', marginTop:6}}>
        <button type="submit" className="join-btn" disabled={submitting || !text.trim()}>{submitting ? 'Posting…' : 'Post comment'}</button>
      </div>
    </form>
  )
}

export default function SocialProfile() {

  const { username: routeUser } = useParams()
  const navigate = useNavigate()
  const defaults = useMemo(() => ({
    display_name: '',
    username: '',
    about: '',
    created_at: '',
  }), [])

  const [profile, setProfile] = useState(defaults)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ display_name: '', about: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feed, setFeed] = useState([])
  const [friendsFeed, setFriendsFeed] = useState([])
  const [postText, setPostText] = useState('')
  const [posting, setPosting] = useState(false)
  const [pageSize, setPageSize] = useState(10)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [friend, setFriend] = useState({ status: 'none' })
  const [editId, setEditId] = useState(null)
  const [editText, setEditText] = useState('')
  const [menuOpenId, setMenuOpenId] = useState(null)
  const [email, setEmail] = useState('')
  const [pwdCur, setPwdCur] = useState('')
  const [pwdNew, setPwdNew] = useState('')
  const [pwdConfirm, setPwdConfirm] = useState('')
  const [epSaving, setEpSaving] = useState(false)
  const [pwdSaving, setPwdSaving] = useState(false)
  const [epMsg, setEpMsg] = useState('')
  const [pwdMsg, setPwdMsg] = useState('')

  function timeAgo(iso) {
    try {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
      if (s < 60) return `${s}s ago`
      const m = Math.floor(s/60); if (m < 60) return `${m}m ago`
      const h = Math.floor(m/60); if (h < 24) return `${h}h ago`
      const d = Math.floor(h/24); if (d < 7) return `${d}d ago`
      const w = Math.floor(d/7); if (w < 4) return `${w}w ago`
      const mo = Math.floor(d/30); if (mo < 12) return `${mo}mo ago`
      const y = Math.floor(d/365); return `${y}y ago`
    } catch { return '' }
  }

  useEffect(() => {
    (async () => {
      try {
        setFeed([]); setOffset(0); setHasMore(true); setLoadErr('')
    if (routeUser) {
          try {
            const p = await apiGetUserPublic(routeUser)
            setProfile(p)
            setForm({ display_name: p.display_name || '', about: p.about || '' })
            const posts = await apiUserPosts(p.username, { limit: pageSize, offset: 0 })
            setFeed(posts); setHasMore(posts.length === pageSize); setOffset(posts.length)
      try { const fs = await apiFriendStatus(p.username); setFriend(fs) } catch { setFriend({ status: 'none' }) }
          } catch (e) {
            const code = e?.code || ''
            if (code === 'ambiguous_display_name') setLoadErr('Multiple users share that display name. Please use the exact username.')
            else setLoadErr('User not found.')
          }
        } else {
          const p = await apiGetProfile()
          setProfile(p)
          setForm({ display_name: p.display_name || '', about: p.about || '' })
          setEmail(p.email || '')
          const posts = await apiMyPosts({ limit: pageSize, offset: 0 })
          setFeed(posts); setHasMore(posts.length === pageSize); setOffset(posts.length)
          // Fetch a small batch of friends' posts for the personal feed
          try { const ff = await apiMyFriendsPosts({ limit: 10, offset: 0 }); setFriendsFeed(ff) } catch { setFriendsFeed([]) }
        }
      } catch {
        // keep defaults
      } finally {
        setLoading(false)
      }
    })()
  }, [routeUser, pageSize])

  const avatarUrl = (name, size = 120) => `https://mc-heads.net/avatar/${encodeURIComponent(name)}/${size}`

  const onSave = async (e) => {
    e?.preventDefault?.()
    try {
      setSaving(true)
      const updated = await apiUpdateProfile({ display_name: form.display_name, about: form.about })
      setProfile(updated)
      setEditing(false)
    } catch {
      // TODO: surface error toast
    } finally {
      setSaving(false)
    }
  }

  async function onUpdateEmail(e) {
    e?.preventDefault?.()
    setEpMsg('')
    try {
      setEpSaving(true)
      const updated = await apiUpdateEmail(String(email || '').trim())
      setProfile(updated)
      setEpMsg('Email updated')
  } catch {
      setEpMsg('Failed to update email')
    } finally { setEpSaving(false) }
  }

  async function onChangePassword(e) {
    e?.preventDefault?.()
    setPwdMsg('')
    if (!pwdCur || !pwdNew) { setPwdMsg('Enter current and new password'); return }
    if (pwdNew !== pwdConfirm) { setPwdMsg('Passwords do not match'); return }
    try {
      setPwdSaving(true)
      await apiChangePassword(pwdCur, pwdNew)
      setPwdMsg('Password changed')
      setPwdCur(''); setPwdNew(''); setPwdConfirm('')
  } catch {
      setPwdMsg('Failed to change password')
    } finally { setPwdSaving(false) }
  }

  // No reset to defaults in production UI

  return (
    <div className="social-card">
      <div className="card-header">
        <h2>User Profile</h2>
        {!routeUser && (
          <button type="button" className="gold-btn" onClick={() => setEditing(e => !e)}>
            {editing ? 'Close' : 'Edit Profile'}
          </button>
        )}
      </div>

      {loading ? (
        <div>Loading profile…</div>
      ) : !editing && ((routeUser && loadErr) ? (
        <div className="social-card" style={{padding:12}}>
          <div className="rail-title">Profile</div>
          <p>{loadErr}</p>
        </div>
      ) : !profile?.username ? (
        <div className="social-card" style={{padding:12}}>
          <div className="rail-title">Profile</div>
      <p>{routeUser ? 'User not found.' : 'You need to be logged in to view your profile.'}</p>
        </div>
      ) : (
        <>
          <div className="profile-grid">
            <span className="avatar-sq xl" aria-hidden>
              <img className="avatar-img" src={avatarUrl(profile.username || profile.display_name || 'player', 160)} alt={`${profile.display_name || profile.username} avatar`} />
            </span>
            <div className="profile-meta">
              <div className="row"><label>Display Name</label><span>{profile.display_name || profile.username}</span></div>
              <div className="row"><label>Minecraft</label><span>{profile.username}</span></div>
              <div className="row"><label>About</label><span>{profile.about || '—'}</span></div>
              {routeUser && friend.status !== 'self' && (
                <div className="row"><label>Friend</label>
                  <span>
                    {friend.status === 'none' && <button className="gold-btn" onClick={async()=>{ try { await apiFriendSend(friend.userId || profile.id); const s = await apiFriendStatus(profile.username); setFriend(s) } catch { /* noop */ } }}>Add friend</button>}
                    {friend.status === 'outgoing' && <button className="mute-btn" onClick={async()=>{ try { await apiFriendCancel(friend.requestId); const s = await apiFriendStatus(profile.username); setFriend(s) } catch (e) { console.error('cancel friend request failed', e) } }}>Cancel request</button>}
                    {friend.status === 'incoming' && (
                      <>
                        <button className="join-btn" onClick={async()=>{ try { await apiFriendRespond(friend.requestId, 'accept'); const s = await apiFriendStatus(profile.username); setFriend(s) } catch (e) { console.error('accept friend failed', e) } }}>Accept</button>
                        <button className="mute-btn" onClick={async()=>{ try { await apiFriendRespond(friend.requestId, 'decline'); const s = await apiFriendStatus(profile.username); setFriend(s) } catch (e) { console.error('decline friend failed', e) } }}>Decline</button>
                      </>
                    )}
                    {friend.status === 'friends' && <button className="mute-btn" onClick={async()=>{ try { await apiFriendRemove(friend.userId || profile.id); const s = await apiFriendStatus(profile.username); setFriend(s) } catch (e) { console.error('remove friend failed', e) } }}>Remove friend</button>}
                  </span>
                </div>
              )}
              {routeUser && (
                <div className="row"><label>Direct Messages</label>
                  <span>
                    <button className="btn-ghost" onClick={async()=>{ try { await apiMsgStartDm({ username: profile.username }); navigate('/social/messages') } catch (e) { console.error('start dm failed', e) } }}>Message</button>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="group-feed">
            <div style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
              <h3 className="rail-title" style={{margin:0}}>{routeUser ? `${profile.display_name || profile.username}'s posts` : 'Your feed'}</h3>
              <div style={{display:'flex', alignItems:'center', gap:8}}>
                <label htmlFor="psel" style={{opacity:.85}}>Page size</label>
                <select id="psel" className="text-input" style={{width:90, height:32, padding:'4px 8px'}} value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                </select>
              </div>
            </div>
            {!routeUser && (
            <div className="post-composer">
              <BBEditor rows={3} value={postText} onChange={setPostText} placeholder="What's on your mind?" />
              <div style={{display:'flex', gap:8, justifyContent:'flex-end'}}>
                <button className="gold-btn" disabled={posting || !postText.trim()} onClick={async()=>{
                  try { setPosting(true); const p = await apiCreateMyPost({ content: postText.trim() }); setFeed(f=>[{...p, likes:0, comments:0}, ...f]); setPostText('') } finally { setPosting(false) }
                }}>{posting ? 'Posting…' : 'Post'}</button>
              </div>
            </div>
            )}
            {!routeUser && friendsFeed.length > 0 && (
              <div className="post-list" style={{marginTop:16}}>
                <div className="rail-title" style={{marginBottom:8}}>Friends’ posts</div>
                {friendsFeed.map(post => (
                  <article className="post" key={`f_${post.id}`}>
                    <div className="post-meta" style={{display:'flex', justifyContent:'space-between', alignItems:'start'}}>
                      <span className="avatar-sq" aria-hidden>
                        <img className="avatar-img" src={avatarUrl(post.username || 'player', 48)} alt="avatar" />
                      </span>
                      <strong>{post.author}</strong>
                      <span>• {timeAgo(post.ts)}</span>
                    </div>
                    <PostRenderer content={post.content} />
                    <div className="post-actions">
                      <button className="btn-ghost" onClick={async()=>{ const r = await apiToggleLike(post.id); setFriendsFeed(f=>f.map(x=>x.id===post.id?{...x, likes:r.count}:x)) }}>👍 <span className="count">{post.likes||0}</span></button>
                      <button className="btn-link" onClick={async()=>{
                        if (!post._comments) {
                          const c = await apiPostComments(post.id)
                          setFriendsFeed(f=>f.map(x=>x.id===post.id?{...x, _comments:c}:x))
                        }
                        setFriendsFeed(f=>f.map(x=>x.id===post.id?{...x, _show:true}:x))
                      }}>Comments ({post.comments||0})</button>
                    </div>
                    {post._show && (
                      <div className="comments">
                        {(post._comments||[]).map(c=> {
                          const name = c.display_name || c.username || c.author || 'User'
                          const mcUser = c.username || name
                          return (
                            <div className="comment" key={c.id}>
                              <span className="avatar-sq" aria-hidden>
                                <img className="avatar-img" src={avatarUrl(mcUser, 28)} alt="avatar" />
                              </span>
                              <div className="comment-body">
                                <div className="comment-meta"><span className="author">{name}</span> <span className="time">• {new Date(c.ts).toLocaleString('en-US', { timeZone: 'America/New_York' })}</span></div>
                                <div className="comment-text">{c.text}</div>
                              </div>
                            </div>
                          )
                        })}
                        <ProfileCommentForm onSubmit={async(text)=>{
                          const nc = await apiCreateComment(post.id, { text })
                          setFriendsFeed(f=>f.map(x=>x.id===post.id?{...x, _comments:[...(x._comments||[]), nc]}:x))
                        }} />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
            <div className="post-list">
              {feed.length === 0 ? (
                <div className="empty-state">No posts yet.</div>
              ) : feed.map(post => (
        <article className="post" key={post.id}>
                  <div className="post-meta" style={{display:'flex', justifyContent:'space-between', alignItems:'start'}}>
                    <span className="avatar-sq" aria-hidden>
                      <img className="avatar-img" src={avatarUrl(profile.username || 'player', 48)} alt="avatar" />
                    </span>
          <strong>{profile.display_name || profile.username}</strong>
          <span>• {timeAgo(post.ts)}</span>
          {!routeUser && (
            <div style={{position:'relative', marginLeft:'auto'}}>
              <button className="btn-link" aria-haspopup="menu" aria-expanded={menuOpenId===post.id} onClick={()=>setMenuOpenId(menuOpenId===post.id?null:post.id)}>⋯</button>
              {menuOpenId===post.id && (
                <div className="menu" role="menu" style={{position:'absolute', right:0, top:'100%', background:'rgba(25,20,10,0.95)', border:'1px solid rgba(215,182,108,0.3)', borderRadius:8, padding:6, zIndex:50}}>
                  <button className="btn-link" role="menuitem" onClick={()=>{ setEditId(post.id); setEditText(post.content); setMenuOpenId(null) }}>Edit</button>
                  <button className="btn-link" role="menuitem" onClick={async()=>{ if (!window.confirm('Delete this post?')) return; try { await apiDeletePost(post.id); setFeed(f=>f.filter(x=>x.id!==post.id)) } catch (e) { console.error('delete failed', e) } finally { setMenuOpenId(null) } }}>Delete</button>
                </div>
              )}
            </div>
          )}
                  </div>
                  {editId === post.id ? (
                    <form className="post-composer" onSubmit={async(e)=>{ e.preventDefault(); try { const r = await apiUpdatePost(post.id, { content: editText.trim() }); setFeed(f=>f.map(x=>x.id===post.id?{...x, content:r.content}:x)); setEditId(null); setEditText('') } catch (e) { console.error('update failed', e) } }}>
                      <BBEditor rows={3} value={editText} onChange={setEditText} />
                      <div className="row">
                        <button type="submit" className="join-btn" disabled={!editText.trim()}>Save</button>
                        <button type="button" className="mute-btn" onClick={()=>{ setEditId(null); setEditText('') }}>Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <PostRenderer content={post.content} />
                  )}
                  <div className="post-actions">
                    <button className="btn-ghost" onClick={async()=>{ const r = await apiToggleLike(post.id); setFeed(f=>f.map(x=>x.id===post.id?{...x, likes:r.count}:x)) }}>👍 <span className="count">{post.likes||0}</span></button>
                    <button className="btn-link" onClick={async()=>{
                      // lazy-load comments below this post as a simple demo
                      if (!post._comments) {
                        const c = await apiPostComments(post.id)
                        setFeed(f=>f.map(x=>x.id===post.id?{...x, _comments:c}:x))
                      }
                      setFeed(f=>f.map(x=>x.id===post.id?{...x, _show:true}:x))
                    }}>Comments ({post.comments||0})</button>
                  </div>
                  {post._show && (
                    <div className="comments">
                      {(post._comments||[]).map(c=> {
                        const name = c.display_name || c.username || c.author || 'User'
                        const mcUser = c.username || name
                        return (
                          <div className="comment" key={c.id}>
                            <span className="avatar-sq" aria-hidden>
                              <img className="avatar-img" src={avatarUrl(mcUser, 28)} alt="avatar" />
                            </span>
                            <div className="comment-body">
                              <div className="comment-meta"><span className="author">{name}</span> <span className="time">• {new Date(c.ts).toLocaleString('en-US', { timeZone: 'America/New_York' })}</span></div>
                              <div className="comment-text">{c.text}</div>
                            </div>
                          </div>
                        )
                      })}
                      <ProfileCommentForm onSubmit={async(text)=>{
                        const nc = await apiCreateComment(post.id, { text })
                        setFeed(f=>f.map(x=>x.id===post.id?{...x, _comments:[...(x._comments||[]), nc]}:x))
                      }} />
                    </div>
                  )}
                </article>
              ))}
            </div>
            {hasMore && (
              <div style={{display:'flex', justifyContent:'center', marginTop:10}}>
                <button className="btn-ghost" onClick={async()=>{
                  const next = routeUser
                    ? await apiUserPosts(routeUser, { limit: pageSize, offset })
                    : await apiMyPosts({ limit: pageSize, offset })
                  setFeed(f=>[...f, ...next])
                  setOffset(o=>o + next.length)
                  setHasMore(next.length === pageSize)
                }}>Load more</button>
              </div>
            )}
          </div>
        </>
  ))}

  {!loading && editing && (
        <form className="edit-profile" onSubmit={onSave}>
          <div className="profile-edit-header">
            <span className="avatar-sq xl" aria-hidden>
              <img className="avatar-img" src={avatarUrl(profile.username || form.display_name || 'player', 120)} alt="avatar preview" />
            </span>
            <div className="preview">
              <div>
                <div className="rail-title">Edit profile</div>
                <div>Signed in as <strong>{profile.display_name || profile.username}</strong></div>
              </div>
            </div>
          </div>
          <div className="form-grid">
            <label htmlFor="displayName">Display name</label>
            <input id="displayName" className="text-input" value={form.display_name}
              onChange={e=>setForm({ ...form, display_name: e.target.value })} />

            <label className="with-tip">Minecraft username
              <span className="info-tip" role="note" aria-label="This is set at registration and used for your avatar.">i
                <span className="tip">This is set at registration and used for your avatar.</span>
              </span>
            </label>
            <input className="text-input" value={profile.username} disabled />

            <label htmlFor="about">About</label>
            <textarea id="about" rows={3} className="text-area" value={form.about}
              onChange={e=>setForm({ ...form, about: e.target.value })} />

            <label htmlFor="email">Email</label>
            <div className="email-row" style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) auto', gap:8, alignItems:'center' }}>
              <input id="email" className="text-input" value={email} onChange={e=>setEmail(e.target.value)} />
              <button type="button" className="gold-btn" onClick={onUpdateEmail} disabled={epSaving}>{epSaving ? 'Updating…' : 'Update'}</button>
            </div>
            {epMsg && <div className="form-help" style={{gridColumn:'1 / -1'}}>{epMsg}</div>}

            <label>Change password</label>
            <div className="pwd-grid" style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr)', gap:8 }}>
              <input type="password" className="text-input" placeholder="Current password" value={pwdCur} onChange={e=>setPwdCur(e.target.value)} />
              <input type="password" className="text-input" placeholder="New password" value={pwdNew} onChange={e=>setPwdNew(e.target.value)} />
              <input type="password" className="text-input" placeholder="Confirm new password" value={pwdConfirm} onChange={e=>setPwdConfirm(e.target.value)} />
              <div style={{ display:'flex', justifyContent:'flex-end' }}>
                <button type="button" className="gold-btn" onClick={onChangePassword} disabled={pwdSaving}>{pwdSaving ? 'Saving…' : 'Change password'}</button>
              </div>
              {pwdMsg && <div className="form-help">{pwdMsg}</div>}
            </div>
          </div>

          <div className="profile-actions">
            <button type="submit" className="gold-btn" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
            <button type="button" className="mute-btn" onClick={()=>setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  )
}
