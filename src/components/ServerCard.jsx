import React, { useEffect, useState, useCallback } from 'react'
import './ServerCard.css'

export default function ServerCard({ server, onRemove, onUpdate }) {
  const { id, host, name, map_url, bedrock_port } = server
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [editMapUrl, setEditMapUrl] = useState(map_url || '')
  const [editBedrockPort, setEditBedrockPort] = useState(bedrock_port != null ? String(bedrock_port) : '')

  const fetchStatus = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(host)}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      setData(json)
    } catch (e) {
      setError(String(e.message || e))
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [host])

  useEffect(() => { fetchStatus() }, [fetchStatus])

  const online = data?.online === true
  const players = data?.players?.online ?? 0
  const max = data?.players?.max ?? 0
  const version = data?.version?.name_clean || data?.version?.name || 'Unknown'
  const icon = data?.icon

  return (
    <div className={`srv-card ${online ? 'online' : 'offline'}`}>
      <div className="srv-head">
        {icon ? <img className="srv-icon" src={icon} alt="server icon" /> : <div className="srv-icon placeholder" aria-hidden />}
        <div className="srv-meta">
          <div className="srv-name">{name || host}</div>
          <div className="srv-host">{host}</div>
        </div>
        <div className="srv-actions">
          <button className="srv-btn" onClick={fetchStatus} disabled={loading}>{loading ? 'Checking…' : 'Refresh'}</button>
          {onUpdate && (
            editing ? (
              <>
                <input className="srv-input" style={{maxWidth:260}} type="url" placeholder="Map URL" value={editMapUrl} onChange={(e)=>setEditMapUrl(e.target.value)} />
                <input className="srv-input" style={{maxWidth:140}} type="number" min="1" max="65535" placeholder="Bedrock Port" value={editBedrockPort} onChange={(e)=>setEditBedrockPort(e.target.value)} />
                <button className="srv-btn" onClick={async ()=>{ if (!onUpdate) return; await onUpdate(id, { mapUrl: editMapUrl.trim() || null, bedrockPort: editBedrockPort.trim() ? Number(editBedrockPort.trim()) : null }); setEditing(false) }}>Save</button>
                <button className="srv-btn" onClick={()=>{ setEditing(false); setEditMapUrl(map_url || ''); setEditBedrockPort(bedrock_port != null ? String(bedrock_port) : '') }}>Cancel</button>
              </>
            ) : (
              <button className="srv-btn" onClick={()=>setEditing(true)} title="Edit map URL & bedrock port">Edit</button>
            )
          )}
          {onRemove && (
            <button className="srv-btn danger" onClick={() => onRemove(id)} title="Remove server">Remove</button>
          )}
        </div>
      </div>
      <div className="srv-body">
        <div className="srv-row"><span>Status</span><strong>{loading ? 'Checking…' : online ? 'Online' : 'Offline'}</strong></div>
        <div className="srv-row"><span>Players</span><strong>{players}{max ? ` / ${max}` : ''}</strong></div>
        <div className="srv-row"><span>Version</span><strong>{version}</strong></div>
  <div className="srv-row"><span>Map</span><strong>{map_url ? <a href={map_url} target="_blank" rel="noreferrer">Open map ↗</a> : '—'}</strong></div>
  <div className="srv-row"><span>Bedrock Port</span><strong>{bedrock_port ?? '—'}</strong></div>
        {error && <div className="srv-error">{error}</div>}
      </div>
    </div>
  )
}
