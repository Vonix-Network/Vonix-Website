import { useEffect, useRef, useState } from 'react'
import './App.css'
import './components/social/social.css'
import AnimatedTitle from './components/AnimatedTitle'
import HeroIntro from './components/HeroIntro'
import DiscordFeed from './components/DiscordFeed'
import MapPage from './components/MapPage'
import SocialLayout from './components/social/SocialLayout'
import {
  SocialFeedResponsive,
  SocialGroupsResponsive,
  SocialGroupPageResponsive,
  SocialGroupCreateResponsive,
  SocialGroupAdminResponsive,
  SocialFriendsResponsive,
  SocialProfileResponsive,
} from './components/social/SocialResponsiveRoutes'
import ServerStatus from './components/ServerStatus'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import AdminDashboard from './components/AdminDashboard'
import Login from './components/Login'
import Register from './components/Register'
import Setup from './components/Setup'
import MessengerResponsive from './components/social/MessengerResponsive'
import { apiMsgThreads, apiPublicSettings } from './api'

const auth = {
	get token() { return localStorage.getItem('vnx.token') || '' },
	set token(v) { if (v) localStorage.setItem('vnx.token', v); else localStorage.removeItem('vnx.token') },
}

function isAdminRole(me) {
  const r = String(me?.role || '').toLowerCase()
  return r === 'admin' || r === 'owner'
}

