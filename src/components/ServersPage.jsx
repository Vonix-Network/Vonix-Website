import React, { useEffect, useState } from 'react'
import ServerCard from './ServerCard'
import './ServerStatus.css'
import './ServerCard.css'
import { apiGetServers } from '../api'

export default function ServersPage() {
  const [servers, setServers] = useState([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    (async () => {
      try {
        setLoading(true)
        const rows = await apiGetServers()
        setServers(rows)
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  return (
    <section className="servers">
      <header className="mc-hdr" style={{marginBottom:8}}>
        <div className="hdr-left">
          <div>
            <h2 className="mc-title">Servers</h2>
            <p className="mc-sub">Public server status cards</p>
          </div>
        </div>
      </header>

      <div className="srv-grid">
        {(!loading && servers.length === 0) && <div className="empty">No servers yet. Add some in Admin.</div>}
        {loading && <div className="empty">Loading…</div>}
        {servers.map(s => (
          <ServerCard key={s.id} server={s} />
        ))}
      </div>
    </section>
  )
}
