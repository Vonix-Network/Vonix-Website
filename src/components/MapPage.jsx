import React, { useEffect, useState } from 'react'
import './MapPage.css'

export default function MapPage() {
  const [servers, setServers] = useState([])
  const [sel, setSel] = useState(null)

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/servers')
        if (!res.ok) return
  const rows = await res.json()
  const items = rows
          .filter(r => r.map_url) // only include those with a map
          .map(r => ({ label: (r.name ? `${r.name} — ${r.host}` : r.host), value: r.host, mapUrl: r.map_url }))
  // Always reflect the DB results (even if empty) to avoid showing the hard-coded fallback when no maps are configured yet.
  setServers(items)
  setSel(items[0] || null)
  } catch { /* ignore; leave empty */ }
    })()
  }, [])

  return (
    <section className="map-page" aria-labelledby="map-title">
      <div className="map-inner">
        <header className="map-header">
          <h1 id="map-title">Server Map</h1>
          <div className="map-controls">
            <label className="sr-only" htmlFor="map-server">Choose server</label>
            <select
              id="map-server"
              className="map-select"
              value={sel?.value || ''}
              onChange={(e)=>{
                const next = servers.find(s=>s.value===e.target.value) || null
                setSel(next)
              }}
              disabled={servers.length === 0}
            >
              {servers.length === 0 ? (
                <option value="">No maps configured</option>
              ) : (
                servers.map(s => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))
              )}
            </select>
          </div>
        </header>
        {sel ? (
          <>
            <div className="map-iframe-wrap">
              <iframe
                title={`BlueMap - ${sel?.label || 'Map'}`}
                className="map-iframe"
                src={sel?.mapUrl}
                allowFullScreen
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
            <p className="map-note">Tip: Use the layers and marker controls inside the map to explore.</p>
          </>
        ) : (
          <p className="map-note">No map servers configured yet. Add a Map URL in Admin → Server List.</p>
        )}
      </div>
    </section>
  )
}
