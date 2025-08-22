import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import { getDb, dbFileExists } from './db.js'
import crypto from 'node:crypto'
import 'dotenv/config'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { startDiscordBridge, addDiscordSseClient, getDiscordHistory, discordSend, isDiscordReady } from './discord.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT ? Number(process.env.PORT) : 5175
// Admin key removed; admin access is JWT-only (admin/owner role)
const NODE_ENV = process.env.NODE_ENV || 'development'
const isProd = NODE_ENV === 'production'
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || ''
const DISCORD_CHANNEL_ID = process.env.DISCORD_CHANNEL_ID || ''
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || ''
// Site personalization defaults from env
const SITE_NAME = process.env.SITE_NAME || 'Vonix.Network'
const SITE_LOGO_URL = process.env.SITE_LOGO_URL || ''
const SITE_FAVICON_URL = process.env.SITE_FAVICON_URL || ''
const DISCORD_WEBHOOK_AVATAR = process.env.DISCORD_WEBHOOK_AVATAR || ''

app.use(cors())
app.use(express.json())

// Per-request logging to live console (sanitizes sensitive query keys)
app.use((req, _res, next) => {
  try {
    const method = req.method
    const original = req.originalUrl || req.url || '/'
    let pathAndQuery = original
  try {
      const u = new URL(original, 'http://localhost')
      // Avoid leaking secrets/tokens in logs
      u.searchParams.delete('key')
      u.searchParams.delete('token')
      const qs = u.searchParams.toString()
      pathAndQuery = u.pathname + (qs ? `?${qs}` : '')
    } catch { /* keep original if URL parsing fails */ }
    const xf = req.headers['x-forwarded-for']
    const fwd = Array.isArray(xf) ? xf[0] : (typeof xf === 'string' ? xf.split(',')[0] : '')
    const ip = String(fwd || req.ip || req.socket?.remoteAddress || '').replace('::ffff:', '') || 'unknown'
    const entry = { id: ++logSeq, ts: new Date().toISOString(), level: 'request', message: `${method} ${pathAndQuery} from ${ip}` }
    pushHistory(entry)
    broadcastLog(entry)
  } catch {
    // ignore
  } finally {
    next()
  }
})

// --- Simple in-process log bus (SSE) ---
const logClients = new Set()
const logHistory = [] // ring buffer of recent logs
const MAX_HISTORY = 200
let logSeq = 0

function pushHistory(entry) {
  logHistory.push(entry)
  if (logHistory.length > MAX_HISTORY) logHistory.shift()
}

function broadcastLog(entry) {
  for (const res of logClients) {
    try {
      res.write(`event: log\n`)
      res.write(`data: ${JSON.stringify(entry)}\n\n`)
    } catch {
      // ignore
    }
  }
}

// Wrap console methods to also broadcast via SSE without changing existing output
const _console = { ...console }
const makeLogger = (level, fn) => (...args) => {
  try { fn.apply(console, args) } catch { /* no-op */ }
  const msg = args.map(a => (typeof a === 'string' ? a : (()=>{ try { return JSON.stringify(a) } catch { return String(a) } })())).join(' ')
  const entry = { id: ++logSeq, ts: new Date().toISOString(), level, message: msg }
  pushHistory(entry)
  broadcastLog(entry)
}
console.log = makeLogger('info', _console.log)
console.info = makeLogger('info', _console.info ?? _console.log)
console.warn = makeLogger('warn', _console.warn ?? _console.log)
console.error = makeLogger('error', _console.error ?? _console.log)
console.debug = makeLogger('debug', _console.debug ?? _console.log)

// --- Messaging SSE bus ---
const msgClients = new Map() // userId -> Set(res)
function pushToUser(userId, event) {
  const set = msgClients.get(userId)
  if (!set) return
  for (const res of set) {
    try {
      res.write(`event: ${event.type || 'message'}\n`)
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    } catch { /* ignore */ }
  }
}
function pushToUsers(userIds, event) { for (const uid of userIds) pushToUser(uid, event) }

function isSetupComplete() {
  if (!dbFileExists()) return false
  try {
    const db = getDb()
    const row = db.prepare("SELECT value FROM settings WHERE key = 'setup_complete' LIMIT 1").get()
    if (row?.value === 'true') return true
    // Fallback: consider setup complete if an owner exists; also heal the flag
    const owner = db.prepare("SELECT id FROM users WHERE lower(role) = 'owner' LIMIT 1").get()
    if (owner) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete','true')").run()
      return true
    }
    return false
  } catch {
    return false
  }
}

// Health + setup status
app.get('/api/health', (_req, res) => {
  const dbExists = dbFileExists()
  const setupComplete = isSetupComplete()
  res.json({ ok: true, dbExists, setupComplete, discord: { ready: isDiscordReady() } })
})

// Public site settings (no secrets)
app.get('/api/settings/public', (_req, res) => {
  try {
    const db = dbFileExists() ? getDb() : null
    const get = (k, fallback) => {
      try {
        if (!db) return fallback
        const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(k)
        return (row?.value ?? fallback)
      } catch { return fallback }
    }
    const siteName = get('site_name', SITE_NAME)
    const siteLogoUrl = get('site_logo_url', SITE_LOGO_URL)
    const siteFaviconUrl = get('site_favicon_url', SITE_FAVICON_URL)
    const discordEnabledRaw = get('discord_enabled', 'true')
    const discordEnabled = String(discordEnabledRaw).toLowerCase() === 'true'
    const homepageHtml = get('homepage_html', '')
    res.json({ siteName, siteLogoUrl, siteFaviconUrl, discordEnabled, homepageHtml })
  } catch {
    res.json({ siteName: SITE_NAME, siteLogoUrl: SITE_LOGO_URL, siteFaviconUrl: SITE_FAVICON_URL, discordEnabled: true, homepageHtml: '' })
  }
})

// Lightweight presence heartbeat to mark user online (updates last_request_at to now)
app.post('/api/presence/heartbeat', requireSetupComplete, requireAuth, (req, res) => {
  try {
  const db = getDb()
  db.prepare("UPDATE users SET last_request_at = datetime('now') WHERE id = ?").run(req.user.id)
    // Broadcast presence updates to conversation members
    try {
      const nowIso = new Date().toISOString()
      // DM conversations this user is in
      const dmConvs = db.prepare(`
        SELECT c.id AS conv_id
        FROM conversations c
        JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
        WHERE c.type = 'dm'
      `).all(req.user.id)
      for (const row of dmConvs) {
        // Broadcast to everyone else in the DM, not to the sender themselves
        const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id <> ?').all(row.conv_id, req.user.id).map(r => r.user_id)
  pushToUsers(members, { type: 'presence', threadId: row.conv_id, presence: { userId: req.user.id, username: req.user.username, lastSeen: nowIso, online: true } })
      }
      // Group conversations this user is in — send updated counts
      const grpConvs = db.prepare(`
        SELECT c.id AS conv_id
        FROM conversations c
        JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
        WHERE c.type = 'group'
      `).all(req.user.id)
      for (const row of grpConvs) {
        const counts = db.prepare(`
          SELECT 
            (SELECT COUNT(1) FROM conversation_members cm2 WHERE cm2.conversation_id = ?) AS members,
            (SELECT COUNT(1) FROM conversation_members cm3 JOIN users u3 ON u3.id = cm3.user_id WHERE cm3.conversation_id = ? AND u3.last_request_at IS NOT NULL AND (julianday('now') - julianday(u3.last_request_at)) * 86400 <= 30) AS online
        `).get(row.conv_id, row.conv_id)
  const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(row.conv_id).map(r => r.user_id)
        pushToUsers(members, { type: 'presence', threadId: row.conv_id, online: counts?.online || 0, members: counts?.members || 0 })
      }
    } catch (e) {
      console.warn('presence broadcast failed', e?.message || e)
    }
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'heartbeat_failed' })
  }
})

// Setup endpoints
app.get('/api/setup', (_req, res) => {
  const dbExists = dbFileExists()
  if (!dbExists) return res.json({ canRun: true, setupComplete: false })
  const setupComplete = isSetupComplete()
  res.json({ canRun: !setupComplete, setupComplete })
})

app.post('/api/setup', async (req, res) => {
  try {
    const db = getDb()
    if (isSetupComplete()) return res.status(409).json({ error: 'already_setup' })

    let { username, email = '', display_name = '', password, site_name = '', site_logo_url = '', site_favicon_url = '', discord_enabled = '', discord_bot_token = '', discord_channel_id = '', discord_webhook_url = '' } = req.body || {}
    username = String(username || '').trim()
    email = String(email || '').trim()
    display_name = String(display_name || '').trim()
    if (!username || !password || !email) return res.status(400).json({ error: 'missing_fields' })
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
    if (!emailOk) return res.status(400).json({ error: 'invalid_email' })

    const discordEnabled = String(discord_enabled || '').toLowerCase() === 'true'
    if (discordEnabled) {
      if (!discord_bot_token || !discord_channel_id || !discord_webhook_url) {
        return res.status(400).json({ error: 'discord_fields_required' })
      }
    }

    // If an owner already exists, just mark complete and succeed
    const existsOwner = db.prepare("SELECT id FROM users WHERE lower(role) = 'owner' LIMIT 1").get()
    if (existsOwner) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete','true')").run()
      return res.status(200).json({ ok: true, already: true })
    }

    // Uniqueness checks
    const existsUser = db.prepare('SELECT id, role FROM users WHERE username = ?').get(username)
    if (existsUser) {
      if (String(existsUser.role || '').toLowerCase() === 'owner') {
        db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete','true')").run()
        return res.status(200).json({ ok: true, already: true })
      }
      return res.status(409).json({ error: 'username exists' })
    }
    const existsEmail = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email)
    if (existsEmail) return res.status(409).json({ error: 'email exists' })

    // Compute hash first (transaction is sync-only)
    const id = crypto.randomUUID()
    const hash = await bcrypt.hash(String(password), 10)
    const insertOwner = db.prepare('INSERT INTO users (id, username, email, display_name, role, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    const setComplete = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete','true')")
    const putSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    const tx = db.transaction(() => {
      insertOwner.run(id, username, email, display_name, 'owner', hash)
      setComplete.run()
      if (site_name) putSetting.run('site_name', String(site_name))
      if (site_logo_url) putSetting.run('site_logo_url', String(site_logo_url))
      if (site_favicon_url) putSetting.run('site_favicon_url', String(site_favicon_url))
      // Persist discord_enabled explicitly if provided; default handled by public settings
      if (String(discord_enabled || '') !== '') putSetting.run('discord_enabled', discordEnabled ? 'true' : 'false')
      if (discord_bot_token) putSetting.run('DISCORD_BOT_TOKEN', String(discord_bot_token))
      if (discord_channel_id) putSetting.run('DISCORD_CHANNEL_ID', String(discord_channel_id))
      if (discord_webhook_url) putSetting.run('DISCORD_WEBHOOK_URL', String(discord_webhook_url))
    })
    tx()
    res.status(201).json({ ok: true })
  } catch (err) {
    console.error('Setup error:', err);
    res.status(500).json({ error: 'setup_failed', details: String(err) })
  }
})

