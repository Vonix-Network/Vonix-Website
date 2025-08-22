import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFriendSearch, apiFriendSend, apiFriendCancel, apiFriendRespond, apiFriendRequestsList, apiFriendsList } from '../../api'
import './social.css'

export default function SocialFriends() {
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState([])
  const [friends, setFriends] = useState([])
  const [pending, setPending] = useState({ incoming: [], outgoing: [] })
  const [, setError] = useState('')

  const refresh = async () => {
    try {
      const [fr, pr] = await Promise.all([apiFriendsList(), apiFriendRequestsList()])
      setFriends(fr)
      setPending(pr)
    } catch {
      setError('Failed to load friends')
    }
  }

  useEffect(() => { refresh() }, [])

  const onSearch = async (e) => {
    e?.preventDefault?.()
    if (!q.trim()) { setResults([]); return }
    try { setSearching(true); setResults(await apiFriendSearch(q.trim())) } catch { setResults([]) } finally { setSearching(false) }
  }

  const send = async (userId) => { try { await apiFriendSend(userId); await refresh(); alert('Request sent') } catch { alert('Failed to send') } }
  const cancel = async (reqId) => { try { await apiFriendCancel(reqId); await refresh() } catch (e) { console.error('cancel failed', e) } }
  const respond = async (reqId, action) => { try { await apiFriendRespond(reqId, action); await refresh() } catch (e) { console.error('respond failed', e) } }

  // no-op map kept for potential future lookup use; suppress lint by avoiding assignment

  const avatarUrl = (mcName, size=32) => `https://mc-heads.net/avatar/${encodeURIComponent(mcName || 'player')}/${size}`

  return (
    <div className="social-card">
      <div className="card-header">
        <h2>Friends</h2>
      </div>

      <section className="friends-search">
        <form onSubmit={onSearch} className="search-row">
          <input className="text-input" placeholder="Search by username or display name" value={q} onChange={e=>setQ(e.target.value)} />
          <button className="gold-btn" type="submit" disabled={searching}>Search</button>
        </form>
        {searching ? <div className="empty-state">Searching…</div> : null}
        {(results||[]).length>0 && (
          <div className="friend-list">
            {results.map(u => (
              <div key={u.id} className="friend-card">
                <span className="avatar-sq" aria-hidden><img className="avatar-img" src={avatarUrl(u.username, 32)} alt="avatar" /></span>
                <div style={{minWidth:0}}>
                  <div className="name" title={u.display_name || u.username}>
                    {u.display_name || u.username}
                    <span className="handle">@{u.username}</span>
                  </div>
                  <div className="about" title={u.about || ''}>{u.about || ''}</div>
                </div>
                <div className="actions">
                  <Link to={`/social/profile/${encodeURIComponent(u.username)}`} className="btn-ghost">View</Link>
                  <button className="join-btn" type="button" onClick={()=>send(u.id)}>Add friend</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="divider" />

      <section className="friends-pending">
        <h3 className="rail-title">Requests</h3>
        {pending.incoming.length===0 && pending.outgoing.length===0 ? (
          <div className="empty-state">No pending requests.</div>
        ) : (
          <div className="split">
            <div>
              <h4>Incoming</h4>
              {pending.incoming.length===0 ? <div className="empty">None</div> : (
                <div className="friend-list">
                  {pending.incoming.map(r => (
                    <div key={r.id} className="friend-card simple">
                      <div className="name"><strong>{r.from_display || r.from_username}</strong> wants to be friends</div>
                      <div className="actions">
                        <button className="join-btn" onClick={()=>respond(r.id,'accept')}>Accept</button>
                        <button className="mute-btn" onClick={()=>respond(r.id,'decline')}>Decline</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h4>Outgoing</h4>
              {pending.outgoing.length===0 ? <div className="empty">None</div> : (
                <div className="friend-list">
                  {pending.outgoing.map(r => (
                    <div key={r.id} className="friend-card simple">
                      <div className="name">Request to <strong>{r.to_display || r.to_username}</strong></div>
                      <div className="actions">
                        <button className="mute-btn" onClick={()=>cancel(r.id)}>Cancel</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="divider" />

      <section className="friends-list">
        <h3 className="rail-title">Your friends</h3>
        {friends.length===0 ? <div className="empty-state">You have no friends yet.</div> : (
          <div className="friend-list">
            {friends.map(f => (
              <div key={f.id} className="friend-card">
                <span className="avatar-sq" aria-hidden><img className="avatar-img" src={avatarUrl(f.username, 32)} alt="avatar" /></span>
                <div style={{minWidth:0}}>
                  <div className="name">
                    {f.display_name || f.username}
                    <span className="handle">@{f.username}</span>
                  </div>
                  <div className="about">{f.about || ''}</div>
                </div>
                <div className="actions">
                  <Link to={`/social/profile/${encodeURIComponent(f.username)}`} className="btn-ghost">View profile</Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