function App() {
  const [selectedHost, setSelectedHost] = useState('')
  const [site, setSite] = useState({ siteName: 'Vonix.Network', siteLogoUrl: '', siteFaviconUrl: '', discordEnabled: true })
  const statusRef = useRef(null)
  const [me, setMe] = useState(null)
  const [navOpen, setNavOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const navigate = useNavigate()
  const location = useLocation()
  const inSocial = location.pathname.startsWith('/social')

  // Standalone Messenger: render Messenger alone, no header/main, if on /messenger
  // This must be after all hooks to avoid calling hooks conditionally


  // Gate entire app until setup completes
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/health')
        const j = await res.json()
        if (!j?.setupComplete) {
          if (location.pathname !== '/setup') navigate('/setup', { replace: true })
          return
        }
      } catch {
        // ignore network issues here
      }
    })()
  }, [location.pathname, navigate])

  // Load public site settings and apply title/favicon
  useEffect(() => {
    (async () => {
      try {
        const s = await apiPublicSettings()
        if (s && (s.siteName || s.siteLogoUrl || s.siteFaviconUrl || s.discordEnabled !== undefined)) {
          setSite(s)
          if (s.siteName) document.title = s.siteName
          if (s.siteFaviconUrl) {
            const ensureLink = (rel) => {
              let el = document.getElementById('app-favicon') || document.querySelector(`link[rel='${rel}']`)
              if (!el) {
                el = document.createElement('link')
                el.setAttribute('rel', rel)
                document.head.appendChild(el)
              }
              return el
            }
            const guessType = (url) => {
              try {
                const u = url.split('?')[0].toLowerCase()
                if (u.endsWith('.png')) return 'image/png'
                if (u.endsWith('.ico')) return 'image/x-icon'
                if (u.endsWith('.svg') || u.endsWith('.svgz')) return 'image/svg+xml'
              } catch {}
              return undefined
            }
            const type = guessType(s.siteFaviconUrl)
            const rels = ['icon', 'shortcut icon']
            for (const r of rels) {
              const link = ensureLink(r)
              link.setAttribute('href', s.siteFaviconUrl)
              if (type) link.setAttribute('type', type); else link.removeAttribute('type')
              if (!link.id) link.id = 'app-favicon'
            }
          }
        }
      } catch { /* ignore */ }
    })()
  }, [])

  // Load current user if token present
  useEffect(() => {
    (async () => {
      if (!auth.token) { setMe(null); return }
      try {
        const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${auth.token}` } })
        if (!res.ok) { setMe(null); return }
        setMe(await res.json())
      } catch { setMe(null) }
    })()
  }, [])

  // Poll unread message count when logged in
  useEffect(() => {
    let cancelled = false
    let int = null
    async function loadUnread() {
      try {
        const threads = await apiMsgThreads()
        if (!cancelled) {
          const total = Array.isArray(threads) ? threads.reduce((s, t) => s + (t.unread || 0), 0) : 0
          setUnreadCount(total)
        }
      } catch {
        if (!cancelled) setUnreadCount(0)
      }
    }
    if (me) {
      loadUnread()
      int = setInterval(loadUnread, 30000)
    } else {
      setUnreadCount(0)
    }
    return () => { cancelled = true; if (int) clearInterval(int) }
  }, [me])

  const onAuthed = (user, token) => { auth.token = token; setMe(user) }
  const onLogout = () => { auth.token = ''; setMe(null) }

  const handleSelect = (h) => {
    setSelectedHost(h)
    setTimeout(() => { statusRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }) }, 0)
  }

  // Standalone Messenger: render Messenger alone, no header/main, if on /messenger
  if (location.pathname === '/messenger') {
    return <MessengerResponsive />;
  }

  return (
    <>
      <header className="site-header">
        <div className="site-header__inner">
          <div className="nav-mobile-row">
            <Link to="/" aria-label="Home" className="brand nav-mobile-logo">
              <AnimatedTitle size="nav" logoUrl={site.siteLogoUrl} siteName={site.siteName} />
            </Link>
            <button
              className="hamburger nav-mobile-hamburger"
              aria-label="Toggle navigation"
              aria-controls="mobile-nav"
              aria-expanded={navOpen ? 'true' : 'false'}
              onClick={() => setNavOpen(o => !o)}
            >
              <span aria-hidden="true">☰</span>
            </button>
          </div>
          <nav className="site-nav">
            {!inSocial ? (
              <>
                <NavLink to="/" end className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Home</NavLink>
                <NavLink to="/map" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Map</NavLink>
                <NavLink to="/messenger" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    Messenger
                    {me && unreadCount > 0 ? (
                      <span className="nav-badge" aria-label={`${unreadCount} unread messages`}>{unreadCount > 99 ? '99+' : unreadCount}</span>
                    ) : null}
                  </span>
                </NavLink>
                <NavLink to="/social" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Social</NavLink>
                {me && isAdminRole(me) && (
                  <NavLink to="/admin" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Admin</NavLink>
                )}
                <a className="nav-btn" href="https://discord.gg/2zHpmcssFZ" target="_blank" rel="noreferrer">Discord ↗</a>
              </>
            ) : (
              <>
                <Link to="/" className="nav-btn" aria-label="Back to Home">&lt; HOME</Link>
                <NavLink to="/social" end className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Feed</NavLink>
                <NavLink to="/social/groups" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Groups</NavLink>
                <NavLink to="/social/friends" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Friends</NavLink>
              </>
            )}
          </nav>
          {/* Right aligned auth/profile actions */}
          <div className="site-actions">
            {!me ? (
              <>
                <NavLink to="/login" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Login</NavLink>
                <NavLink to="/register" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}>Register</NavLink>
              </>
            ) : (
              <>
                <Link to="/social/profile" className="nav-btn" title="Open profile" aria-label="Open profile" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img src={`https://minotar.net/avatar/${encodeURIComponent(me.username)}/24`} alt="avatar" style={{ width: 24, height: 24, borderRadius: 4, imageRendering: 'pixelated' }} />
                  <div style={{ display: 'grid', lineHeight: 1 }}>
                    <strong style={{ fontSize: 13 }}>{me.display_name || me.username}</strong>
                    <span style={{ opacity: .8, fontSize: 11 }}>{me.role}</span>
                  </div>
                </Link>
                <button className="nav-btn btn-ghost" onClick={onLogout}>Logout</button>
              </>
            )}
          </div>
          {/* Mobile dropdown panel */}
          {navOpen && (
            <nav id="mobile-nav" className="mobile-nav" aria-label="Mobile">
              {!inSocial ? (
                <>
                  <NavLink to="/" end className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Home</NavLink>
                  <NavLink to="/map" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Map</NavLink>
                  <NavLink to="/messenger" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      Messenger
                      {me && unreadCount > 0 ? (
                        <span className="nav-badge" aria-label={`${unreadCount} unread messages`}>{unreadCount > 99 ? '99+' : unreadCount}</span>
                      ) : null}
                    </span>
                  </NavLink>
                  <NavLink to="/social" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Social</NavLink>
                  {me && isAdminRole(me) && (
                    <NavLink to="/admin" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Admin</NavLink>
                  )}
                  <a className="nav-btn" href="https://discord.gg/2zHpmcssFZ" target="_blank" rel="noreferrer" onClick={() => setNavOpen(false)}>Discord ↗</a>
                  {!me ? (
                    <>
                      <NavLink to="/login" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Login</NavLink>
                      <NavLink to="/register" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Register</NavLink>
                    </>
                  ) : (
                    <>
                      <Link to="/social/profile" className="nav-btn" title="Open profile" aria-label="Open profile" style={{ display: 'flex', alignItems: 'center', gap: 10 }} onClick={() => setNavOpen(false)}>
                        <img src={`https://minotar.net/avatar/${encodeURIComponent(me.username)}/24`} alt="avatar" style={{ width: 24, height: 24, borderRadius: 4, imageRendering: 'pixelated' }} />
                        <div style={{ display: 'grid', lineHeight: 1 }}>
                          <strong style={{ fontSize: 13 }}>{me.display_name || me.username}</strong>
                          <span style={{ opacity: .8, fontSize: 11 }}>{me.role}</span>
                        </div>
                      </Link>
                      <button className="nav-btn btn-ghost" onClick={() => { setNavOpen(false); onLogout(); }}>Logout</button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <Link to="/" className="nav-btn" aria-label="Back to Home" onClick={() => setNavOpen(false)}>&lt; HOME</Link>
                  <NavLink to="/social" end className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Feed</NavLink>
                  <NavLink to="/social/groups" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Groups</NavLink>
                  <NavLink to="/social/friends" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Friends</NavLink>
                  {!me ? (
                    <>
                      <NavLink to="/login" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Login</NavLink>
                      <NavLink to="/register" className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`} onClick={() => setNavOpen(false)}>Register</NavLink>
                    </>
                  ) : (
                    <>
                      <Link to="/social/profile" className="nav-btn" title="Open profile" aria-label="Open profile" style={{ display: 'flex', alignItems: 'center', gap: 10 }} onClick={() => setNavOpen(false)}>
                        <img src={`https://minotar.net/avatar/${encodeURIComponent(me.username)}/24`} alt="avatar" style={{ width: 24, height: 24, borderRadius: 4, imageRendering: 'pixelated' }} />
                        <div style={{ display: 'grid', lineHeight: 1 }}>
                          <strong style={{ fontSize: 13 }}>{me.display_name || me.username}</strong>
                          <span style={{ opacity: .8, fontSize: 11 }}>{me.role}</span>
                        </div>
                      </Link>
                      <button className="nav-btn btn-ghost" onClick={() => { setNavOpen(false); onLogout(); }}>Logout</button>
                    </>
                  )}
                </>
              )}
            </nav>
          )}
        </div>
      </header>
      <main className={(location.pathname.startsWith('/admin') || location.pathname.startsWith('/social')) ? 'wide' : undefined}>
        <Routes>
          <Route path="/setup" element={<Setup />} />
          <Route path="/" element={<>
            <HeroIntro onSelect={handleSelect} html={site?.homepageHtml} />
            {site.discordEnabled && (
              <DiscordFeed title="Community Chat" inviteUrl="https://discord.gg/2zHpmcssFZ" guildId={undefined} />
            )}
            <div ref={statusRef} />
            <ServerStatus fullPage selectedHost={selectedHost} />
          </>} />
          <Route path="/login" element={<Login onAuthed={onAuthed} />} />
          <Route path="/register" element={<Register onAuthed={onAuthed} />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/messenger" element={<MessengerResponsive />} />
          <Route path="social" element={<SocialLayout />}>
            <Route index element={<SocialFeedResponsive />} />
            <Route path="profile" element={<SocialProfileResponsive />} />
            <Route path="profile/:username" element={<SocialProfileResponsive />} />
            <Route path="groups" element={<SocialGroupsResponsive />} />
            <Route path="groups/create" element={<SocialGroupCreateResponsive />} />
            {/* Support both :id and :slug by routing both to the same components */}
            <Route path="groups/:slug/admin" element={<SocialGroupAdminResponsive />} />
            <Route path="groups/:slug" element={<SocialGroupPageResponsive />} />
            {/* Canonical ID routes */}
            <Route path="groups/:id/admin" element={<SocialGroupAdminResponsive />} />
            <Route path="groups/:id" element={<SocialGroupPageResponsive />} />
            <Route path="friends" element={<SocialFriendsResponsive />} />
          </Route>
        </Routes>
      </main>
    </>
  )
}

export default App