// Setup guard middleware
function requireSetupComplete(req, res, next) {
  if (isSetupComplete()) return next()
  return res.status(428).json({ error: 'setup_required' })
}

// Role-aware admin access middleware (JWT with admin/owner role)
function requireAdminAccess(req, res, next) {
  // JWT path
  try {
    const auth = req.headers.authorization || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token) return res.status(401).json({ error: 'unauthorized' })
    const payload = jwt.verify(token, JWT_SECRET)
    const db = getDb()
    const u = db.prepare('SELECT id, role FROM users WHERE id = ?').get(payload.sub)
    if (!u) return res.status(401).json({ error: 'unauthorized' })
    const role = String(u.role || '').toLowerCase()
    if (role === 'admin' || role === 'owner') return next()
    return res.status(403).json({ error: 'forbidden' })
  } catch {
    return res.status(401).json({ error: 'unauthorized' })
  }
}

// Lightweight helper to check admin privileges on a request without enforcing
function isAdminRequest(req) {
  try {
    const auth = req.headers.authorization || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token) return false
    const payload = jwt.verify(token, JWT_SECRET)
    const db = getDb()
    const u = db.prepare('SELECT role FROM users WHERE id = ?').get(payload.sub)
    const role = String(u?.role || '').toLowerCase()
    return role === 'admin' || role === 'owner'
  } catch {
    return false
  }
}

// Basic auth middleware for any logged-in user
function requireAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || ''
    let token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token && req.query && typeof req.query.token === 'string') {
      token = req.query.token
    }
    if (!token) return res.status(401).json({ error: 'unauthorized' })
    const payload = jwt.verify(token, JWT_SECRET)
    const db = getDb()
    const u = db.prepare('SELECT id, username, email, display_name, role FROM users WHERE id = ?').get(payload.sub)
    if (!u) return res.status(401).json({ error: 'unauthorized' })
    req.user = u
  // opportunistically mark presence (any authed request updates last_request_at)
  try { const db2 = getDb(); db2.prepare("UPDATE users SET last_request_at = datetime('now') WHERE id = ?").run(u.id) } catch { /* ignore */ }
    return next()
  } catch {
    return res.status(401).json({ error: 'unauthorized' })
  }
}

// Admin health (for verifying admin access from client)
app.get('/api/admin/health', requireSetupComplete, requireAdminAccess, (_req, res) => res.json({ ok: true }))

// Admin: update site settings (and optionally env-backed secrets)
app.patch('/api/admin/settings', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const allowed = ['site_name','site_logo_url','site_favicon_url','homepage_html','discord_enabled','DISCORD_WEBHOOK_URL','DISCORD_BOT_TOKEN','DISCORD_CHANNEL_ID']
    const entries = Object.entries(req.body || {}).filter(([k,v]) => allowed.includes(k) && typeof v === 'string')
    if (entries.length === 0) return res.status(400).json({ error: 'no_updates' })
    const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    const tx = db.transaction(() => {
      for (const [k, v] of entries) {
        if (k === 'site_name' || k === 'site_logo_url' || k === 'site_favicon_url' || k === 'homepage_html' || k === 'discord_enabled' || k.startsWith('DISCORD_')) {
          put.run(k, String(v))
        }
      }
    })
    tx()
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: 'failed_to_update_settings' })
  }
})

// Admin metrics for panel sidebar/rail
app.get('/api/admin/metrics', requireSetupComplete, requireAdminAccess, (_req, res) => {
  try {
    const db = getDb()
    const serversCount = db.prepare('SELECT COUNT(*) as c FROM servers').get().c
    const usersCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c
    const adminsCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE lower(role) IN ('admin','owner')").get().c
    const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024)
    const payload = {
      dbExists: dbFileExists(),
      setupComplete: isSetupComplete(),
      uptimeSeconds: Math.floor(process.uptime()),
      timeUTC: new Date().toISOString(),
      serversCount,
      usersCount,
      adminsCount,
      memoryMB: memMB,
      nodeVersion: process.version,
    }
    res.json(payload)
  } catch {
    res.status(500).json({ error: 'failed to load metrics' })
  }
})

// Live logs via Server-Sent Events (SSE)
app.get('/api/admin/logs', requireSetupComplete, requireAdminAccess, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  // Send a comment to establish stream and initial history
  res.write(': connected\n\n')
  for (const entry of logHistory) {
    res.write(`event: log\n`)
    res.write(`data: ${JSON.stringify(entry)}\n\n`)
  }
  logClients.add(res)
  const keepAlive = setInterval(() => {
    try { res.write(`: ping ${Date.now()}\n\n`) } catch { /* ignore */ }
  }, 25000)
  req.on('close', () => {
    clearInterval(keepAlive)
    logClients.delete(res)
  })
})

// --- Discord live chat bridge ---
// Stream Discord messages via SSE (public)
app.get('/api/discord/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write(': connected\n\n')
  const remove = addDiscordSseClient(res)
  const keep = setInterval(() => { try { res.write(`: ping ${Date.now()}\n\n`) } catch { /* ignore */ } }, 25000)
  req.on('close', () => { clearInterval(keep); remove() })
})

// List recent Discord messages (public)
app.get('/api/discord/messages', (_req, res) => {
  try {
    const items = getDiscordHistory(20)
    // If bridge isn't ready and we have no history, provide a tiny placeholder list
    if (!isDiscordReady() && (!items || items.length === 0)) {
      const now = Date.now()
      return res.json([
        { id: 'seed-1', author: 'System', avatar: '', content: 'Discord live chat will appear here once configured.', ts: now - 60_000 },
        { id: 'seed-2', author: 'Bot', avatar: '', content: 'Set DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID then restart the server.', ts: now - 30_000 },
      ])
    }
    res.json(items)
  } catch {
    res.json([])
  }
})

// Send a message to Discord (auth required to prevent abuse)
app.post('/api/discord/messages', requireSetupComplete, requireAuth, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim()
    if (!text) return res.status(400).json({ error: 'empty' })
  const display = String(req.user.display_name || req.user.username || 'User').trim()
  const username = `[VONIX.NETWORK]${display}`
  // Prefer the user's Minecraft head as the webhook avatar based on their stored Minecraft username
  const mcUser = String(req.user.username || '').trim()
  const avatarURL = mcUser
    ? `https://mc-heads.net/avatar/${encodeURIComponent(mcUser)}/128`
    : (DISCORD_WEBHOOK_AVATAR ? String(DISCORD_WEBHOOK_AVATAR) : undefined)
  const sent = await discordSend({ content: text, username, avatarURL })
    res.status(201).json(sent)
  } catch (e) {
    const msg = e?.message || String(e)
    if (msg === 'discord_not_ready') return res.status(503).json({ error: 'unavailable' })
    res.status(500).json({ error: 'send_failed' })
  }
})

// Servers CRUD
app.get('/api/servers', requireSetupComplete, (_req, res) => {
  const db = getDb()
  const rows = db.prepare('SELECT id, name, host, map_url, bedrock_port, created_at FROM servers ORDER BY created_at DESC').all()
  res.json(rows)
})

app.post('/api/servers', requireSetupComplete, requireAdminAccess, (req, res) => {
  const { name = '', host, mapUrl, bedrockPort } = req.body || {}
  if (!host || String(host).trim().length === 0) return res.status(400).json({ error: 'host required' })
  try {
    const db = getDb()
    const id = crypto.randomUUID()
    db.prepare('INSERT INTO servers (id, name, host, map_url, bedrock_port) VALUES (?, ?, ?, ?, ?)')
      .run(id, String(name || '').trim(), String(host).trim(), mapUrl ? String(mapUrl).trim() : null, (bedrockPort != null && String(bedrockPort).trim() !== '') ? Number(bedrockPort) : null)
    const row = db.prepare('SELECT id, name, host, map_url, bedrock_port, created_at FROM servers WHERE id = ?').get(id)
    res.status(201).json(row)
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE constraint failed')) {
      return res.status(409).json({ error: 'host already exists' })
    }
    res.status(500).json({ error: 'failed to add server' })
  }
})

// Update a server (name, host, map_url)
app.patch('/api/servers/:id', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const { name, host, mapUrl, bedrockPort } = req.body || {}
    const fields = []
    const values = []
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'name')) { fields.push('name = ?'); values.push(name != null ? String(name).trim() : null) }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'host')) {
      if (!host || String(host).trim().length === 0) return res.status(400).json({ error: 'host required' })
      fields.push('host = ?'); values.push(String(host).trim())
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'mapUrl')) { fields.push('map_url = ?'); values.push(mapUrl ? String(mapUrl).trim() : null) }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'bedrockPort')) { fields.push('bedrock_port = ?'); values.push((bedrockPort != null && String(bedrockPort).trim() !== '') ? Number(bedrockPort) : null) }
    if (fields.length === 0) return res.status(400).json({ error: 'no updates' })
    values.push(String(req.params.id))
    const db = getDb()
    const sql = `UPDATE servers SET ${fields.join(', ')}, created_at = created_at WHERE id = ?` // keep created_at; no updated_at column
    const info = db.prepare(sql).run(...values)
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    const row = db.prepare('SELECT id, name, host, map_url, bedrock_port, created_at FROM servers WHERE id = ?').get(String(req.params.id))
    res.json(row)
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return res.status(409).json({ error: 'host already exists' })
    res.status(500).json({ error: 'failed to update server' })
  }
})

// Users CRUD
app.get('/api/users', requireSetupComplete, requireAdminAccess, (_req, res) => {
  const db = getDb()
  const rows = db.prepare('SELECT id, username, email, display_name, role, created_at, updated_at FROM users ORDER BY created_at DESC').all()
  res.json(rows)
})

app.get('/api/users/:id', requireSetupComplete, requireAdminAccess, (_req, res) => {
  const db = getDb()
  const u = db.prepare('SELECT id, username, email, display_name, role, created_at, updated_at FROM users WHERE id = ?').get(_req.params.id)
  if (!u) return res.status(404).json({ error: 'not found' })
  res.json(u)
})

