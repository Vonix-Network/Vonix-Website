import React, { useCallback, useEffect, useMemo, useState } from 'react'
import './ServerStatus.css'

export default function ServerStatus({ initialHost = 'play.vonix.network', fullPage = false, selectedHost }) {
  const [host, setHost] = useState(initialHost)
  const [query, setQuery] = useState(initialHost)
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  // Optional: additional data from the Query protocol (requires enable-query on the MC server)
  const [dataQuery, setDataQuery] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [portCopied, setPortCopied] = useState(false)
  const [showPresets, setShowPresets] = useState(false)

  const fetchStatus = useCallback(async (h = host) => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(h)}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      setData(json)
      // Try Query endpoint for richer player list (usernames). This works only if enable-query is on server.
      try {
        const rq = await fetch(`https://api.mcstatus.io/v2/status/query/java/${encodeURIComponent(h)}`)
        if (rq.ok) {
          const jq = await rq.json()
          setDataQuery(jq)
        } else {
          setDataQuery(null)
        }
      } catch {
        setDataQuery(null)
      }
    } catch (e) {
      setError(String(e.message || e))
      setData(null)
      setDataQuery(null)
    } finally {
      setLoading(false)
    }
  }, [host])

  useEffect(() => { fetchStatus() }, [fetchStatus])

  // React to external selection from the hero pills
  useEffect(() => {
    const h = (selectedHost || '').trim()
    if (!h) return
    if (h !== host) setHost(h)
    if (h !== query) setQuery(h)
    fetchStatus(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHost])

  const online = data?.online === true
  const players = data?.players?.online ?? 0
  const max = data?.players?.max ?? 0
  const version = data?.version?.name_clean || data?.version?.name || 'Unknown'
  const motd = data?.motd?.clean || data?.motd?.raw || ''
  const icon = data?.icon // data URI if present
  // Try to surface the resolved port; prefer SRV-derived values when available
  const resolvedPort = data?.port ?? data?.srv?.port ?? data?.srv_record?.port ?? dataQuery?.port
  const hadSrv = Boolean(data?.srv || data?.srv_record)
  // Prefer Query protocol player list (often includes actual usernames). Fallback to status sample list.
  const samples = useMemo(() => {
    // dataQuery players can be an array of strings (names) or objects
    const q = dataQuery?.players?.list || dataQuery?.players?.players || []
    const s = data?.players?.list || data?.players?.sample || []
    const arr = (Array.isArray(q) && q.length > 0) ? q : s
    return (Array.isArray(arr) ? arr : []).slice(0, 12)
  }, [data, dataQuery])
  const [presets, setPresets] = useState([])
  const [serverMap, setServerMap] = useState({})
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/servers')
        if (res.ok) {
          const rows = await res.json()
          const items = rows.map(r => ({ label: r.name ? `${r.name} — ${r.host}` : r.host, value: r.host }))
          setPresets(items)
          const map = {}
          for (const r of rows) map[String(r.host).toLowerCase()] = r
          setServerMap(map)
        }
      } catch {
        // Only fall back on network/other fetch errors
        setPresets([
          { label: 'Survival Server — PLAY.VONIX.NETWORK', value: 'play.vonix.network' },
          { label: 'BMC5 Server - BMC.VONIX.NETWORK', value: 'bmc.vonix.network' },
        ])
      }
    })()
  }, [])
  const configuredBedrockPort = useMemo(() => {
    const key = String(host || '').toLowerCase()
    const row = serverMap[key]
    const v = row?.bedrock_port
    return (v != null && v !== '') ? Number(v) : null
  }, [serverMap, host])
  const isBMC = (query || '').trim().toLowerCase() === 'bmc.vonix.network' || (host || '').trim().toLowerCase() === 'bmc.vonix.network'
  const CURSEFORGE_URL = 'https://www.curseforge.com/minecraft/modpacks/better-mc-neoforge-bmc5'

  const copyHost = async () => {
    try {
      await navigator.clipboard.writeText(host)
      setCopied(true)
      setTimeout(()=>setCopied(false), 1500)
  } catch { /* clipboard copy failed */ }
  }

  const copyPort = async (port) => {
    if (!port) return
    try {
      await navigator.clipboard.writeText(String(port))
      setPortCopied(true)
      setTimeout(()=>setPortCopied(false), 1200)
    } catch { /* ignore */ }
  }

  const selectPreset = (value) => {
    const v = String(value || '').trim()
    if (!v) return
    setQuery(v)
    setHost(v)
    setShowPresets(false)
    fetchStatus(v)
  }

  return (
    <section className={`mcstatus ${fullPage ? 'full' : ''}`}>
      {fullPage ? (
        <div className="mc-hero">
          <div className="hero-left">
            {icon ? <img className="mc-hero-icon" src={icon} alt="server icon" /> : <div className="mc-hero-icon placeholder" aria-hidden />}
            <div>
              <h1 className="mc-hero-title">Minecraft Server Status</h1>
              <div className="mc-hero-host">{host}</div>
              <div className={`mc-badge ${online ? 'online' : 'offline'}`}>
                {online ? 'Online' : 'Offline'}{max ? ` • ${players} / ${max}` : ''}
              </div>
            </div>
          </div>
          <div className="hero-actions">
            <form className="mc-form" onSubmit={(e)=>{e.preventDefault(); setHost(query); fetchStatus(query); setShowPresets(false)}}>
              <div className="mc-input-wrap">
                <input
                  className="mc-input"
                  type="text"
                  value={query}
                  onChange={(e)=>setQuery(e.target.value)}
                  onFocus={()=>setShowPresets(false)}
                  placeholder="Enter a server host or choose a preset"
                  aria-label="Server hostname"
                />
                <button type="button" className="mc-preset-btn" aria-haspopup="listbox" aria-expanded={showPresets}
                  onClick={()=>setShowPresets(v=>!v)}>Our Servers ▾</button>
                {showPresets && (
                  <ul className="mc-suggest-list" role="listbox">
                    {presets.map((p, i) => (
                      <li key={i} role="option" className="mc-suggest-item"
                          onClick={()=>selectPreset(p.value)}
                          onKeyDown={(e)=>{ if(e.key==='Enter'){ selectPreset(p.value) } }}
                          tabIndex={0}>
                        <div className="ttl">{p.label}</div>
                        <div className="val">{p.value}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button className="mc-btn" type="submit" disabled={loading}>{loading ? 'Checking…' : 'Check'}</button>
            </form>
          </div>
        </div>
      ) : (
        <header className="mc-hdr">
          <div className="hdr-left">
            {icon ? <img className="mc-icon" src={icon} alt="server icon" /> : <div className="mc-icon placeholder" aria-hidden />}
            <div>
              <h2 className="mc-title">Minecraft Server Status</h2>
              <p className="mc-sub">SRV lookup via mcstatus.io • Java</p>
            </div>
          </div>
          <form className="mc-form" onSubmit={(e)=>{e.preventDefault(); setHost(query); fetchStatus(query); setShowPresets(false)}}>
            <div className="mc-input-wrap">
              <input
                className="mc-input"
                type="text"
                value={query}
                onChange={(e)=>setQuery(e.target.value)}
                onFocus={()=>setShowPresets(false)}
                placeholder="Enter a server host or choose a preset"
                aria-label="Server hostname"
              />
              <button type="button" className="mc-preset-btn" aria-haspopup="listbox" aria-expanded={showPresets}
                onClick={()=>setShowPresets(v=>!v)}>Presets ▾</button>
              {showPresets && (
                <ul className="mc-suggest-list" role="listbox">
                  {presets.map((p, i) => (
                    <li key={i} role="option" className="mc-suggest-item"
                        onClick={()=>selectPreset(p.value)}
                        onKeyDown={(e)=>{ if(e.key==='Enter'){ selectPreset(p.value) } }}
                        tabIndex={0}>
                      <div className="ttl">{p.label}</div>
                      <div className="val">{p.value}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button className="mc-btn" type="submit" disabled={loading}>Check</button>
          </form>
        </header>
      )}

      <div className={`mc-card ${online ? 'online' : 'offline'}`}>
    <div className="mc-card-header">
          <div className="hdr-left-mini">
            <div className="host-chip" title="Host">{host}</div>
      <button className="mc-mini-btn" onClick={copyHost} title="Copy IP">{copied ? 'Copied!' : 'Copy IP'}</button>
            <span className={`mc-badge small ${online ? 'online' : 'offline'}`}>
              {loading ? 'Checking…' : online ? 'Online' : 'Offline'}
            </span>
          </div>
          <div className="hdr-right-mini">
            <span className="players-pill" title="Players Online">
              {players}{max ? ` / ${max}` : ''}
            </span>
          </div>
        </div>

        <div className="mc-stats-grid">
          <div className="mc-stat">
            <div className="ico" aria-hidden>
              <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3l9 6-9 6-9-6 9-6Zm0 8.25L20.25 7.5 12 2.75 3.75 7.5 12 11.25Zm0 2.5 9-6V18l-9 6-9-6V7.75l9 6Z"/></svg>
            </div>
            <div className="txt"><div className="lbl">Host</div><div className="val mono">{host}</div></div>
          </div>
          <div className="mc-stat">
            <div className="ico" aria-hidden>
              <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 22a1 1 0 0 1-1-1v-6.586l-.293.293a1 1 0 0 1-1.414-1.414l2.707-2.707a1 1 0 0 1 1.414 0l2.707 2.707a1 1 0 1 1-1.414 1.414L13 14.414V21a1 1 0 0 1-1 1Zm7-12h-2a1 1 0 0 1 0-2h1.382A7.004 7.004 0 0 0 12 3a7.004 7.004 0 0 0-6.382 5H7a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1 9 9 0 0 1 18 0 1 1 0 0 1-1 1Z"/></svg>
            </div>
            <div className="txt"><div className="lbl">Status</div><div className="val">{loading ? 'Checking…' : online ? 'Online' : 'Offline'}</div></div>
          </div>
          <div className="mc-stat">
            <div className="ico" aria-hidden>
              <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 3h10a2 2 0 0 1 2 2v14l-7-3-7 3V5a2 2 0 0 1 2-2Z"/></svg>
            </div>
            <div className="txt"><div className="lbl">Players</div><div className="val">{players}{max ? ` / ${max}` : ''}</div></div>
          </div>
          <div className="mc-stat">
            <div className="ico" aria-hidden>
              <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 1 0 10 10A10.011 10.011 0 0 0 12 2Zm1 5v5.414l3.293 3.293-1.414 1.414L11 12.586V7h2Z"/></svg>
            </div>
            <div className="txt"><div className="lbl">Version</div><div className="val mono">{version}</div></div>
          </div>
        </div>

        {motd && (
          <div className="mc-motd">
            <div className="lbl">MOTD</div>
            <div className="motd-text">{motd}</div>
          </div>
        )}
        {error && (
          <div className="mc-error">{error}</div>
        )}
        {samples.length > 0 && (
          <div className="mc-players">
            <div className="players-title">Players Currently Playing</div>
            <div className="players-grid">
              {samples.map((p, i) => {
                const isString = typeof p === 'string'
                const uuid = isString ? undefined : (p?.uuid || p?.id)
                const name = isString ? p : (p?.name || p?.nickname || p?.name_clean || p?.name_raw || `Player ${i+1}`)
                const src = uuid ? `https://crafatar.com/avatars/${uuid}?size=40&overlay` : undefined
                return (
                  <div key={uuid || name + i} className="player-chip" title={name}>
                    {src ? <img src={src} alt="avatar"/> : <span className="fallback">{name.slice(0,2).toUpperCase()}</span>}
                    <span className="nm">{name}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div className="mc-card-footer">
          <div className="left-actions">
            <a className="mc-cta secondary" href="https://discord.gg/2zHpmcssFZ" target="_blank" rel="noreferrer">Join Discord</a>
          </div>
          <div className="right-actions">
            <div
              className="port-chip"
              title={(configuredBedrockPort || resolvedPort) ? 'Click to copy port' : (configuredBedrockPort ? 'Configured Bedrock Port' : 'Resolved Port')}
              role="button"
              tabIndex={0}
              onClick={() => copyPort(configuredBedrockPort ?? resolvedPort)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copyPort(configuredBedrockPort ?? resolvedPort) } }}
            >
              {configuredBedrockPort ? (
                <>Bedrock Port: <span className="mono">{portCopied ? 'Copied!' : configuredBedrockPort}</span></>
              ) : (
                <>Port: <span className="mono">{portCopied ? 'Copied!' : (resolvedPort ?? '—')}</span>{resolvedPort && hadSrv ? ' (SRV)' : ''}</>
              )}
            </div>
            {isBMC && (
              <a className="mc-cta curseforge" href={CURSEFORGE_URL} target="_blank" rel="noreferrer">
                <img className="cf-icon" src="https://www.curseforge.com/favicon.ico" alt="" aria-hidden="true" />
                <span>CurseForge</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
