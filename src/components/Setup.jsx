import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

export default function Setup() {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [siteName, setSiteName] = useState('')
  const [siteLogoUrl, setSiteLogoUrl] = useState('')
  const [siteFaviconUrl, setSiteFaviconUrl] = useState('')
  const [discordEnabled, setDiscordEnabled] = useState(false)
  const [discordBotToken, setDiscordBotToken] = useState('')
  const [discordChannelId, setDiscordChannelId] = useState('')
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState({ loading: true, setupComplete: false })
  const navigate = useNavigate()

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/health')
        const j = await res.json()
        if (j?.setupComplete) { navigate('/'); return }
        setStatus({ loading: false, setupComplete: false })
      } catch {
        setStatus({ loading: false, setupComplete: false })
      }
    })()
  }, [navigate])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!username || !email || !password) { setError('Fill out all required fields'); return }
    setLoading(true)
    try {
      if (discordEnabled && (!discordBotToken || !discordChannelId || !discordWebhookUrl)) {
        setError('When Discord is enabled, Bot Token, Channel ID, and Webhook URL are required.')
        setLoading(false)
        return
      }
      const res = await fetch('/api/setup', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({
        username,
        email,
        password,
        display_name: displayName,
        site_name: siteName || undefined,
        site_logo_url: siteLogoUrl || undefined,
        site_favicon_url: siteFaviconUrl || undefined,
        discord_enabled: String(!!discordEnabled),
        discord_bot_token: discordEnabled ? (discordBotToken || undefined) : undefined,
        discord_channel_id: discordEnabled ? (discordChannelId || undefined) : undefined,
        discord_webhook_url: discordEnabled ? (discordWebhookUrl || undefined) : undefined,
      }) })
  const body = await res.json().catch(()=>({}))
  if (res.ok) { navigate('/login'); return }
  // If already setup, just go to login
  if (body?.already || body?.error === 'already_setup') { navigate('/login'); return }
  setError(body?.error || 'Setup failed')
    } catch { setError('Network error') }
    finally { setLoading(false) }
  }

  if (status.loading) return <main className="auth-page"><p>Loading…</p></main>

  return (
    <main>
      <section className="auth-page" aria-labelledby="setup-title">
        <h1 id="setup-title" className="auth-title">Initial Setup</h1>
        <p style={{marginTop:-6, opacity:.9}}>Create the first owner account and configure basics.</p>
        <form onSubmit={submit} className="auth-form" style={{marginTop:10}}>
          <label className="auth-field">
            <span className="auth-label">Minecraft Username</span>
            <input className="auth-input" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Steve" autoFocus required />
          </label>
          <label className="auth-field">
            <span className="auth-label">Email</span>
            <input className="auth-input" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="steve@example.com" required />
          </label>
          <label className="auth-field">
            <span className="auth-label">Display Name (optional)</span>
            <input className="auth-input" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Steven" />
          </label>
          <label className="auth-field">
            <span className="auth-label">Password</span>
            <input className="auth-input" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" required />
          </label>
          <div className="auth-sep" style={{margin:'10px 0', opacity:.7}}>Site Personalization (optional)</div>
          <label className="auth-field">
            <span className="auth-label">Site Name</span>
            <input className="auth-input" value={siteName} onChange={e=>setSiteName(e.target.value)} placeholder="My Network" />
          </label>
          <label className="auth-field">
            <span className="auth-label">Logo URL</span>
            <input className="auth-input" type="url" value={siteLogoUrl} onChange={e=>setSiteLogoUrl(e.target.value)} placeholder="https://example.com/logo.png" />
          </label>
          <label className="auth-field">
            <span className="auth-label">Favicon URL</span>
            <input className="auth-input" type="url" value={siteFaviconUrl} onChange={e=>setSiteFaviconUrl(e.target.value)} placeholder="https://example.com/favicon.ico" />
          </label>
          <div className="auth-sep" style={{margin:'14px 0 6px', opacity:.7}}>Discord</div>
          <label className="auth-field">
            <span className="auth-label">Enable Discord</span>
            <button
              type="button"
              role="switch"
              aria-checked={discordEnabled ? 'true' : 'false'}
              onClick={()=>setDiscordEnabled(v=>!v)}
              className="nav-btn"
              style={{
                display:'inline-flex',
                alignItems:'center',
                gap:10,
                border:'1px solid #444',
                padding:'6px 10px',
                borderRadius:20,
                background: discordEnabled ? 'linear-gradient(90deg,#4caf50,#66bb6a)' : 'transparent',
                color: discordEnabled ? '#fff' : 'inherit'
              }}
            >
              <span aria-hidden style={{ width:32, height:18, borderRadius:12, background:'#222', position:'relative', display:'inline-block' }}>
                <span style={{ position:'absolute', top:2, left: discordEnabled ? 16 : 2, width:14, height:14, borderRadius:'50%', background: discordEnabled ? '#8bc34a' : '#888', transition:'left .15s ease' }} />
              </span>
              {discordEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </label>
          {discordEnabled && (
            <label className="auth-field">
              <span className="auth-label">Discord Bot Token</span>
              <input className="auth-input" type="password" value={discordBotToken} onChange={e=>setDiscordBotToken(e.target.value)} placeholder="e.g. MTA..." required={discordEnabled} />
            </label>
          )}
          {discordEnabled && (
            <label className="auth-field">
              <span className="auth-label">Discord Channel ID</span>
              <input className="auth-input" value={discordChannelId} onChange={e=>setDiscordChannelId(e.target.value)} placeholder="123456789012345678" required={discordEnabled} />
            </label>
          )}
          {discordEnabled && (
            <label className="auth-field">
              <span className="auth-label">Discord Webhook URL</span>
              <input className="auth-input" type="url" value={discordWebhookUrl} onChange={e=>setDiscordWebhookUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/..." required={discordEnabled} />
            </label>
          )}
          {error && <div role="alert" className="auth-error">{error}</div>}
          <button className="nav-btn auth-submit" disabled={loading} type="submit">{loading?'Setting up…':'Finish setup'}</button>
        </form>
        <p className="auth-foot" style={{marginTop:12, fontSize:12, opacity:.8}}>This runs once. After completion, you can log in as the owner. Only JWT_SECRET must be set in the server environment; other settings can be configured here or later in the Admin Settings.</p>
      </section>
    </main>
  )
}