app.post('/api/users', requireSetupComplete, requireAdminAccess, async (req, res) => {
  const { username, email = '', display_name = '', role = 'user', password } = req.body || {}
  if (!username || !password) return res.status(400).json({ error: 'username and password required' })
  try {
    const db = getDb()
    const id = crypto.randomUUID()
    const hash = await bcrypt.hash(String(password), 10)
    db.prepare('INSERT INTO users (id, username, email, display_name, role, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, String(username).trim(), String(email).trim(), String(display_name).trim(), String(role).trim(), hash)
    const row = db.prepare('SELECT id, username, email, display_name, role, created_at, updated_at FROM users WHERE id = ?').get(id)
    res.status(201).json(row)
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return res.status(409).json({ error: 'username already exists' })
    res.status(500).json({ error: 'failed to create user' })
  }
})

app.patch('/api/users/:id', requireSetupComplete, requireAdminAccess, async (req, res) => {
  const { username, email, display_name, role, password } = req.body || {}
  const fields = []
  const values = []
  if (typeof username === 'string') { fields.push('username = ?'); values.push(username.trim()) }
  if (typeof email === 'string') { fields.push('email = ?'); values.push(email.trim()) }
  if (typeof display_name === 'string') { fields.push('display_name = ?'); values.push(display_name.trim()) }
  if (typeof role === 'string') { fields.push('role = ?'); values.push(role.trim()) }
  if (typeof password === 'string' && password.length > 0) {
    const hash = await bcrypt.hash(password, 10)
    fields.push('password_hash = ?'); values.push(hash)
  }
  if (fields.length === 0) return res.status(400).json({ error: 'no updates' })
  values.push(req.params.id)
  try {
    const db = getDb()
    const sql = `UPDATE users SET ${fields.join(', ')}, updated_at = datetime('now') WHERE id = ?`
    const info = db.prepare(sql).run(...values)
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    const row = db.prepare('SELECT id, username, email, display_name, role, created_at, updated_at FROM users WHERE id = ?').get(req.params.id)
    res.json(row)
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return res.status(409).json({ error: 'username already exists' })
    res.status(500).json({ error: 'failed to update user' })
  }
})

app.delete('/api/users/:id', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id)
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete user' })
  }
})

app.delete('/api/servers/:id', requireSetupComplete, requireAdminAccess, (req, res) => {
  const { id } = req.params
  try {
    const db = getDb()
    const info = db.prepare('DELETE FROM servers WHERE id = ?').run(id)
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete' })
  }
})

// --- Social: Groups ---
// List groups (public)
app.get('/api/social/groups', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
    const q = String(req.query.q || '').trim().toLowerCase()
    const sort = String(req.query.sort || 'trending')
    const rows = db.prepare(`
  SELECT g.id, g.slug, g.name, g.blurb, g.tag, g.emoji, g.image_url, g.privacy, g.join_policy AS joinPolicy,
             COALESCE((SELECT COUNT(1) FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'joined'), 0) AS members,
             g.created_at
      FROM groups g
      ORDER BY ${sort === 'name' ? 'g.name COLLATE NOCASE ASC' : 'members DESC, g.created_at DESC'}
    `).all()
    // Hide private groups from non-members; allow admins to view all
    let visible = rows
    if (!isAdminRequest(req)) {
      try {
        const auth = req.headers.authorization || ''
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
        let me = null
        if (token) me = jwt.verify(token, JWT_SECRET)
        if (me?.sub) {
          const myGroupIds = new Set(db.prepare("SELECT group_id FROM group_members WHERE user_id = ? AND status = 'joined'").all(me.sub).map(r => r.group_id))
          visible = rows.filter(r => r.privacy === 'public' || myGroupIds.has(r.id))
        } else {
          visible = rows.filter(r => r.privacy === 'public')
        }
      } catch { visible = rows.filter(r => r.privacy === 'public') }
    }
    const filtered = q ? visible.filter(r =>
      r.name?.toLowerCase().includes(q) || (r.blurb || '').toLowerCase().includes(q)
    ) : visible
    res.json(filtered)
  } catch (e) {
    console.error('list groups failed', e)
    res.status(500).json({ error: 'failed to list groups' })
  }
})

// Get group details (public)
app.get('/api/social/groups/:slug', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), '*')
    if (!g) return res.status(404).json({ error: 'not found' })
  // For private groups, only allow members to view details unless they have a valid invite code.
  // Admin requests may bypass privacy checks.
  if (g.privacy === 'private' && !isAdminRequest(req)) {
      let allowed = false
      try {
        const auth = req.headers.authorization || ''
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
        if (token) {
          const payload = jwt.verify(token, JWT_SECRET)
          const m = db.prepare('SELECT status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, payload.sub)
          if (m && String(m.status) === 'joined') allowed = true
        }
      } catch { /* ignore */ }
      if (!allowed) {
        const code = String(req.query.invite || '')
        if (!code) return res.status(403).json({ error: 'private' })
        const iv = db.prepare("SELECT id, revoked, expires_at, max_uses, uses FROM group_invites WHERE group_id = ? AND code = ?").get(g.id, code)
        const now = new Date()
        const exp = iv?.expires_at ? new Date(iv.expires_at) : null
        const valid = iv && !iv.revoked && (!exp || exp > now) && (iv.max_uses == null || iv.uses < iv.max_uses)
        if (!valid) return res.status(403).json({ error: 'invalid_invite' })
      }
    }
    const members = db.prepare("SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = 'joined'").get(g.id)?.c || 0
    const posts = db.prepare(`
      SELECT p.id, p.group_id, p.author_id,
             COALESCE(u.display_name, u.username, 'User') AS author,
             p.content, p.attachments, p.created_at
      FROM posts p
      LEFT JOIN users u ON u.id = p.author_id
      WHERE p.group_id = ?
      ORDER BY p.created_at DESC
      LIMIT 50
    `).all(g.id).map(row => ({
      id: row.id,
      author: row.author,
  ts: toIso(row.created_at),
      content: row.content,
      attachments: safeJsonParse(row.attachments, []),
    }))
    // If a user token is present, include their membership
    let my = null
    try {
      const auth = req.headers.authorization || ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
      if (token) {
        const payload = jwt.verify(token, JWT_SECRET)
        const m = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, payload.sub)
        if (m) my = { role: m.role, status: m.status, isMember: String(m.status) === 'joined', me: { id: payload.sub } }
      }
    } catch { /* ignore optional auth */ }
    res.json({
      id: g.id,
      slug: g.slug,
      name: g.name,
      blurb: g.blurb || '',
      tag: g.tag || 'General',
  emoji: g.emoji || '👥',
  imageUrl: g.image_url || '',
      about: g.about || 'This group was just created. Add an about section soon!',
      rules: safeJsonParse(g.rules, [
        'Be kind and keep discussions on-topic.',
        'Follow server and community guidelines.',
      ]),
      privacy: g.privacy,
      joinPolicy: g.join_policy,
      members,
      posts,
      membership: my,
    })
  } catch (e) {
    console.error('get group failed', e)
    res.status(500).json({ error: 'failed to get group' })
  }
})

// Create group (auth required)
app.post('/api/social/groups', requireSetupComplete, requireAuth, (req, res) => {
  try {
  let { name = '', slug = '', blurb = '', privacy = 'public', joinPolicy = 'open', imageUrl = '' } = req.body || {}
  name = String(name).trim()
    blurb = String(blurb || '')
    privacy = String(privacy || 'public').toLowerCase()
    joinPolicy = String(joinPolicy || 'open').toLowerCase()
  if (!name) return res.status(400).json({ error: 'invalid_fields' })
    if (!['public','private'].includes(privacy)) return res.status(400).json({ error: 'invalid_privacy' })
    if (!['open','approval'].includes(joinPolicy)) return res.status(400).json({ error: 'invalid_joinPolicy' })
    const db = getDb()
  const id = crypto.randomUUID()
  // Default slug to the ID to ensure uniqueness while allowing duplicate names
  slug = String(slug || '').trim()
  const finalSlug = slug ? slugify(slug) : id
    const insert = db.prepare(`
  INSERT INTO groups (id, slug, name, blurb, tag, emoji, about, rules, privacy, join_policy, image_url)
  VALUES (?, ?, ?, ?, 'General', '👥', 'A new community space. Fill in details and start posting!', '[]', ?, ?, ?)
    `)
    const addOwner = db.prepare(`
      INSERT INTO group_members (id, group_id, user_id, role, status)
      VALUES (?, ?, ?, 'owner', 'joined')
    `)
    // Core transaction: create group and add owner membership
    const tx = db.transaction(() => {
      insert.run(id, finalSlug, name, blurb, privacy, joinPolicy, String(imageUrl || ''))
      addOwner.run(crypto.randomUUID(), id, req.user.id)
    })
    tx()
    // Best-effort: create a group conversation and add owner to it. Failures here shouldn't block group creation.
    try {
      const createConv = db.prepare("INSERT INTO conversations (id, type, title, group_id) VALUES (?, 'group', ?, ?)")
      const addConvMem = db.prepare('INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, ?)')
      const convId = crypto.randomUUID()
      createConv.run(convId, name, id)
      addConvMem.run(crypto.randomUUID(), convId, req.user.id, 'owner')
    } catch (e) {
      console.warn('create group conversation failed (non-fatal):', e?.message || e)
    }
  const row = db.prepare('SELECT id, slug, name, blurb, tag, emoji, created_at, image_url FROM groups WHERE id = ?').get(id)
    row.members = db.prepare("SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = 'joined'").get(id)?.c || 1
    res.status(201).json(row)
  } catch (e) {
    const msg = String(e.message || '')
    if (msg.includes('UNIQUE') && msg.includes('slug')) return res.status(409).json({ error: 'slug exists' })
    console.error('create group failed', e)
    res.status(500).json({ error: 'failed to create group' })
  }
})

// My memberships summary
app.get('/api/social/memberships', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare('SELECT group_id, role, status FROM group_members WHERE user_id = ?').all(req.user.id)
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'failed to load memberships' })
  }
})

