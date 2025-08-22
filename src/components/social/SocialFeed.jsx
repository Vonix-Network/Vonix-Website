import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFeed, apiPostComments, apiCreateComment, apiToggleLike, apiMyFriendsPosts } from '../../api'
import PostRenderer from '../PostRenderer'
import BBEditor from '../BBEditor'

function CommentBox({ onSubmit }) {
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

export default function SocialFeed() {
  const [filter, setFilter] = useState('all')
  const [posts, setPosts] = useState([]) // group posts from joined groups
  const [friendsPosts, setFriendsPosts] = useState([]) // personal posts by friends
  const [loading, setLoading] = useState(true)
  const [pageSize, setPageSize] = useState(20)
  const [offset, setOffset] = useState(0) // for group posts
  const [friendsOffset, setFriendsOffset] = useState(0)
  const [hasMore, setHasMore] = useState(true) // group posts hasMore
  const [friendsHasMore, setFriendsHasMore] = useState(true)

  const avatarUrl = (mcName, size=48) => `https://mc-heads.net/avatar/${encodeURIComponent(mcName || 'player')}/${size}`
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

  useEffect(() => {
    // Load both feeds in parallel on page size change
    let gone = false
    setLoading(true)
    setOffset(0); setFriendsOffset(0)
    setHasMore(true); setFriendsHasMore(true)
    Promise.all([
      apiFeed({ limit: pageSize, offset: 0 }).catch(() => []),
      apiMyFriendsPosts({ limit: pageSize, offset: 0 }).catch(() => []),
    ]).then(([groupRows, friendRows]) => {
      if (gone) return
      const g = Array.isArray(groupRows) ? groupRows : []
      const f = Array.isArray(friendRows) ? friendRows : []
      setPosts(g)
      setFriendsPosts(f)
      setOffset(g.length)
      setFriendsOffset(f.length)
      setHasMore(g.length === pageSize)
      setFriendsHasMore(f.length === pageSize)
    }).finally(() => { if (!gone) setLoading(false) })
    return () => { gone = true }
  }, [pageSize])

  const groups = useMemo(() => {
    const map = new Map()
    posts.forEach(p => { if (p.groupId && p.groupName) map.set(p.groupId, p.groupName) })
    return Array.from(map.entries()) // [id, name]
  }, [posts])

  const visible = useMemo(() => {
    if (filter === 'all') {
      // merge and sort by ts desc
      return [...posts, ...friendsPosts].sort((a,b)=>{
        const ta = new Date(a.ts).getTime(); const tb = new Date(b.ts).getTime();
        return tb - ta
      })
    }
    if (filter === 'friends') return friendsPosts
    return posts.filter(p => p.groupId === filter)
  }, [filter, posts, friendsPosts])

  return (
    <div className="social-card">
      <div className="card-header">
        <h2>Community Feed</h2>
  <div className="feed-toolbar" style={{display:'flex', gap:6, flexWrap:'wrap', alignItems:'center'}}>
          <button key="all" type="button" className={`chip-btn${filter==='all'?' active':''}`} onClick={()=>setFilter('all')}>All</button>
          <button key="friends" type="button" className={`chip-btn${filter==='friends'?' active':''}`} onClick={()=>setFilter('friends')}>Friends</button>
          {groups.map(([id, name]) => (
            <button key={id} type="button" className={`chip-btn${filter===id?' active':''}`} onClick={()=>setFilter(id)}>
              {name}
            </button>
          ))}
          <div className="page-size" style={{marginLeft:'auto', display:'flex', alignItems:'center', gap:6}}>
            <label htmlFor="psel" style={{opacity:.85}}>Page size</label>
            <select id="psel" className="text-input page-size-select" value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}>
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={30}>30</option>
            </select>
          </div>
        </div>
      </div>

      {/* Composer is not wired here; users post inside specific groups */}

      <div className="post-list feed">
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="empty-state">No posts yet.</div>
        ) : visible.map(p => (
          <article key={p.id} className="post rich post-card">
            <header className="post-header">
              <span className="avatar-sq" aria-hidden>
                <img className="avatar-img" src={avatarUrl(p.username, 48)} alt={`${p.author} avatar`} />
              </span>
              <div className="meta">
                <div className="meta-line">
                  <strong className="author">{p.author}</strong>
                  {p.groupId ? (
                    <span className="sub">in <Link to={`/social/groups/${encodeURIComponent(p.groupSlug || p.groupId)}`} className="group-name">{p.groupName || 'Group'}</Link> • <time>{timeAgo(p.ts)}</time></span>
                  ) : (
                    <span className="sub">on profile • <time>{timeAgo(p.ts)}</time></span>
                  )}
                </div>
              </div>
            </header>
            <div className="content-panel">
              <PostRenderer content={p.content} />
              {/* Media grid if there are image-like attachments */}
              {!!(p.attachments?.length) && (
                (p.attachments.some(isImageUrl)) ? (
                  <div className="post-media-grid">
                    {p.attachments.filter(isImageUrl).slice(0,4).map((src,i)=> (
                      <div key={i} className={`media cell c${i+1}`}>
                        <img src={src} alt="attachment" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="attachments">
                    {p.attachments.map((a,i)=>(<span key={i} className="chip">{a}</span>))}
                  </div>
                )
              )}
            </div>
            <div className="post-footer">
              <div className="actions-right">
                <button type="button" className="btn-ghost" onClick={async()=>{
                  try {
                    const r = await apiToggleLike(p.id)
                    if (p.groupId) setPosts(prev=>prev.map(x=>x.id===p.id?{...x, likes:r.count}:x))
                    else setFriendsPosts(prev=>prev.map(x=>x.id===p.id?{...x, likes:r.count}:x))
                } catch (e) { console.error('like failed', e) }
              }}>Like <span className="badge">{p.likes||0}</span></button>
                <button type="button" className="btn-ghost" onClick={async()=>{
                  if (!p._comments) {
                    try {
                      const c = await apiPostComments(p.id)
                      if (p.groupId) setPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:c, _show:true}:x))
                      else setFriendsPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:c, _show:true}:x))
                  } catch (e) {
                    console.error('comments failed', e)
                    if (p.groupId) setPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:[], _show:true}:x))
                    else setFriendsPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:[], _show:true}:x))
                  }
                } else {
                  if (p.groupId) setPosts(prev=>prev.map(x=>x.id===p.id?{...x, _show:!x._show}:x))
                  else setFriendsPosts(prev=>prev.map(x=>x.id===p.id?{...x, _show:!x._show}:x))
                }
              }}>Comments <span className="badge">{p.comments||0}</span></button>
              </div>
            </div>
            {p._show && (
              <div className="comments">
                {(p._comments||[]).map(c => {
                  const name = c.display_name || c.username || c.author || 'User'
                  const mcUser = c.username || name
                  return (
                    <div key={c.id} className="comment">
                      <span className="avatar-sq" aria-hidden>
                        <img className="avatar-img" src={avatarUrl(mcUser, 28)} alt="avatar" />
                      </span>
                      <div className="bubble them"><p className="text"><strong>{name}:</strong> {c.text}</p></div>
                    </div>
                  )
                })}
                <CommentBox onSubmit={async(text)=>{
                  try {
                    const nc = await apiCreateComment(p.id, { text })
                    if (p.groupId) setPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:[...(x._comments||[]), nc]}:x))
                    else setFriendsPosts(prev=>prev.map(x=>x.id===p.id?{...x, _comments:[...(x._comments||[]), nc]}:x))
                  } catch (e) { console.error('comment failed', e) }
                }} />
              </div>
            )}
          </article>
        ))}
      </div>
      {(filter==='friends' ? friendsHasMore : (filter==='all' ? (hasMore || friendsHasMore) : hasMore)) && (
        <div style={{display:'flex', justifyContent:'center', marginTop:10}}>
          <button className="btn-ghost" onClick={async()=>{
            if (filter === 'friends') {
              const nf = await apiMyFriendsPosts({ limit: pageSize, offset: friendsOffset })
              setFriendsPosts(prev=>[...prev, ...nf])
              setFriendsOffset(o=>o + nf.length)
              setFriendsHasMore(nf.length === pageSize)
            } else if (filter === 'all') {
              const [ng, nf] = await Promise.all([
                hasMore ? apiFeed({ limit: pageSize, offset }) : Promise.resolve([]),
                friendsHasMore ? apiMyFriendsPosts({ limit: pageSize, offset: friendsOffset }) : Promise.resolve([]),
              ])
              if (ng?.length) { setPosts(prev=>[...prev, ...ng]); setOffset(o=>o + ng.length); setHasMore(ng.length === pageSize) }
              if (nf?.length) { setFriendsPosts(prev=>[...prev, ...nf]); setFriendsOffset(o=>o + nf.length); setFriendsHasMore(nf.length === pageSize) }
            } else {
              const next = await apiFeed({ limit: pageSize, offset })
              setPosts(prev=>[...prev, ...next])
              setOffset(o=>o + next.length)
              setHasMore(next.length === pageSize)
            }
          }}>Load more</button>
        </div>
      )}
    </div>
  )
}
