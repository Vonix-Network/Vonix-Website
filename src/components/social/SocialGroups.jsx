import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiListGroups, apiMyMemberships, apiGroupJoin, apiGroupLeave } from '../../api'

export default function SocialGroups() {
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState('trending') // trending | name
  const [joined, setJoined] = useState(() => new Set())
  const [pending, setPending] = useState(() => new Set())
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showMine, setShowMine] = useState(false)

  useEffect(() => {
    let gone = false
    setLoading(true)
    setError('')
    apiListGroups({ q: query, sort: sortBy }).then(data => {
      if (gone) return
      setGroups(Array.isArray(data) ? data : [])
    }).catch(err => {
      if (gone) return
      setError(err?.message || 'Failed to load groups')
    }).finally(() => {
      if (gone) return
      setLoading(false)
    })
    return () => { gone = true }
  }, [query, sortBy])

  // load my memberships for quick join state
  useEffect(() => {
    let gone = false
    apiMyMemberships().then(rows => {
      if (gone) return
      const joinedIds = new Set(rows.filter(r => r.status === 'joined').map(r => r.group_id))
      const pendingIds = new Set(rows.filter(r => r.status === 'pending').map(r => r.group_id))
      setJoined(joinedIds)
      setPending(pendingIds)
    }).catch(() => { /* ignore */ })
    return () => { gone = true }
  }, [])

  const filtered = useMemo(() => {
    if (!showMine) return groups
    return groups.filter(g => joined.has(g.id))
  }, [groups, showMine, joined])

  const onJoinToggle = async (g) => {
    try {
      if (joined.has(g.id)) {
  await apiGroupLeave(g.id || g.slug)
        setJoined(prev => { const n = new Set(prev); n.delete(g.id); return n })
        setPending(prev => { const n = new Set(prev); n.delete(g.id); return n })
      } else {
  const r = await apiGroupJoin(g.id || g.slug)
        if (r.status === 'joined') setJoined(prev => { const n = new Set(prev); n.add(g.id); return n })
        else if (r.status === 'pending') setPending(prev => { const n = new Set(prev); n.add(g.id); return n })
      }
    } catch (e) {
      console.error('join toggle failed', e)
    }
  }

  return (
    <div className="social-card">
      <div className="card-header">
        <h2>Groups & Spaces</h2>
        <div className="groups-toolbar" aria-label="Groups tools">
          <Link to="/social/groups/create" className="gold-btn create-btn">Create Group</Link>
          <input
            type="text"
            className="text-input search-input"
            placeholder="Search groups…"
            value={query}
            onChange={(e)=>setQuery(e.target.value)}
          />
          <select
            className="text-input sort-select"
            value={sortBy}
            aria-label="Sort groups"
            onChange={(e)=>setSortBy(e.target.value)}
          >
            <option value="trending">Trending</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>

      <div className="groups-meta-line">
        {loading ? (
          <span>Loading…</span>
        ) : error ? (
          <span className="error">{error}</span>
        ) : (
          <><span className="count">{filtered.length}</span> results</>
        )}
          <label style={{marginLeft: 'auto', display:'flex', alignItems:'center', gap:6}}>
            <input type="checkbox" checked={showMine} onChange={(e)=>setShowMine(e.target.checked)} />
            <span>My Groups</span>
          </label>
      </div>

      <div className="groups-grid">
  {!loading && !error && filtered.length === 0 && (
          <div className="empty-state">No groups match your search.</div>
        )}
        {filtered.map(g => {
          const isJoined = joined.has(g.id)
          const isPending = pending.has(g.id)
          return (
            <article key={g.id} className="group" aria-label={`${g.name} group card`}>
              <div className="row">
                {g.image_url || g.imageUrl ? (
                  <img className="avatar-sq lg" src={(g.image_url || g.imageUrl)} alt="Group" />
                ) : (
                  <div className="avatar-sq lg" aria-hidden>{g.emoji}</div>
                )}
                <div className="titlecol">
                  <h3 className="name"><Link to={`/social/groups/${g.id}`}>{g.name}</Link></h3>
                  <div className="subline">
                    <span className="pill tag" aria-label="group tag">{g.tag}</span>
                    <span className="pill members" aria-label="member count">{g.members} members</span>
                  </div>
                </div>
                <div className="actions">
                  <button
                    className={`join-btn${isJoined ? ' joined' : ''}`}
                    type="button"
                    aria-pressed={isJoined}
                    onClick={() => onJoinToggle(g)}
                    disabled={isPending}
                  >
                    {isJoined ? 'Joined' : isPending ? 'Pending' : (g.joinPolicy === 'open' ? 'Join' : 'Request')}
                  </button>
                </div>
              </div>
              <p className="blurb">{g.blurb}</p>
            </article>
          )
        })}
      </div>
    </div>
  )
}