// Join a group
app.post('/api/social/groups/:slug/join', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id, privacy, join_policy')
    if (!g) return res.status(404).json({ error: 'not found' })
    // If invite code provided, allow direct join for private groups (consume invite)
    const inviteCode = String(req.body?.invite || '').trim()
    if (inviteCode) {
      const iv = db.prepare('SELECT * FROM group_invites WHERE group_id = ? AND code = ?').get(g.id, inviteCode)
      const now = new Date()
      const exp = iv?.expires_at ? new Date(iv.expires_at) : null
      const valid = iv && !iv.revoked && (!exp || exp > now) && (iv.max_uses == null || iv.uses < iv.max_uses)
      if (!valid) return res.status(400).json({ error: 'invalid_invite' })
      const existing = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
      if (existing?.status === 'joined') return res.json({ status: 'joined' })
      const tx = db.transaction(() => {
        if (existing) db.prepare('UPDATE group_members SET status = ? WHERE group_id = ? AND user_id = ?').run('joined', g.id, req.user.id)
        else db.prepare('INSERT INTO group_members (id, group_id, user_id, role, status) VALUES (?, ?, ?, ?, ?)').run(crypto.randomUUID(), g.id, req.user.id, 'member', 'joined')
        db.prepare('UPDATE group_invites SET uses = uses + 1 WHERE id = ?').run(iv.id)
      })
      tx()
      return res.json({ status: 'joined' })
    }
    const existing = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (existing?.status === 'joined') return res.json({ status: 'joined' })
    const target = (g.privacy === 'public' && g.join_policy === 'open') ? 'joined' : 'pending'
    if (existing) {
      db.prepare('UPDATE group_members SET status = ? WHERE group_id = ? AND user_id = ?').run(target, g.id, req.user.id)
    } else {
      db.prepare('INSERT INTO group_members (id, group_id, user_id, role, status) VALUES (?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), g.id, req.user.id, 'member', target)
    }
    res.json({ status: target })
  } catch {
    res.status(500).json({ error: 'failed to join' })
  }
})

// --- Invites: owner/admin only ---
app.get('/api/social/groups/:slug/invites', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    const rows = db.prepare('SELECT id, code, max_uses, uses, expires_at, revoked, created_at FROM group_invites WHERE group_id = ? ORDER BY created_at DESC').all(g.id)
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'failed to list invites' })
  }
})

app.post('/api/social/groups/:slug/invites', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    let { maxUses = null, expiresAt = null } = req.body || {}
    const id = crypto.randomUUID()
    const code = crypto.randomBytes(6).toString('base64url')
    if (maxUses != null) maxUses = Math.max(1, parseInt(String(maxUses), 10) || 1)
    const stmt = db.prepare('INSERT INTO group_invites (id, group_id, code, created_by, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    stmt.run(id, g.id, code, req.user.id, maxUses, expiresAt ? String(expiresAt) : null)
    res.status(201).json({ id, code, max_uses: maxUses, expires_at: expiresAt })
  } catch {
    res.status(500).json({ error: 'failed to create invite' })
  }
})

app.post('/api/social/groups/:slug/invites/:inviteId/revoke', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    const info = db.prepare('UPDATE group_invites SET revoked = 1 WHERE id = ? AND group_id = ?').run(String(req.params.inviteId), g.id)
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to revoke invite' })
  }
})

// Leave a group
app.post('/api/social/groups/:slug/leave', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    const m = db.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (!m) return res.json({ ok: true })
    if (String(m.role) === 'owner') return res.status(409).json({ error: 'owner_cannot_leave' })
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(g.id, req.user.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to leave' })
  }
})

// Group owner moderation: list members by status
app.get('/api/social/groups/:slug/members', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    // Only members can view basic members; require owner/admin for pending/banned lists
    const me = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (!me || me.status !== 'joined') return res.status(403).json({ error: 'not_member' })
    const status = String(req.query.status || 'joined')
    if ((status === 'pending' || status === 'banned') && !['owner','admin'].includes(String(me.role))) return res.status(403).json({ error: 'forbidden' })

    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '50'), 10) || 50, 1), 200)
    const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0)
    const total = db.prepare('SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = ?').get(g.id, status)?.c || 0

    const rows = db.prepare(`
      SELECT gm.user_id, gm.role, gm.status, u.username, u.display_name
      FROM group_members gm
      LEFT JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = ? AND gm.status = ?
      ORDER BY lower(COALESCE(u.display_name, u.username))
      LIMIT ? OFFSET ?
    `).all(g.id, status, limit, offset)

    res.json({ items: rows, total })
  } catch {
    res.status(500).json({ error: 'failed to list members' })
  }
})

// Member counts by status (owner/admin only for pending/banned)
app.get('/api/social/groups/:slug/member-counts', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    const me = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (!me || me.status !== 'joined') return res.status(403).json({ error: 'not_member' })
    const joined = db.prepare("SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = 'joined'").get(g.id)?.c || 0
    let pending = 0, banned = 0
    if (['owner','admin'].includes(String(me.role))) {
      pending = db.prepare("SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = 'pending'").get(g.id)?.c || 0
      banned = db.prepare("SELECT COUNT(1) AS c FROM group_members WHERE group_id = ? AND status = 'banned'").get(g.id)?.c || 0
    }
    res.json({ joined, pending, banned })
  } catch {
    res.status(500).json({ error: 'failed to get counts' })
  }
})

function requireGroupRole(db, groupId, userId, roles) {
  const m = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId)
  if (!m || m.status !== 'joined') return false
  return roles.includes(String(m.role))
}

// Promote a member to moderator (owner/admin only)
app.post('/api/social/groups/:slug/mods/:userId', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    const target = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, String(req.params.userId))
    if (!target || target.status !== 'joined') return res.status(404).json({ error: 'user_not_member' })
    if (target.role === 'owner') return res.status(409).json({ error: 'cannot_change_owner' })
  db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run('admin', g.id, String(req.params.userId))
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to promote' })
  }
})

// Demote a moderator back to member (owner/admin only)
app.delete('/api/social/groups/:slug/mods/:userId', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    const target = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, String(req.params.userId))
    if (!target || target.status !== 'joined') return res.status(404).json({ error: 'user_not_member' })
    if (target.role === 'owner') return res.status(409).json({ error: 'cannot_change_owner' })
    db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run('member', g.id, String(req.params.userId))
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to demote' })
  }
})

// Update group settings (privacy, join_policy) — owner/admin only
app.patch('/api/social/groups/:slug', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id, privacy, join_policy, image_url')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
  let { privacy, joinPolicy, imageUrl } = req.body || {}
    let nextPrivacy = g.privacy
    let nextJoinPolicy = g.join_policy
  let nextImageUrl = g.image_url || ''
    if (typeof privacy === 'string' && privacy.length > 0) {
      privacy = String(privacy).toLowerCase()
      if (!['public','private'].includes(privacy)) return res.status(400).json({ error: 'invalid_privacy' })
      nextPrivacy = privacy
    }
    // If privacy is private, force approval join policy regardless of input
    if (nextPrivacy === 'private') {
      nextJoinPolicy = 'approval'
    } else if (Object.prototype.hasOwnProperty.call(req.body || {}, 'joinPolicy')) {
      joinPolicy = String(joinPolicy).toLowerCase()
      if (!['open','approval'].includes(joinPolicy)) return res.status(400).json({ error: 'invalid_joinPolicy' })
      nextJoinPolicy = joinPolicy
    }
    // Optional image URL update
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'imageUrl')) {
      nextImageUrl = String(imageUrl || '').trim()
    }
    // Apply updates in one statement if anything changed
    if (nextPrivacy !== g.privacy || nextJoinPolicy !== g.join_policy || nextImageUrl !== (g.image_url || '')) {
      db.prepare("UPDATE groups SET privacy = ?, join_policy = ?, image_url = ?, updated_at = datetime('now') WHERE id = ?").run(nextPrivacy, nextJoinPolicy, nextImageUrl, g.id)
    }
    res.json({ ok: true, privacy: nextPrivacy, joinPolicy: nextJoinPolicy, imageUrl: nextImageUrl })
  } catch {
    res.status(500).json({ error: 'failed to update group' })
  }
})

// Approve or deny pending members (owner/admin only)
app.post('/api/social/groups/:slug/members/:userId/approve', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
  const info = db.prepare("UPDATE group_members SET status = 'joined' WHERE group_id = ? AND user_id = ? AND status = 'pending'")
      .run(g.id, String(req.params.userId))
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to approve' })
  }
})

app.post('/api/social/groups/:slug/members/:userId/deny', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
  const info = db.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'pending'").run(g.id, String(req.params.userId))
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to deny' })
  }
})

// Ban/unban members (owner/admin only)
app.post('/api/social/groups/:slug/members/:userId/ban', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
    const target = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, String(req.params.userId))
    if (target?.role === 'owner') return res.status(409).json({ error: 'cannot_ban_owner' })
    if (target) {
  db.prepare("UPDATE group_members SET status = 'banned', role = 'member' WHERE group_id = ? AND user_id = ?").run(g.id, String(req.params.userId))
    } else {
  db.prepare("INSERT INTO group_members (id, group_id, user_id, role, status) VALUES (?, ?, ?, 'member', 'banned')")
        .run(crypto.randomUUID(), g.id, String(req.params.userId))
    }
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to ban' })
  }
})

app.post('/api/social/groups/:slug/members/:userId/unban', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner','admin'])) return res.status(403).json({ error: 'forbidden' })
  const info = db.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'banned'").run(g.id, String(req.params.userId))
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to unban' })
  }
})

// Delete group (owner only)
app.delete('/api/social/groups/:slug', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    if (!requireGroupRole(db, g.id, req.user.id, ['owner'])) return res.status(403).json({ error: 'forbidden' })
    const info = db.prepare('DELETE FROM groups WHERE id = ?').run(g.id)
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete group' })
  }
})
function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60)
}

function safeJsonParse(str, fallback) {
  try {
    const v = JSON.parse(String(str ?? ''))
    return v ?? fallback
  } catch { return fallback }
}

// Normalize SQLite datetime strings to ISO8601 UTC
function toIso(dt) {
  if (!dt) return null
  const raw = String(dt)
  return raw.includes('T') ? (raw.endsWith('Z') ? raw : raw + 'Z') : (raw.replace(' ', 'T') + 'Z')
}

// Helper: resolve a group by id or slug. Provide a custom field list if needed.
function getGroupByIdOrSlug(db, idOrSlug, fields = '*') {
  const key = String(idOrSlug)
  let g = null
  try { g = db.prepare(`SELECT ${fields} FROM groups WHERE id = ?`).get(key) } catch { /* ignore */ }
  if (!g) {
    try { g = db.prepare(`SELECT ${fields} FROM groups WHERE slug = ?`).get(key) } catch { /* ignore */ }
  }
  return g
}

