import { Client, GatewayIntentBits, Partials, WebhookClient } from 'discord.js'

// Simple in-memory message ring buffer and SSE clients
const MAX_HISTORY = 100
const INIT_HISTORY = 20 // how many to send on connect
const history = []
const clients = new Set()

let client = null
let channel = null
let ready = false
let webhookClient = null

function shapeFromDiscordMessage(m) {
  const id = m.id
  const author = m.author?.globalName || m.author?.username || 'User'
  const avatar = m.author?.displayAvatarURL?.() || ''
  // Prefer normal content
  let content = ''
  try { content = (m.cleanContent || m.content || '').trim() } catch { content = '' }
  // If missing, pull from embed title/description/fields (common for server status/advancement bots)
  if (!content) {
    try {
      const embeds = Array.isArray(m.embeds) ? m.embeds : []
      if (embeds.length) {
        const parts = []
        for (const e of embeds) {
          if (e?.author?.name) parts.push(String(e.author.name))
          if (e?.title) parts.push(String(e.title))
          if (e?.description) parts.push(String(e.description))
          if (Array.isArray(e?.fields) && e.fields.length) {
            for (const f of e.fields) {
              const name = f?.name ? String(f.name) : ''
              const value = f?.value ? String(f.value) : ''
              if (name || value) parts.push(name ? `${name}: ${value}` : value)
            }
          }
          if (e?.footer?.text) parts.push(String(e.footer.text))
        }
        content = parts.join(' — ').replace(/\s+/g, ' ').trim()
      }
    } catch { /* ignore */ }
  }
  // If still blank, fallback to attachment names/urls
  if (!content) {
    try {
      const atts = m.attachments && m.attachments.size ? Array.from(m.attachments.values()) : []
      if (atts.length) content = atts.map(a => a.url || a.name || 'attachment').join(', ')
    } catch { /* ignore */ }
  }
  if (!content) content = '[no text]'
  return { id, author, avatar, content, ts: m.createdTimestamp }
}

function push(msg) {
  history.push(msg)
  if (history.length > MAX_HISTORY) history.shift()
  for (const res of clients) {
    try {
      res.write(`event: message\n`)
      res.write(`data: ${JSON.stringify(msg)}\n\n`)
    } catch { /* ignore */ }
  }
}

export function addDiscordSseClient(res) {
  // send history first
  const init = history.slice(-INIT_HISTORY)
  for (const m of init) {
    try {
      res.write(`event: message\n`)
      res.write(`data: ${JSON.stringify(m)}\n\n`)
    } catch { /* ignore */ }
  }
  clients.add(res)
  return () => clients.delete(res)
}

export function getDiscordHistory(limit = 50) {
  const n = Math.max(1, Math.min(Number(limit) || 20, MAX_HISTORY))
  return history.slice(-n)
}

export function isDiscordReady() { return !!(client && channel && ready) }

export async function discordSend(input) {
  const payload = typeof input === 'string' ? { content: input } : (input || {})
  const { content = '', username = undefined, avatarURL = undefined } = payload
  const text = String(content || '').trim()
  if (!text) throw new Error('empty')
  // Prefer webhook when available to allow custom username/avatar per message
  if (webhookClient) {
    const sent = await webhookClient.send({ content: text, username, avatarURL, allowedMentions: { parse: [] } })
    // sent may be a Message when the client is present; otherwise construct a minimal shape
    return {
      id: sent?.id || String(Date.now()),
      author: username || 'Website',
      avatar: avatarURL || '',
      content: text,
      ts: sent?.createdTimestamp || Date.now(),
    }
  }
  if (!isDiscordReady()) throw new Error('discord_not_ready')
  const sent = await channel.send({ content: text })
  return {
    id: sent.id,
    author: sent.author?.username || 'Bot',
    avatar: sent.author?.displayAvatarURL?.() || '',
    content: sent.content,
    ts: sent.createdTimestamp,
  }
}

export async function startDiscordBridge({ token, channelId, webhookUrl }) {
  // Initialize webhook client early (optional)
  if (webhookUrl) {
    try {
      webhookClient = new WebhookClient({ url: webhookUrl })
      console.log('[discord] webhook configured')
    } catch (e) {
      console.warn('Webhook init failed', e?.message || e)
    }
  }
  if (!token || !channelId) {
    console.warn('Discord bridge disabled: missing env DISCORD_BOT_TOKEN or DISCORD_CHANNEL_ID')
    return { enabled: !!webhookClient, webhookOnly: !!webhookClient }
  }
  try {
    client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
      partials: [Partials.Channel, Partials.Message],
    })

  client.once('clientReady', async () => {
      try {
        channel = await client.channels.fetch(channelId)
        if (!channel) throw new Error('channel_not_found')
        ready = true
        console.log('Discord bridge ready')
        // Initialize optional webhook client for custom usernames
        try {
          if (webhookUrl) webhookClient = new WebhookClient({ url: webhookUrl })
        } catch (e) {
          console.warn('Webhook init failed', e?.message || e)
        }
        // Prime history with the last 20 messages from the channel
        try {
          const col = await channel.messages.fetch({ limit: 20 })
          const items = Array.from(col.values()).sort((a, b) => a.createdTimestamp - b.createdTimestamp)
          for (const m of items) {
            try { push(shapeFromDiscordMessage(m)) } catch { /* ignore individual mapping errors */ }
          }
        } catch (e) {
          console.warn('Discord history prime failed', e?.message || e)
        }
      } catch (e) {
        console.error('Discord channel fetch failed', e?.message || e)
      }
    })

    client.on('messageCreate', (m) => {
      try {
        if (!channel || m.channelId !== channel.id) return
        // Include all messages (users, bots, webhooks)
        push(shapeFromDiscordMessage(m))
      } catch { /* ignore */ }
    })

    await client.login(token)
    return { enabled: true }
  } catch (e) {
    console.error('Discord bridge failed to start', e?.message || e)
    return { enabled: false, error: e?.message || String(e) }
  }
}
