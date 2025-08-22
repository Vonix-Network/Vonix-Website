import React, { useEffect, useState } from 'react'
import ServerCard from './ServerCard'
import './ServerCard.css'
import './ServerStatus.css'
import { apiGetServers } from '../api'

export default function ServerSection() {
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
  <section className="servers" style={{paddingTop: 4}}>
  <header className="mc-hdr" style={{marginBottom:16}}>
        <div className="hdr-left">
          <div>
            <h2 className="mc-title">Servers</h2>
            <p className="mc-sub">Live status grid</p>
          </div>
        </div>
      </header>
  <div className="srv-grid" style={{marginTop: 6, marginBottom: 6}}>
        {(!loading && servers.length === 0) && (
          <div className="empty">No servers yet. Add servers in the Admin dashboard.</div>
        )}
        {loading && <div className="empty">Loading…</div>}
        {servers.map(s => (
          <ServerCard key={s.id} server={s} />
        ))}
      </div>
    </section>
  )
}