// --- Social: Posts, Comments, Likes ---
// List posts for a group
app.get('/api/social/groups/:slug/posts', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30')), 1), 100)
    const rows = db.prepare(`
  SELECT p.id, p.group_id, p.author_id, COALESCE(u.display_name, u.username, 'User') AS author,
     u.username AS username,
     p.content, p.attachments, p.created_at,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
      FROM posts p
      LEFT JOIN users u ON u.id = p.author_id
      WHERE p.group_id = ?
      ORDER BY p.created_at DESC
      LIMIT ?
    `).all(g.id, limit)
    res.json(rows.map(r => ({
      id: r.id,
      author: r.author,
      authorId: r.author_id,
      username: r.username,
      ts: toIso(r.created_at),
      content: r.content,
      attachments: safeJsonParse(r.attachments, []),
      likes: r.like_count,
      comments: r.comment_count,
    })))
  } catch {
    res.status(500).json({ error: 'failed to list posts' })
  }
})

// Create a post (must be joined member)
app.post('/api/social/groups/:slug/posts', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not found' })
    const mem = db.prepare("SELECT status FROM group_members WHERE group_id = ? AND user_id = ?").get(g.id, req.user.id)
    if (!mem || String(mem.status) !== 'joined') return res.status(403).json({ error: 'not_member' })
    const { content = '', attachments = [] } = req.body || {}
    const id = crypto.randomUUID()
    db.prepare('INSERT INTO posts (id, group_id, author_id, content, attachments) VALUES (?, ?, ?, ?, ?)')
      .run(id, g.id, req.user.id, String(content), JSON.stringify(Array.isArray(attachments) ? attachments : []))
  const row = db.prepare('SELECT id, content, created_at FROM posts WHERE id = ?').get(id)
  res.status(201).json({ id: row.id, ts: toIso(row.created_at), content: row.content, author: req.user.display_name || req.user.username, authorId: req.user.id, username: req.user.username, attachments: [] })
  } catch {
    res.status(500).json({ error: 'failed to create post' })
  }
})

// List comments for a post
app.get('/api/social/posts/:id/comments', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare(`
  SELECT c.id, c.text, c.created_at,
     u.username AS username,
     COALESCE(u.display_name, u.username, 'User') AS author
      FROM comments c
      LEFT JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
    `).all(String(req.params.id))
  res.json(rows.map(r => ({ id: r.id, author: r.author, username: r.username, text: r.text, ts: toIso(r.created_at) })))
  } catch {
    res.status(500).json({ error: 'failed to list comments' })
  }
})

// Create a comment (must be joined member of the post's group)
app.post('/api/social/posts/:id/comments', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const post = db.prepare('SELECT group_id FROM posts WHERE id = ?').get(String(req.params.id))
    if (!post) return res.status(404).json({ error: 'not found' })
    // If the post belongs to a group, enforce membership; for personal posts (group_id NULL) allow any logged-in user
    if (post.group_id) {
      const mem = db.prepare('SELECT status FROM group_members WHERE group_id = ? AND user_id = ?').get(post.group_id, req.user.id)
      if (!mem || String(mem.status) !== 'joined') return res.status(403).json({ error: 'not_member' })
    }
    const { text = '' } = req.body || {}
    if (!String(text).trim()) return res.status(400).json({ error: 'empty' })
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO comments (id, post_id, author_id, text) VALUES (?, ?, ?, ?)').run(id, String(req.params.id), req.user.id, String(text))
    const row = db.prepare('SELECT id, text, created_at FROM comments WHERE id = ?').get(id)
  res.status(201).json({ id: row.id, text: row.text, ts: toIso(row.created_at), author: req.user.display_name || req.user.username, username: req.user.username })
  } catch {
    res.status(500).json({ error: 'failed to comment' })
  }
})

// --- Social: Personal profile posts ---
// List posts authored by current user (personal feed)
app.get('/api/social/me/posts', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30')), 1), 100)
    const offset = Math.max(parseInt(String(req.query.offset || '0')), 0)
    const rows = db.prepare(`
      SELECT p.id, p.group_id, p.author_id,
             COALESCE(u.display_name, u.username, 'User') AS author,
             u.username AS username,
             p.content, p.attachments, p.created_at,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
      FROM posts p
      LEFT JOIN users u ON u.id = p.author_id
      WHERE p.author_id = ? AND p.group_id IS NULL
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, limit, offset)
    res.json(rows.map(r => ({
      id: r.id,
      author: r.author,
      authorId: r.author_id,
      username: r.username,
      ts: toIso(r.created_at),
      content: r.content,
      attachments: safeJsonParse(r.attachments, []),
      likes: r.like_count,
      comments: r.comment_count,
    })))
  } catch {
    res.status(500).json({ error: 'failed to list posts' })
  }
})

// Create a personal post
app.post('/api/social/me/posts', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const { content = '', attachments = [] } = req.body || {}
    if (!String(content).trim()) return res.status(400).json({ error: 'empty' })
    const id = crypto.randomUUID()
    db.prepare('INSERT INTO posts (id, group_id, author_id, content, attachments) VALUES (?, ?, ?, ?, ?)')
      .run(id, null, req.user.id, String(content), JSON.stringify(Array.isArray(attachments) ? attachments : []))
    const row = db.prepare('SELECT id, content, created_at FROM posts WHERE id = ?').get(id)
  res.status(201).json({ id: row.id, ts: toIso(row.created_at), content: row.content, author: req.user.display_name || req.user.username, authorId: req.user.id, username: req.user.username, attachments: [] })
  } catch {
    res.status(500).json({ error: 'failed to create post' })
  }
})

// List personal posts authored by my friends
app.get('/api/social/me/friends-posts', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30')), 1), 100)
    const offset = Math.max(parseInt(String(req.query.offset || '0')), 0)
    const rows = db.prepare(`
      SELECT p.id,
             p.author_id,
             u.username AS username,
             COALESCE(u.display_name, u.username, 'User') AS author,
             p.content,
             p.attachments,
             p.created_at,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
      FROM posts p
      JOIN users u ON u.id = p.author_id
      JOIN (
        SELECT CASE WHEN fr.from_user = ? THEN fr.to_user ELSE fr.from_user END AS friend_id
        FROM friend_requests fr
        WHERE (fr.from_user = ? OR fr.to_user = ?) AND fr.status = 'accepted'
      ) f ON f.friend_id = p.author_id
      WHERE p.group_id IS NULL
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, req.user.id, req.user.id, limit, offset)
    res.json(rows.map(r => ({
      id: r.id,
      author: r.author,
      authorId: r.author_id,
      username: r.username,
      ts: toIso(r.created_at),
      content: r.content,
      attachments: safeJsonParse(r.attachments, []),
      likes: r.like_count,
      comments: r.comment_count,
    })))
  } catch {
    res.status(500).json({ error: 'failed to list friends posts' })
  }
})

// Update a post (author only)
app.patch('/api/social/posts/:id', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const post = db.prepare('SELECT id, author_id, content, group_id FROM posts WHERE id = ?').get(String(req.params.id))
    if (!post) return res.status(404).json({ error: 'not found' })
    if (post.author_id !== req.user.id) return res.status(403).json({ error: 'forbidden' })
    const { content } = req.body || {}
    if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: 'empty' })
  db.prepare("UPDATE posts SET content = ? WHERE id = ?").run(String(content), post.id)
    const row = db.prepare('SELECT id, author_id, content, created_at FROM posts WHERE id = ?').get(post.id)
  res.json({ id: row.id, authorId: row.author_id, ts: toIso(row.created_at), content: row.content })
  } catch {
    res.status(500).json({ error: 'failed to update post' })
  }
})

// Delete a post (author only)
app.delete('/api/social/posts/:id', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const post = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(String(req.params.id))
    if (!post) return res.status(404).json({ error: 'not found' })
    if (post.author_id !== req.user.id) return res.status(403).json({ error: 'forbidden' })
    db.prepare('DELETE FROM posts WHERE id = ?').run(post.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete post' })
  }
})

// Toggle like for a post (must be logged in; membership not strictly required, but you may enforce it)
app.post('/api/social/posts/:id/like', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(String(req.params.id))
    if (!post) return res.status(404).json({ error: 'not found' })
    const exists = db.prepare('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(post.id, req.user.id)
    if (exists) {
      db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(post.id, req.user.id)
    } else {
      db.prepare('INSERT INTO likes (post_id, user_id) VALUES (?, ?)').run(post.id, req.user.id)
    }
    const count = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(post.id).c
    res.json({ liked: !exists, count })
  } catch {
    res.status(500).json({ error: 'failed to toggle like' })
  }
})

