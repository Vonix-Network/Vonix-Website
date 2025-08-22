import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'

function Field({ label, children }) {
  return (
    <label style={{display:'grid', gap:6}}>
      <span style={{fontSize:12, opacity:.8}}>{label}</span>
      {children}
    </label>
  )
}

function buildAuthHeaders() {
  const token = localStorage.getItem('vnx.token') || ''
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

function RoleSelect({ name, defaultValue = 'user' }) {
  const [open, setOpen] = useState(false)
  const [val, setVal] = useState(defaultValue)
  const ref = useRef(null)
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const opts = ['user','admin','owner']
  const label = val
  return (
    <div className="select" ref={ref}>
      <input type="hidden" name={name} value={val} />
      <button type="button" className="input select-btn" onClick={() => setOpen(o=>!o)} aria-expanded={open}>
        <span>{label}</span>
        <span className="select-caret">▾</span>
      </button>
      {open && (
        <div className="select-menu" role="listbox">
          {opts.map(o => (
            <button key={o} type="button" role="option" aria-selected={o===val}
              className={`select-option${o===val?' selected':''}`}
              onClick={() => { setVal(o); setOpen(false) }}>
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function AdminUsers() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [q, setQ] = useState('')
  const [activeTab, setActiveTab] = useState('edit') // 'edit' | 'create'

  const load = useCallback(async () => {
    try {
      setLoading(true)
      const res = await fetch('/api/users', { headers: buildAuthHeaders() })
      if (!res.ok) {
        let msg = 'Load failed'
        try { const j = await res.json(); if (j?.error) msg = j.error } catch { void 0 }
        throw new Error(msg)
      }
      setUsers(await res.json())
    } catch (e) {
      setError(String(e?.message || 'Failed to load users'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = term
      ? users.filter(u => (
          (u.username||'').toLowerCase().includes(term) ||
          (u.display_name||'').toLowerCase().includes(term) ||
          (u.email||'').toLowerCase().includes(term) ||
          (u.role||'').toLowerCase().includes(term)
        ))
      : users
    return [...list].sort((a,b)=>((a.display_name||a.username||'').localeCompare(b.display_name||b.username||'')))
  }, [users, q])

  const onCreate = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const body = Object.fromEntries(fd.entries())
    try {
      const res = await fetch('/api/users', { method:'POST', headers: { 'Content-Type':'application/json', ...buildAuthHeaders() }, body: JSON.stringify(body) })
      if (!res.ok) {
        let msg = 'Create failed'
        try { const j = await res.json(); if (j?.error) msg = j.error } catch { void 0 }
        throw new Error(msg)
      }
      await load()
      form.reset()
    } catch (er) {
      setError(String(er?.message || 'Failed to create user'))
    }
  }

  const onSave = async (e) => {
    e.preventDefault()
    if (!selected) return
    const fd = new FormData(e.currentTarget)
    const body = Object.fromEntries(fd.entries())
    try {
      const res = await fetch(`/api/users/${selected.id}`, { method:'PATCH', headers: { 'Content-Type':'application/json', ...buildAuthHeaders() }, body: JSON.stringify(body) })
      if (!res.ok) {
        let msg = 'Update failed'
        try { const j = await res.json(); if (j?.error) msg = j.error } catch { void 0 }
        throw new Error(msg)
      }
  const updated = await res.json()
  await load()
  setSelected(updated)
    } catch (er) {
      setError(String(er?.message || 'Failed to update user'))
    }
  }

  const onDelete = async (id) => {
    if (!confirm('Delete this user?')) return
    try {
      const res = await fetch(`/api/users/${id}`, { method:'DELETE', headers: buildAuthHeaders() })
      if (!res.ok) {
        let msg = 'Delete failed'
        try { const j = await res.json(); if (j?.error) msg = j.error } catch { void 0 }
        throw new Error(msg)
      }
      await load()
      if (selected?.id === id) setSelected(null)
    } catch (er) {
      setError(String(er?.message || 'Failed to delete user'))
    }
  }

  const RoleBadge = ({ role }) => (
    <span style={{
      marginLeft:6,
      fontSize:11,
      padding:'2px 6px',
      borderRadius:8,
      border:'1px solid rgba(215,182,108,.3)',
      background: role==='owner' ? 'rgba(246,190,0,.15)' : role==='admin' ? 'rgba(59,130,246,.12)' : 'rgba(215,182,108,.08)'
    }}>{role||'user'}</span>
  )

  return (
    <section className="admin" style={{marginTop:8}}>
      {error && <div className="srv-error" style={{marginTop:8}}>{error}</div>}
    {loading ? <div className="empty">Loading…</div> : (
      <div className="users-layout">
          <div style={{display:'grid', gap:12}}>
            <div className="panel">
              <div className="panel-hd" style={{display:'grid', gridTemplateColumns:'1fr auto auto', alignItems:'center', gap:10}}>
                <strong>Users</strong>
                <span style={{opacity:.8, fontSize:12}}>{filtered.length} / {users.length}</span>
                <button className="btn btn-pale" onClick={()=>{ setSelected(null); setActiveTab('create') }}>New</button>
              </div>
              <div className="panel-bd" style={{display:'grid', gap:8}}>
                <input className="input" placeholder="Search users by name, email, or role…" value={q} onChange={e=>setQ(e.target.value)} />
                <div className="users-list">
                  {filtered.map(u => (
                    <button key={u.id} onClick={()=>{setSelected(u); setActiveTab('edit')}} className="btn btn-ghost" style={{justifyContent:'space-between', borderColor:'rgba(215,182,108,.25)', background:selected?.id===u.id && activeTab==='edit'?'rgba(215,182,108,.12)':'transparent'}}>
                      <span>
                        <strong style={{fontWeight:700}}>{u.display_name || u.username}</strong>
                        <RoleBadge role={u.role} />
                        <div style={{opacity:.8, fontSize:12}}>{u.email || '—'}</div>
                      </span>
                      <span style={{opacity:.6, fontSize:12}}>#{u.id}</span>
                    </button>
                  ))}
                  {filtered.length === 0 && <div className="empty">No matches.</div>}
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-hd"><strong>{activeTab==='create' ? 'Create user' : 'Edit user'}</strong></div>
            <div className="panel-bd">
              {activeTab==='create' ? (
                <form onSubmit={onCreate} style={{display:'grid', gap:8}}>
                  <Field label="Minecraft Username"><input name="username" required className="input" placeholder="e.g. Notch" /></Field>
                  <Field label="Email"><input name="email" className="input" /></Field>
                  <Field label="Display Name"><input name="display_name" className="input" /></Field>
                  <Field label="Role"><RoleSelect name="role" defaultValue="user" /></Field>
                  <Field label="Password"><input type="password" name="password" required className="input" /></Field>
                  <button className="btn btn-primary" type="submit">Create User</button>
                </form>
              ) : (
                !selected ? <div className="empty">Select a user to edit.</div> : (
                  <form key={`${selected.id}:${selected.updated_at || ''}:${selected.username || ''}`} onSubmit={onSave} style={{display:'grid', gap:10}}>
                    <div style={{display:'grid', gridTemplateColumns:'1fr auto', gap:10, alignItems:'center'}}>
                      <h3 style={{margin:0}}>{selected.display_name || selected.username} <RoleBadge role={selected.role} /></h3>
                      <button type="button" className="btn btn-ghost btn-danger" onClick={()=>onDelete(selected.id)}>Delete</button>
                    </div>
                    <Field label="Minecraft Username"><input name="username" defaultValue={selected.username || ''} className="input" required /></Field>
                    <Field label="Email"><input name="email" defaultValue={selected.email || ''} className="input" /></Field>
                    <Field label="Display Name"><input name="display_name" defaultValue={selected.display_name || ''} className="input" /></Field>
                    <Field label="Role"><RoleSelect name="role" defaultValue={selected.role || 'user'} /></Field>
                    <Field label="New Password (leave blank to keep)"><input type="password" name="password" className="input" /></Field>
                    <button className="btn btn-primary" type="submit">Save Changes</button>
                  </form>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
