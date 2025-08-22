import React, { useEffect, useState } from 'react'
import './HeroIntro.css'
import { apiGetServers } from '../api'

export default function HeroIntro({ onSelect, html }) {
  const [servers, setServers] = useState(null)

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const rows = await apiGetServers()
        if (mounted) setServers(Array.isArray(rows) ? rows : [])
      } catch {
        if (mounted) setServers([])
      }
    })()
    return () => { mounted = false }
  }, [])

  const list = (Array.isArray(servers) && servers.length > 0)
    ? servers
    : [
        { id: 'play', name: 'Vanilla', host: 'play.vonix.network' },
        { id: 'bmc', name: 'Better MC • BMC5', host: 'bmc.vonix.network' },
      ]
  return (
    <section className="hero-intro" aria-labelledby="hero-heading">
      <div className="hero-intro__inner">
        {html && String(html).trim().length > 0 ? (
          <div className="hero-custom" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <>
            <div className="hero-kicker">Since 2023</div>
            <h1 id="hero-heading" className="hero-title">Vonix.Network</h1>
            <p className="hero-blurb">
              Active since 2023, we’ve progressed through multiple stages—from early community tests to a stable, polished experience.
            </p>
          </>
        )}
        <div className="hero-pills" role="list">
      {list.map((s) => (
            <button
              key={s.id || s.host}
              type="button"
              className="pill link pill-hover"
              role="listitem"
              aria-label={(s.name || s.host) + ' — ' + s.host}
              onClick={() => onSelect && onSelect(s.host)}
            >
        <div className="pill-hdr">{s.name?.trim() || s.host}</div>
        <div className="pill-sub">{s.host}</div>
            </button>
          ))}
        </div>
        <p className="hero-subnote">Check server status below or copy an IP to join.</p>
      </div>
    </section>
  )
}