// Aggregated community feed (joined groups only)
app.get('/api/social/feed', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30')), 1), 100)
    const offset = Math.max(parseInt(String(req.query.offset || '0')), 0)
    const rows = db.prepare(`
      SELECT p.id,
             p.group_id,
             g.name AS group_name,
             g.slug AS group_slug,
             p.author_id,
             COALESCE(u.display_name, u.username, 'User') AS author,
             u.username AS username,
             p.content,
             p.attachments,
             p.created_at,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
      FROM posts p
      JOIN group_members gm ON gm.group_id = p.group_id AND gm.user_id = ? AND gm.status = 'joined'
      LEFT JOIN users u ON u.id = p.author_id
      LEFT JOIN groups g ON g.id = p.group_id
      WHERE p.group_id IS NOT NULL
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, limit, offset)
    res.json(rows.map(r => ({
      id: r.id,
      author: r.author,
      authorId: r.author_id,
      username: r.username,
      groupId: r.group_id,
      groupName: r.group_name,
      groupSlug: r.group_slug,
      ts: toIso(r.created_at),
      content: r.content,
      attachments: safeJsonParse(r.attachments, []),
      likes: r.like_count,
      comments: r.comment_count,
    })))
  } catch {
    res.status(500).json({ error: 'failed to load feed' })
  }
})

// --- Admin: Social moderation ---
app.get('/api/admin/social/groups', requireSetupComplete, requireAdminAccess, (_req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare(`
      SELECT g.id, g.slug, g.name, g.created_at,
             (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.status='joined') AS members,
             (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.status='pending') AS pending,
             (SELECT COUNT(*) FROM posts p WHERE p.group_id = g.id) AS posts
      FROM groups g
      ORDER BY g.created_at DESC
      LIMIT 200
    `).all()
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'failed to list groups' })
  }
})

app.delete('/api/admin/social/groups/:id', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const info = db.prepare('DELETE FROM groups WHERE id = ?').run(String(req.params.id))
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete group' })
  }
})

app.get('/api/admin/social/posts', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const groupId = req.query.groupId ? String(req.query.groupId) : null
    const rows = db.prepare(`
      SELECT p.id, p.group_id, g.name AS group_name, p.created_at,
             COALESCE(u.display_name, u.username, 'User') AS author,
             p.content,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes
      FROM posts p
      LEFT JOIN users u ON u.id = p.author_id
      LEFT JOIN groups g ON g.id = p.group_id
      ${groupId ? 'WHERE p.group_id = ?' : ''}
      ORDER BY p.created_at DESC
      LIMIT 200
    `).all(...(groupId ? [groupId] : []))
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'failed to list posts' })
  }
})

// --- Friends system ---
// Search users (by username or display name)
app.get('/api/friends/search', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const q = String(req.query.q || '').trim()
    if (!q) return res.json([])
    const rows = db.prepare(`
      SELECT id, username, display_name, about
      FROM users
      WHERE lower(username) LIKE lower(?) OR lower(display_name) LIKE lower(?)
      ORDER BY username ASC
      LIMIT 20
    `).all(`%${q}%`, `%${q}%`)
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'search_failed' })
  }
})

// Send friend request
app.post('/api/friends/requests', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const toUser = String(req.body?.to).trim()
    if (!toUser) return res.status(400).json({ error: 'missing_to' })
    if (toUser === req.user.id) return res.status(400).json({ error: 'self' })
    const existsUser = db.prepare('SELECT id FROM users WHERE id = ?').get(toUser)
    if (!existsUser) return res.status(404).json({ error: 'user_not_found' })
    const exists = db.prepare('SELECT id, status FROM friend_requests WHERE (from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?)').get(req.user.id, toUser, toUser, req.user.id)
    if (exists) {
      if (exists.status === 'pending') return res.status(409).json({ error: 'pending' })
      if (exists.status === 'accepted') return res.status(409).json({ error: 'already_friends' })
    }
  const id = crypto.randomUUID()
  // Use a bound parameter for status to avoid quoting issues in SQLite
  db.prepare('INSERT INTO friend_requests (id, from_user, to_user, status) VALUES (?, ?, ?, ?)').run(id, req.user.id, toUser, 'pending')
    res.status(201).json({ id, status: 'pending' })
  } catch (e) {
    console.error('friend create failed', e)
    res.status(500).json({ error: 'create_failed' })
  }
})

// Cancel outgoing request
app.delete('/api/friends/requests/:id', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const fr = db.prepare('SELECT id, from_user, status FROM friend_requests WHERE id = ?').get(String(req.params.id))
    if (!fr) return res.status(404).json({ error: 'not_found' })
    if (fr.from_user !== req.user.id) return res.status(403).json({ error: 'forbidden' })
    if (fr.status !== 'pending') return res.status(400).json({ error: 'not_pending' })
    db.prepare('DELETE FROM friend_requests WHERE id = ?').run(fr.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'cancel_failed' })
  }
})

// Respond to incoming request (accept/decline)
app.post('/api/friends/requests/:id/respond', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const fr = db.prepare('SELECT id, from_user, to_user, status FROM friend_requests WHERE id = ?').get(String(req.params.id))
    if (!fr) return res.status(404).json({ error: 'not_found' })
    if (fr.to_user !== req.user.id) return res.status(403).json({ error: 'forbidden' })
    if (fr.status !== 'pending') return res.status(400).json({ error: 'not_pending' })
    const action = String(req.body?.action || '').toLowerCase()
    if (!['accept','decline'].includes(action)) return res.status(400).json({ error: 'bad_action' })
    const next = action === 'accept' ? 'accepted' : 'declined'
    db.prepare('UPDATE friend_requests SET status = ? WHERE id = ?').run(next, fr.id)
    res.json({ id: fr.id, status: next })
  } catch {
    res.status(500).json({ error: 'respond_failed' })
  }
})

// Friendship status between current user and target by username or display name
app.get('/api/friends/status/:username', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const key = String(req.params.username)
    // Resolve target user by username or unique display_name
    let u = db.prepare('SELECT id, username, display_name FROM users WHERE lower(username) = lower(?) LIMIT 1').get(key)
    if (!u) {
      const rows = db.prepare('SELECT id, username, display_name FROM users WHERE lower(display_name) = lower(?)').all(key)
      if (rows.length > 1) return res.status(409).json({ error: 'ambiguous_display_name' })
      if (rows.length === 1) u = rows[0]
    }
    if (!u) return res.status(404).json({ error: 'not_found' })
    if (u.id === req.user.id) return res.json({ status: 'self' })
    const fr = db.prepare('SELECT id, from_user, to_user, status FROM friend_requests WHERE (from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?) LIMIT 1').get(req.user.id, u.id, u.id, req.user.id)
    if (!fr) return res.json({ status: 'none', userId: u.id })
    if (fr.status === 'accepted') return res.json({ status: 'friends', userId: u.id, requestId: fr.id })
    if (fr.status === 'pending') {
      if (fr.from_user === req.user.id) return res.json({ status: 'outgoing', userId: u.id, requestId: fr.id })
      if (fr.to_user === req.user.id) return res.json({ status: 'incoming', userId: u.id, requestId: fr.id })
    }
    // declined or other
    return res.json({ status: 'none', userId: u.id })
  } catch {
    res.status(500).json({ error: 'status_failed' })
  }
})

// Unfriend: set accepted request to declined
app.post('/api/friends/:userId/remove', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const other = String(req.params.userId)
    const fr = db.prepare('SELECT id, status FROM friend_requests WHERE (from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?) LIMIT 1').get(req.user.id, other, other, req.user.id)
    if (!fr) return res.status(404).json({ error: 'not_found' })
    if (fr.status !== 'accepted') return res.status(400).json({ error: 'not_friends' })
    db.prepare("UPDATE friend_requests SET status = 'declined' WHERE id = ?").run(fr.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'remove_failed' })
  }
})

// List friends (accepted requests where current user is either side)
app.get('/api/friends', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare(`
      SELECT fr.id, fr.from_user, fr.to_user, fr.created_at, u.id AS friend_id, u.username, u.display_name, u.about
      FROM friend_requests fr
      JOIN users u ON u.id = (CASE WHEN fr.from_user = ? THEN fr.to_user ELSE fr.from_user END)
      WHERE (fr.from_user = ? OR fr.to_user = ?) AND fr.status = 'accepted'
      ORDER BY fr.created_at DESC
    `).all(req.user.id, req.user.id, req.user.id)
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'list_failed' })
  }
})

// List pending requests (incoming and outgoing)
app.get('/api/friends/requests', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const incoming = db.prepare(`
      SELECT fr.id, fr.from_user, fr.to_user, fr.created_at, 'incoming' AS kind,
             u.username AS from_username, u.display_name AS from_display
      FROM friend_requests fr
      JOIN users u ON u.id = fr.from_user
      WHERE fr.to_user = ? AND fr.status = 'pending'
      ORDER BY fr.created_at DESC
    `).all(req.user.id)
    const outgoing = db.prepare(`
      SELECT fr.id, fr.from_user, fr.to_user, fr.created_at, 'outgoing' AS kind,
             u.username AS to_username, u.display_name AS to_display
      FROM friend_requests fr
      JOIN users u ON u.id = fr.to_user
      WHERE fr.from_user = ? AND fr.status = 'pending'
      ORDER BY fr.created_at DESC
    `).all(req.user.id)
    res.json({ incoming, outgoing })
  } catch {
    res.status(500).json({ error: 'list_pending_failed' })
  }
})

app.delete('/api/admin/social/posts/:id', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const info = db.prepare('DELETE FROM posts WHERE id = ?').run(String(req.params.id))
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to delete post' })
  }
})

app.get('/api/admin/social/groups/:id/members', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const status = String(req.query.status || 'pending')
    const rows = db.prepare(`
      SELECT gm.user_id, gm.role, gm.status, u.username, u.display_name
      FROM group_members gm
      LEFT JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = ? AND gm.status = ?
      ORDER BY u.username COLLATE NOCASE
    `).all(String(req.params.id), status)
    res.json(rows)
  } catch {
    res.status(500).json({ error: 'failed to list members' })
  }
})

// --- Messaging API ---
// Stream events for current user
app.get('/api/messages/stream', requireSetupComplete, requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write(': connected\n\n')
  let set = msgClients.get(req.user.id)
  if (!set) { set = new Set(); msgClients.set(req.user.id, set) }
  set.add(res)
  const keep = setInterval(() => { try { res.write(`: ping ${Date.now()}\n\n`) } catch { /* ignore */ } }, 25000)
  req.on('close', () => { clearInterval(keep); set.delete(res); if (set.size === 0) msgClients.delete(req.user.id) })
})

// List message threads for current user
app.get('/api/messages/threads', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    // Best-effort: auto-provision group conversations and membership for this user; failures shouldn't 500 the list.
    try {
      const missingConvs = db.prepare(`
        SELECT g.id AS group_id, g.name AS group_name
        FROM group_members gm
        JOIN groups g ON g.id = gm.group_id
        LEFT JOIN conversations c ON c.group_id = g.id AND c.type = 'group'
        WHERE gm.user_id = ? AND gm.status = 'joined' AND c.id IS NULL
      `).all(req.user.id)
      for (const row of missingConvs) {
        const convId = crypto.randomUUID()
  db.prepare("INSERT INTO conversations (id, type, title, group_id) VALUES (?, 'group', ?, ?)")
          .run(convId, row.group_name, row.group_id)
      }
      const needMembership = db.prepare(`
        SELECT DISTINCT c.id AS conv_id
        FROM conversations c
        JOIN group_members gm ON gm.group_id = c.group_id AND gm.user_id = ? AND gm.status = 'joined'
        LEFT JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
        WHERE c.type = 'group' AND cm.user_id IS NULL
      `).all(req.user.id, req.user.id)
      for (const row of needMembership) {
  db.prepare("INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, 'member')")
          .run(crypto.randomUUID(), row.conv_id, req.user.id)
      }
    } catch (e) {
      console.warn('threads auto-provision failed (non-fatal):', e?.message || e)
    }
    const rows = db.prepare(`
      SELECT c.id, c.type, c.title, c.group_id,
             g.image_url AS group_image_url,
             (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_text,
             (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_time,
             (
               SELECT COUNT(1) FROM messages mx
               WHERE mx.conversation_id = c.id
                 AND mx.author_id <> ?
                 AND datetime(mx.created_at) > COALESCE((SELECT last_read_at FROM conversation_members x WHERE x.conversation_id = c.id AND x.user_id = ?), '1970-01-01')
             ) AS unread_count
      FROM conversations c
      JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
      LEFT JOIN groups g ON g.id = c.group_id
      ORDER BY COALESCE((SELECT created_at FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.created_at DESC LIMIT 1), c.created_at) DESC
    `).all(req.user.id, req.user.id, req.user.id)
    const out = rows.map(r => {
      if (r.type === 'dm') {
        const peer = db.prepare(`
          SELECT u.id AS peer_id, u.username, u.display_name FROM conversation_members cm
          JOIN users u ON u.id = cm.user_id
          WHERE cm.conversation_id = ? AND cm.user_id <> ? LIMIT 1
        `).get(r.id, req.user.id)
        // Online if last_request_at within 60 seconds
        let online = false, lastSeen = null
        if (peer?.peer_id) {
          const p = db.prepare('SELECT last_request_at FROM users WHERE id = ?').get(peer.peer_id)
          if (p?.last_request_at) {
            // Normalize to ISO8601 for consistent client parsing
            const raw = String(p.last_request_at)
            const iso = raw.includes('T') ? raw + (raw.endsWith('Z') ? '' : 'Z') : (raw.replace(' ', 'T') + 'Z')
            lastSeen = iso
            try { online = (Date.now() - new Date(iso).getTime()) <= 30_000 } catch { online = false }
          }
        }
  return { id: r.id, type: r.type, title: peer?.display_name || peer?.username || r.title || 'DM', username: peer?.username || null, peerId: peer?.peer_id || null, online, lastSeen, last: r.last_text || '', lastTime: r.last_time, unread: Number(r.unread_count || 0) }
      }
      // For groups, add member counts and online counts
      const counts = db.prepare(`
        SELECT 
          (SELECT COUNT(1) FROM conversation_members cm2 WHERE cm2.conversation_id = c.id) AS members,
          (SELECT COUNT(1) FROM conversation_members cm3 JOIN users u3 ON u3.id = cm3.user_id WHERE cm3.conversation_id = c.id AND u3.last_request_at IS NOT NULL AND (julianday('now') - julianday(u3.last_request_at)) * 86400 <= 30) AS online
        FROM conversations c WHERE c.id = ?
      `).get(r.id)
  return { id: r.id, type: r.type, title: r.title, groupId: r.group_id, imageUrl: r.group_image_url || null, members: counts?.members || 0, online: counts?.online || 0, last: r.last_text || '', lastTime: r.last_time, unread: Number(r.unread_count || 0) }
    })
    res.json(out)
  } catch (e) {
    console.error('threads_failed', e)
    res.status(500).json({ error: 'threads_failed' })
  }
})

// Get messages for a thread (requires membership)
app.get('/api/messages/threads/:id', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
  const conv = db.prepare(`
      SELECT c.id, c.type, c.title, c.group_id, g.image_url AS group_image_url
      FROM conversations c
      LEFT JOIN groups g ON g.id = c.group_id
      WHERE c.id = ?
    `).get(String(req.params.id))
    if (!conv) return res.status(404).json({ error: 'not_found' })
    const mem = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
    if (!mem) return res.status(403).json({ error: 'forbidden' })
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '50')), 1), 200)
    const offset = Math.max(parseInt(String(req.query.offset || '0')), 0)
    const rows = db.prepare(`
      SELECT m.id, m.author_id, u.username, COALESCE(u.display_name, u.username, 'User') AS author, m.text, m.created_at
      FROM messages m
      JOIN users u ON u.id = m.author_id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at ASC
      LIMIT ? OFFSET ?
    `).all(conv.id, limit, offset)
    // Presence for DM detail
    let presence = null
    if (conv.type === 'dm') {
      const peer = db.prepare(`
        SELECT u.id AS peer_id, u.username, u.display_name, u.last_request_at FROM conversation_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.conversation_id = ? AND cm.user_id <> ? LIMIT 1
      `).get(conv.id, req.user.id)
      if (peer) {
        const raw = peer.last_request_at ? String(peer.last_request_at) : null
        const iso = raw ? (raw.includes('T') ? raw + (raw.endsWith('Z') ? '' : 'Z') : (raw.replace(' ', 'T') + 'Z')) : null
        presence = { userId: peer.peer_id, username: peer.username, display: peer.display_name, lastSeen: iso, online: !!(iso && (Date.now() - new Date(iso).getTime()) <= 30_000) }
      }
    }
    // Group counts
    let members = 0, online = 0
    if (conv.type === 'group') {
      const cts = db.prepare(`
        SELECT 
          (SELECT COUNT(1) FROM conversation_members cm2 WHERE cm2.conversation_id = ?) AS members,
          (SELECT COUNT(1) FROM conversation_members cm3 JOIN users u3 ON u3.id = cm3.user_id WHERE cm3.conversation_id = ? AND u3.last_request_at IS NOT NULL AND (julianday('now') - julianday(u3.last_request_at)) * 86400 <= 30) AS online
      `).get(conv.id, conv.id)
      members = cts?.members || 0
      online = cts?.online || 0
    }
    // Unread count for current user on this thread
    const unread = db.prepare(`
      SELECT COUNT(1) AS c FROM messages mx
      WHERE mx.conversation_id = ? AND mx.author_id <> ?
        AND datetime(mx.created_at) > COALESCE((SELECT last_read_at FROM conversation_members x WHERE x.conversation_id = ? AND x.user_id = ?), '1970-01-01')
    `).get(conv.id, req.user.id, conv.id, req.user.id)?.c || 0
  res.json({ id: conv.id, type: conv.type, title: conv.title, groupId: conv.group_id, imageUrl: conv.group_image_url || null, members, online, presence, unread, items: rows.map(r => ({ id: r.id, authorId: r.author_id, username: r.username, author: r.author, text: r.text, ts: toIso(r.created_at) })) })
  } catch {
    res.status(500).json({ error: 'messages_failed' })
  }
})

// Mark thread as read (sets last_read_at to now for the current user)
app.post('/api/messages/threads/:id/read', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ?').get(String(req.params.id))
    if (!conv) return res.status(404).json({ error: 'not_found' })
    const mem = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
    if (!mem) return res.status(403).json({ error: 'forbidden' })
    db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(conv.id, req.user.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'read_failed' })
  }
})

// Send a message
app.post('/api/messages/threads/:id/messages', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ?').get(String(req.params.id))
    if (!conv) return res.status(404).json({ error: 'not_found' })
    const mem = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
    if (!mem) return res.status(403).json({ error: 'forbidden' })
    const text = String(req.body?.text || '').trim()
    if (!text) return res.status(400).json({ error: 'empty' })
    const id = crypto.randomUUID()
    db.prepare('INSERT INTO messages (id, conversation_id, author_id, text) VALUES (?, ?, ?, ?)').run(id, conv.id, req.user.id, text)
  // Mark sender as recently active now
  try { db.prepare("UPDATE users SET last_request_at = datetime('now') WHERE id = ?").run(req.user.id) } catch { /* ignore */ }
    // Mark sender's last_read_at to now so their own message doesn't count as unread
    try { db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(conv.id, req.user.id) } catch { /* ignore */ }
  const payload = { id, authorId: req.user.id, username: req.user.username, author: req.user.display_name || req.user.username, text, ts: new Date().toISOString() }
    // Broadcast to members
    const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(conv.id).map(r => r.user_id)
    pushToUsers(members, { type: 'message', threadId: conv.id, message: payload })
    res.status(201).json(payload)
  } catch {
    res.status(500).json({ error: 'send_failed' })
  }
})

// Typing indicator (ephemeral broadcast)
app.post('/api/messages/threads/:id/typing', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ?').get(String(req.params.id))
    if (!conv) return res.status(404).json({ error: 'not_found' })
    const mem = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
    if (!mem) return res.status(403).json({ error: 'forbidden' })
    const state = String(req.body?.state || 'start')
    const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id <> ?').all(conv.id, req.user.id).map(r => r.user_id)
    pushToUsers(members, { type: 'typing', threadId: conv.id, user: { id: req.user.id, username: req.user.username, display_name: req.user.display_name }, state })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'typing_failed' })
  }
})

// Start or get a DM thread with a user (by username or id via body)
app.post('/api/messages/dm/start', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    let targetId = String(req.body?.userId || '').trim()
    if (!targetId && req.body?.username) {
      const u = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(String(req.body.username))
      if (u) targetId = u.id
    }
    if (!targetId) return res.status(400).json({ error: 'missing_target' })
    if (targetId === req.user.id) return res.status(400).json({ error: 'self' })
    // Find existing DM
    const existing = db.prepare(`
      SELECT c.id FROM conversations c
      JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
      JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
      WHERE c.type = 'dm' LIMIT 1
    `).get(req.user.id, targetId)
    if (existing) return res.json({ id: existing.id })
    // Create new DM
    const convId = crypto.randomUUID()
    db.prepare("INSERT INTO conversations (id, type, title) VALUES (?, 'dm', NULL)").run(convId)
    db.prepare('INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), convId, req.user.id, 'owner')
    db.prepare('INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), convId, targetId, 'member')
    res.status(201).json({ id: convId })
  } catch {
    res.status(500).json({ error: 'dm_failed' })
  }
})

// Group chat join/leave and status
app.get('/api/messages/group/:slug/status', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id, name')
    if (!g) return res.status(404).json({ error: 'not_found' })
  let conv = db.prepare("SELECT id FROM conversations WHERE type = 'group' AND group_id = ?").get(g.id)
    if (!conv) return res.json({ exists: false, joined: false })
    const mem = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
    res.json({ exists: true, joined: !!mem, threadId: conv.id })
  } catch {
    res.status(500).json({ error: 'status_failed' })
  }
})

app.post('/api/messages/group/:slug/join', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id, name')
    if (!g) return res.status(404).json({ error: 'not_found' })
    // Require group membership
    const m = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (!m || m.status !== 'joined') return res.status(403).json({ error: 'not_member' })
  let conv = db.prepare("SELECT id FROM conversations WHERE type = 'group' AND group_id = ?").get(g.id)
    if (!conv) {
      const convId = crypto.randomUUID()
      db.prepare("INSERT INTO conversations (id, type, title, group_id) VALUES (?, 'group', ?, ?)").run(convId, g.name, g.id)
      // owner added at group creation time, but handle backfill
      conv = { id: convId }
    }
    // Add user if not yet a member
    const exists = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id)
  if (!exists) db.prepare("INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, 'member')").run(crypto.randomUUID(), conv.id, req.user.id)
    res.json({ threadId: conv.id })
  } catch {
    res.status(500).json({ error: 'join_failed' })
  }
})

app.post('/api/messages/group/:slug/leave', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const g = getGroupByIdOrSlug(db, String(req.params.slug), 'id')
    if (!g) return res.status(404).json({ error: 'not_found' })
    // If user is group owner, do not allow leaving the group chat
    const m = db.prepare('SELECT role, status FROM group_members WHERE group_id = ? AND user_id = ?').get(g.id, req.user.id)
    if (!m || m.status !== 'joined') return res.status(403).json({ error: 'not_member' })
    if (m.role === 'owner') return res.status(409).json({ error: 'owner_cannot_leave' })
  const conv = db.prepare("SELECT id FROM conversations WHERE type = 'group' AND group_id = ?").get(g.id)
    if (!conv) return res.json({ ok: true })
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(conv.id, req.user.id)
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'leave_failed' })
  }
})

app.post('/api/admin/social/groups/:id/members/:userId/approve', requireSetupComplete, requireAdminAccess, (req, res) => {
  try {
    const db = getDb()
    const info = db.prepare('UPDATE group_members SET status = "joined" WHERE group_id = ? AND user_id = ? AND status = "pending"')
      .run(String(req.params.id), String(req.params.userId))
    if (info.changes === 0) return res.status(404).json({ error: 'not found' })
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'failed to approve' })
  }
})

// Auth
app.post('/api/auth/register', requireSetupComplete, async (req, res) => {
  let { username, email = '', display_name = '', password } = req.body || {}
  username = String(username || '').trim()
  email = String(email || '').trim()
  display_name = String(display_name || '').trim()
  if (!username || !password) return res.status(400).json({ error: 'username and password required' })
  if (!email) return res.status(400).json({ error: 'email required' })
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  if (!emailOk) return res.status(400).json({ error: 'invalid email' })
  try {
    const db = getDb()
    // Check for duplicate email (case-insensitive)
    const existingEmail = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1').get(email)
    if (existingEmail) return res.status(409).json({ error: 'email already in use' })
    const id = crypto.randomUUID()
    const hash = await bcrypt.hash(String(password), 10)
    db.prepare('INSERT INTO users (id, username, email, display_name, role, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, username, email, display_name, 'user', hash)
    const token = jwt.sign({ sub: id }, JWT_SECRET, { expiresIn: '7d' })
    const u = db.prepare('SELECT id, username, email, display_name, role, created_at, updated_at FROM users WHERE id = ?').get(id)
    res.status(201).json({ token, user: u })
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return res.status(409).json({ error: 'username already exists' })
    res.status(500).json({ error: 'failed to register' })
  }
})

app.post('/api/auth/login', requireSetupComplete, async (req, res) => {
  const { username, email, display_name, identifier, password } = req.body || {}
  const ident = String(identifier || username || email || display_name || '').trim()
  if (!ident || !password) return res.status(400).json({ error: 'identifier and password required' })
  const db = getDb()

  // Prefer username match, then email match, then display_name match (which may be ambiguous)
  let row = db.prepare('SELECT id, username, email, display_name, role, password_hash, created_at, updated_at FROM users WHERE lower(username) = lower(?) LIMIT 1').get(ident)
  if (!row) row = db.prepare('SELECT id, username, email, display_name, role, password_hash, created_at, updated_at FROM users WHERE lower(email) = lower(?) LIMIT 1').get(ident)
  if (!row) {
    const rows = db.prepare('SELECT id, username, email, display_name, role, password_hash, created_at, updated_at FROM users WHERE lower(display_name) = lower(?)').all(ident)
    if (rows.length > 1) return res.status(409).json({ error: 'ambiguous_display_name' })
    if (rows.length === 1) row = rows[0]
  }
  if (!row) return res.status(401).json({ error: 'invalid credentials' })

  const ok = await bcrypt.compare(String(password), row.password_hash)
  if (!ok) return res.status(401).json({ error: 'invalid credentials' })
  const token = jwt.sign({ sub: row.id }, JWT_SECRET, { expiresIn: '7d' })
  const user = { id: row.id, username: row.username, email: row.email, display_name: row.display_name, role: row.role, created_at: row.created_at, updated_at: row.updated_at }
  res.json({ token, user })
})

app.get('/api/auth/me', requireSetupComplete, (req, res) => {
  try {
    const auth = req.headers.authorization || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token) return res.status(401).json({ error: 'unauthorized' })
    const payload = jwt.verify(token, JWT_SECRET)
    const db = getDb()
    const u = db.prepare('SELECT id, username, email, display_name, role, about, created_at, updated_at FROM users WHERE id = ?').get(payload.sub)
    if (!u) return res.status(401).json({ error: 'unauthorized' })
    res.json(u)
  } catch {
    res.status(401).json({ error: 'unauthorized' })
  }
})

// Profile: get/update current user's profile
app.get('/api/profile', requireSetupComplete, requireAuth, (req, res) => {
  try {
    const db = getDb()
    const u = db.prepare('SELECT id, username, email, display_name, role, about, created_at, updated_at FROM users WHERE id = ?').get(req.user.id)
    if (!u) return res.status(404).json({ error: 'not found' })
    res.json(u)
  } catch {
    res.status(500).json({ error: 'failed to load profile' })
  }
})

app.patch('/api/profile', requireSetupComplete, requireAuth, async (req, res) => {
  try {
    const { display_name, about, email, currentPassword, newPassword, password } = req.body || {}
    const db = getDb()

    // Collect column updates
    const fields = []
    const values = []

    // Basic profile fields
    if (typeof display_name === 'string') { fields.push('display_name = ?'); values.push(String(display_name).trim()) }
    if (typeof about === 'string') { fields.push('about = ?'); values.push(String(about)) }

    // Email update with validation and uniqueness check (case-insensitive)
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'email')) {
      const nextEmail = String(email || '').trim()
      if (!nextEmail) return res.status(400).json({ error: 'email_required' })
      const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(nextEmail)
      if (!emailOk) return res.status(400).json({ error: 'invalid_email' })
      const other = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id <> ?').get(nextEmail, req.user.id)
      if (other) return res.status(409).json({ error: 'email_exists' })
      fields.push('email = ?'); values.push(nextEmail)
    }

    // Password change (require current password and new password)
    const hasPasswordChange = Object.prototype.hasOwnProperty.call(req.body || {}, 'newPassword') || Object.prototype.hasOwnProperty.call(req.body || {}, 'password')
    if (hasPasswordChange) {
      const cur = String(currentPassword || '').trim()
      const next = String((newPassword ?? password) || '').trim()
      if (!cur || !next) return res.status(400).json({ error: 'missing_password_fields' })
      if (next.length < 6) return res.status(400).json({ error: 'password_too_short' })
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id)
      if (!row) return res.status(404).json({ error: 'not_found' })
      const ok = await bcrypt.compare(cur, row.password_hash)
      if (!ok) return res.status(400).json({ error: 'wrong_password' })
      const hash = await bcrypt.hash(next, 10)
      fields.push('password_hash = ?'); values.push(hash)
    }

    if (fields.length === 0) return res.status(400).json({ error: 'no_updates' })
    values.push(req.user.id)
    const sql = `UPDATE users SET ${fields.join(', ')}, updated_at = datetime('now') WHERE id = ?`
    const info = db.prepare(sql).run(...values)
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' })
    const u = db.prepare('SELECT id, username, email, display_name, role, about, created_at, updated_at FROM users WHERE id = ?').get(req.user.id)
    res.json(u)
  } catch (e) {
    console.error('update_profile_failed', e?.message || e)
    res.status(500).json({ error: 'failed_to_update_profile' })
  }
})

// Public profile by username (no email)
app.get('/api/social/users/:username', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
    const key = String(req.params.username || '')
    let u = db.prepare('SELECT id, username, display_name, role, about, created_at, updated_at FROM users WHERE lower(username) = lower(?) LIMIT 1').get(key)
    if (!u) {
      const rows = db.prepare('SELECT id, username, display_name, role, about, created_at, updated_at FROM users WHERE lower(display_name) = lower(?)').all(key)
      if (rows.length > 1) return res.status(409).json({ error: 'ambiguous_display_name' })
      if (rows.length === 1) u = rows[0]
    }
    if (!u) return res.status(404).json({ error: 'not found' })
    res.json(u)
  } catch {
    res.status(500).json({ error: 'failed to load user' })
  }
})

// Public: list a user's personal posts
app.get('/api/social/users/:username/posts', requireSetupComplete, (req, res) => {
  try {
    const db = getDb()
    const key = String(req.params.username || '')
    let u = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?) LIMIT 1').get(key)
    if (!u) {
      const rows = db.prepare('SELECT id FROM users WHERE lower(display_name) = lower(?)').all(key)
      if (rows.length > 1) return res.status(409).json({ error: 'ambiguous_display_name' })
      if (rows.length === 1) u = rows[0]
    }
    if (!u) return res.status(404).json({ error: 'not found' })
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30')), 1), 100)
    const offset = Math.max(parseInt(String(req.query.offset || '0')), 0)
    const rows = db.prepare(`
      SELECT p.id, p.group_id, p.author_id,
             COALESCE(us.display_name, us.username, 'User') AS author,
             us.username AS username,
             p.content, p.attachments, p.created_at,
             (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
             (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
      FROM posts p
      LEFT JOIN users us ON us.id = p.author_id
      WHERE p.author_id = ? AND p.group_id IS NULL
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(u.id, limit, offset)
    res.json(rows.map(r => ({
      id: r.id,
      author: r.author,
      username: r.username,
      ts: toIso(r.created_at),
      content: r.content,
      attachments: safeJsonParse(r.attachments, []),
      likes: r.like_count,
      comments: r.comment_count,
    })))
  } catch {
    res.status(500).json({ error: 'failed to list posts' })
  }
})

// In development, if someone opens the API port root, send them to Vite
if (!isProd) {
  app.get('/', (_req, res) => res.redirect('http://localhost:5173/'))
}

// In production, serve the built client from /dist
if (isProd) {
  const distDir = path.resolve(__dirname, '..', 'dist')
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir))
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next()
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }
}

// Start Discord bridge (non-blocking)
(async () => {
  try {
    // Prefer DB-configured secrets when present
    let token = DISCORD_BOT_TOKEN
    let channelId = DISCORD_CHANNEL_ID
    let webhookUrl = DISCORD_WEBHOOK_URL
    try {
      if (dbFileExists()) {
        const db = getDb()
        const get = (k, fallback = '') => {
          try { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return (r?.value || fallback) } catch { return fallback }
        }
        token = get('DISCORD_BOT_TOKEN', token)
        channelId = get('DISCORD_CHANNEL_ID', channelId)
        webhookUrl = get('DISCORD_WEBHOOK_URL', webhookUrl)
      }
    } catch { /* ignore */ }
    const started = await startDiscordBridge({ token, channelId, webhookUrl })
    if (started?.enabled) console.log('[discord] bridge enabled')
    else console.log('[discord] bridge disabled')
  } catch (e) { console.warn('[discord] init failed', e?.message || e) }
})()

app.listen(PORT, () => { console.log(`[server] listening on http://localhost:${PORT}`) })
